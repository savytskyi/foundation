import crypto from 'crypto';
import { AccessToken } from 'livekit-server-sdk';
import { appleNotification, auth, makeUser, newApp, prisma, request, reset, uuid } from './helpers';

/** What only a real database can show: pool limits, transactions and requests that overlap. */
let app: any;
beforeEach(async () => { await reset(); app = await newApp(); });
afterEach(() => jest.restoreAllMocks());

describe('database limits', () => {
  it('stops a query that runs too long instead of keeping its connection', async () => {
    const [setting] = await prisma.$queryRaw<Array<{ statement_timeout: string }>>`SHOW statement_timeout`;
    expect(setting.statement_timeout).toBe('30s');
  });
  it('interrupts a running statement and leaves the pool usable', async () => {
    await expect(prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '75ms'`;
      await tx.$executeRaw`SELECT pg_sleep(2)`;
    })).rejects.toThrow('statement timeout');
    expect(await prisma.$queryRaw`SELECT 1 AS usable`).toEqual([{ usable: 1 }]);
  });

  it('runs overlapping transactions on more than one database connection', async () => {
    const backends = await Promise.all(Array.from({ length: 3 }, () =>
      prisma.$transaction(async (tx) => {
        const [backend] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        await tx.$executeRaw`SELECT pg_sleep(0.1)`;
        return backend.pid;
      })));
    expect(new Set(backends).size).toBeGreaterThan(1);
  });

});

describe('push tokens', () => {
  it('stores one row, without an error, when the app registers the same token several times at once', async () => {
    // A slow insert, so that all requests have looked for the row before the first one is stored.
    await prisma.$executeRawUnsafe(`CREATE FUNCTION slow_insert() RETURNS trigger AS $$ BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe('CREATE TRIGGER slow_insert BEFORE INSERT ON "DevicePushToken" FOR EACH ROW EXECUTE FUNCTION slow_insert()');
    try {
      const user = await makeUser();
      const answers = await Promise.all(Array.from({ length: 4 }, () => request(app)
        .post('/api/users/push-tokens').set('Authorization', auth(user)).send({ token: 'device', deviceType: 'IOS' })));

      expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 201]);
      expect(await prisma.devicePushToken.count()).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe('DROP FUNCTION slow_insert CASCADE');
    }
  });

  it('gives a phone to the person who signed in on it last', async () => {
    const [first, second] = [await makeUser(), await makeUser()];
    for (const user of [first, second]) {
      await request(app).post('/api/users/push-tokens').set('Authorization', auth(user)).send({ token: 'phone', deviceType: 'ANDROID' });
    }
    expect(await prisma.devicePushToken.findMany({ where: { isActive: true }, select: { userId: true } })).toEqual([{ userId: second.id }]);
  });
});

