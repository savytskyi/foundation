import { expect, it } from "vitest";
import { api } from "../src/api/operations";
import { SessionClient } from "../src/session/client";

const origin = process.env.FOUNDATION_CHAT_SANDBOX_URL;

async function connect(email: string) {
  const url = new URL(origin!);
  expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
  const client = new SessionClient(url.origin, {
    read: async () => null,
    write: async () => undefined,
  });
  const signIn = await client.request(api.login, {
    body: { email, password: "sandbox-password" },
  });
  await client.signIn(signIn, 0);
  return { client, id: signIn.user.id };
}

it.skipIf(!origin)(
  "exchanges messages and manages a call through the real Foundation API",
  async () => {
    const customer = await connect("customer@example.com");
    const peer = await connect("mobile-peer@example.com");
    const room = await customer.client.request(api.defaultRoom);
    expect(room.participants.map((person) => person.id)).toEqual(
      expect.arrayContaining([customer.id, peer.id]),
    );
    expect((await peer.client.request(api.defaultRoom)).id).toBe(room.id);
    const params = { id: room.id };
    const chat = await customer.client.request(api.sendMessage, {
      params,
      body: { content: "Foundation chat integration fixture" },
    });
    expect(chat.senderId).toBe(customer.id);
    const items = await peer.client.request(api.messages, {
      params,
      query: { limit: 50 },
    });
    expect(items.some((item) => item.id === chat.id)).toBe(true);
    await peer.client.request(api.readMessages, { params });
    expect(await customer.client.request(api.callBusy)).toEqual({
      busy: false,
    });
    expect(
      await customer.client.request(api.callBusy, {
        query: { participantId: peer.id },
      }),
    ).toEqual({ busy: false });
    const call = await customer.client.request(api.createCall, {
      body: { participantId: peer.id, isVideo: false },
    });
    const callParams = { id: call.id };
    try {
      expect(call.token).toBeTruthy();
      expect(
        (await peer.client.request(api.incomingCalls)).some(
          (invite) => invite.id === call.id,
        ),
      ).toBe(true);
      const joined = await peer.client.request(api.acceptCall, {
        params: callParams,
      });
      expect(joined.status).toBe("ACTIVE");
      expect(joined.token).toBeTruthy();
      expect(
        (await customer.client.request(api.callStatus, { params: callParams }))
          .status,
      ).toBe("ACTIVE");
    } finally {
      await customer.client.request(api.endCall, { params: callParams });
    }
    expect(
      (await peer.client.request(api.callStatus, { params: callParams }))
        .status,
    ).toBe("ENDED");
  },
  30_000,
);

it.skipIf(!origin)(
  "declines, cancels and expires invitations without relying on a client timer",
  async () => {
    const customer = await connect("customer@example.com");
    const peer = await connect("mobile-peer@example.com");
    const start = () =>
      customer.client.request(api.createCall, {
        body: { participantId: peer.id, isVideo: false },
      });

    const declined = await start();
    expect(
      (
        await peer.client.request(api.declineCall, {
          params: { id: declined.id },
        })
      ).status,
    ).toBe("DECLINED");
    const canceled = await start();
    expect(
      (
        await customer.client.request(api.endCall, {
          params: { id: canceled.id },
        })
      ).status,
    ).toBe("CANCELED");

    const invite = await start();
    const params = { id: invite.id };
    expect(invite.ringExpiresAt).toBeGreaterThan(Date.now());
    await new Promise((resolve) =>
      setTimeout(resolve, invite.ringExpiresAt! - Date.now() + 10),
    );
    await expect(
      peer.client.request(api.acceptCall, { params }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await peer.client.request(api.incomingCalls)).toEqual([]);
    await expect
      .poll(
        async () =>
          (await peer.client.request(api.callStatus, { params })).status,
        {
          timeout: 8000,
        },
      )
      .toBe("MISSED");
    const missed = await peer.client.request(api.callStatus, { params });
    expect(missed.participants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: peer.id, status: "MISSED" }),
        expect.objectContaining({ userId: customer.id, status: "LEFT" }),
      ]),
    );
    expect(await customer.client.request(api.callBusy)).toEqual({
      busy: false,
    });
  },
  45_000,
);