describe('call events', () => {
  const originalEnv = { ...process.env };
  beforeEach(() => Object.assign(process.env, { LIVEKIT_URL: 'wss://calls.example.com', LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'secret'.repeat(8) }));
  afterEach(() => { process.env = { ...originalEnv }; });

  const deliver = async (event: string, roomName: string, identity?: string) => {
    const body = JSON.stringify({ event, room: { name: roomName }, ...(identity ? { participant: { identity } } : {}) });
    const token = new AccessToken('key', process.env.LIVEKIT_API_SECRET!);
    token.sha256 = crypto.createHash('sha256').update(body).digest('base64');
    return request(app).post('/api/webhooks/livekit').set('Content-Type', 'application/webhook+json').set('Authorization', await token.toJwt()).send(body);
  };
  const startCall = async () => {
    const [caller, callee] = [await makeUser(), await makeUser()];
    const id = uuid();
    const call = await prisma.callSession.create({ data: { id, roomName: `call-${id}`, createdById: caller.id,
      participants: { create: [{ userId: caller.id, status: 'ACCEPTED' }, { userId: callee.id, status: 'INVITED' }] } } });
    return { call, caller, callee };
  };
  const statusOf = async (id: string) => (await prisma.callSession.findUniqueOrThrow({ where: { id } })).status;

  it('starts when both are there and ends when one leaves', async () => {
    const { call, callee } = await startCall();
    expect((await deliver('participant_joined', call.roomName, callee.id)).status).toBe(200);
    expect(await statusOf(call.id)).toBe('ACTIVE');
    await deliver('participant_left', call.roomName, callee.id);
    expect(await statusOf(call.id)).toBe('ENDED');
    expect(await prisma.callParticipant.count({ where: { callId: call.id, leftAt: null } })).toBe(0);
  });

  it('does not reopen a call that is hung up while somebody joins, which would leave both busy for ever', async () => {
    const { call, caller, callee } = await startCall();
    // The hang-up arrives after the event has seen two people in the call.
    const count = prisma.callParticipant.count.bind(prisma.callParticipant);
    jest.spyOn(prisma.callParticipant, 'count').mockImplementationOnce((async (args: any) => {
      const present = await count(args);
      expect((await request(app).post(`/api/calls/${call.id}/end`).set('Authorization', auth(caller))).status).toBe(200);
      return present;
    }) as any);

    expect((await deliver('participant_joined', call.roomName, callee.id)).status).toBe(200);

    expect(await statusOf(call.id)).toBe('CANCELED');
  });

  it('leaves an ended call alone when an event arrives late', async () => {
    const { call, caller, callee } = await startCall();
    await request(app).post(`/api/calls/${call.id}/end`).set('Authorization', auth(caller));
    await deliver('participant_joined', call.roomName, callee.id);

    expect(await statusOf(call.id)).toBe('CANCELED');
    expect(await prisma.callParticipant.count({ where: { callId: call.id, status: 'ACCEPTED' } })).toBe(0);
  });

  it('refuses an event with a wrong signature', async () => {
    const answer = await request(app).post('/api/webhooks/livekit').set('Content-Type', 'application/json').set('Authorization', 'forged').send('{}');
    expect(answer.status).toBe(400);
  });
});

describe('failed store notifications', () => {
  it('distinguishes a refused notification from one that could not be processed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = await makeUser();
    const paid = (productId: string) => appleNotification('SUBSCRIBED', 'INITIAL_BUY', {
      transactionId: 't1', originalTransactionId: 't1', productId, appAccountToken: user.id, type: 'Auto-Renewable Subscription',
      purchaseDate: Date.now(), expiresDate: Date.now() + 86_400_000,
    });
    const send = (body: object) => request(app).post('/api/webhooks/apple').send(body);

    expect((await send({ signedPayload: 'forged' })).status).toBe(400);
    expect((await send(paid('not-in-the-catalogue'))).status).toBe(503);
    expect((await send(paid('sub.monthly'))).status).toBe(200);
  });
});

describe('data of other users', () => {
  it('pages over tied chat messages and keeps timestamp-only requests compatible', async () => {
    const [sender, reader] = [await makeUser(), await makeUser()];
    const room = (await request(app).post('/api/chat/rooms').set('Authorization', auth(sender)).send({ participantId: reader.id })).body;
    const path = `/api/chat/rooms/${room.id}/messages`;
    const timestamp = new Date('2026-01-01T12:00:00.000Z');
    const ids = ['a', 'b', 'c'].map(suffix => `00000000-0000-4000-8000-00000000000${suffix}`);
    await prisma.chatMessage.createMany({
      data: [...ids].reverse().map(id => ({
        id, roomId: room.id, senderId: sender.id, content: id, createdAt: timestamp,
      })),
    });
    const get = (query: object, user = reader) => request(app).get(path).set('Authorization', auth(user)).query(query);
    const before = new Date(timestamp.getTime() - 1).toISOString();
    const first = await get({ after: before, limit: 2 });
    expect(first.body.map(({ id }: { id: string }) => id)).toEqual(ids.slice(0, 2));
    const next = await get({ after: first.body[1].timestamp, afterId: first.body[1].id, limit: 2 });
    expect(next.body.map(({ id }: { id: string }) => id)).toEqual(ids.slice(2));
    expect((await get({ after: timestamp.toISOString() })).body).toEqual([]);
    expect((await get({ readIds: ids[0] }, sender)).body).toEqual([
      expect.objectContaining({ id: ids[0], isRead: true }),
    ]);
  });

  it('creates one message for a concurrent or ambiguous retry of the same request', async () => {
    const [sender, peer] = [await makeUser(), await makeUser()];
    const room = (await request(app).post('/api/chat/rooms').set('Authorization', auth(sender)).send({ participantId: peer.id })).body;
    const path = `/api/chat/rooms/${room.id}/messages`;
    const requestId = uuid();
    const send = (content: string, user = sender) => request(app).post(path).set('Authorization', auth(user)).send({ content, requestId });
    const [first, retry] = await Promise.all([send(' hello '), send('hello')]);
    expect([first.status, retry.status]).toEqual([201, 201]);
    expect(first.body).toEqual(retry.body);
    expect((await send('different')).status).toBe(409);
    expect(await prisma.chatMessage.count({ where: { roomId: room.id } })).toBe(1);
    expect((await send('hello', peer)).status).toBe(201);
    expect(await prisma.chatMessage.count({ where: { roomId: room.id } })).toBe(2);
  });

  it('chats: a stranger can neither read, write nor mark as read', async () => {
    const [first, second, stranger] = [await makeUser(), await makeUser(), await makeUser()];
    const room = (await request(app).post('/api/chat/rooms').set('Authorization', auth(first)).send({ participantId: second.id })).body;
    const messages = `/api/chat/rooms/${room.id}/messages`;
    expect((await request(app).post(messages).set('Authorization', auth(first)).send({ content: 'private' })).status).toBe(201);

    const answers = [
      await request(app).get(messages).set('Authorization', auth(stranger)),
      await request(app).post(messages).set('Authorization', auth(stranger)).send({ content: 'hello' }),
      await request(app).post(`/api/chat/rooms/${room.id}/read`).set('Authorization', auth(stranger)),
    ];

    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
    expect(JSON.stringify(answers.map(({ body }) => body))).not.toContain('private');
    expect((await request(app).get('/api/chat/rooms').set('Authorization', auth(stranger))).body).toEqual([]);
    expect(await prisma.chatMessage.count()).toBe(1);
  });

  it('calls: a stranger can neither see, join nor end one', async () => {
    Object.assign(process.env, { LIVEKIT_URL: 'wss://calls.example.com', LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'secret'.repeat(8), CALLS_ENABLED: 'true' });
    const [caller, callee, stranger] = [await makeUser(), await makeUser(), await makeUser()];
    const id = uuid();
    await prisma.callSession.create({ data: { id, roomName: `call-${id}`, createdById: caller.id,
      participants: { create: [{ userId: caller.id, status: 'ACCEPTED' }, { userId: callee.id, status: 'INVITED' }] } } });

    const answers = [await request(app).get(`/api/calls/${id}`).set('Authorization', auth(stranger))];
    for (const action of ['accept', 'decline', 'miss', 'end']) {
      answers.push(await request(app).post(`/api/calls/${id}/${action}`).set('Authorization', auth(stranger)));
    }

    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
    expect(JSON.stringify(answers.map(({ body }) => body))).not.toContain('token');
    expect((await prisma.callSession.findUniqueOrThrow({ where: { id } })).status).toBe('RINGING');
    for (const name of ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'CALLS_ENABLED']) delete process.env[name];
  });

  it('purchases: each user sees only their own', async () => {
    const [owner, stranger] = [await makeUser(), await makeUser()];
    const product = await prisma.product.findFirstOrThrow();
    await prisma.oneTimePurchase.create({ data: { userId: owner.id, productId: product.id, provider: 'ADMIN', status: 'SUCCEEDED', amountCents: 0, currency: 'USD' } });

    const list = async (user: any) => (await request(app).get('/api/users/purchases').set('Authorization', auth(user))).body;
    expect(await list(owner)).toHaveLength(1);
    expect(await list(stranger)).toEqual([]);
  });
});
