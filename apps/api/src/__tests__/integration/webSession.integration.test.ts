import { WEB_REFRESH_COOKIE } from '../../utils/webSession';
import { auth, makeUser, newApp, prisma, request, reset, stubEmail } from './helpers';

const PASSWORD = 'password-1';
const COOKIE_MODE = { 'X-Session-Transport': 'cookie' };

let app: any;
beforeEach(async () => {
  await reset();
  stubEmail();
  app = await newApp();
});
afterEach(() => jest.restoreAllMocks());

const post = (path: string, body: object, headers: Record<string, string> = COOKIE_MODE) =>
  request(app).post(`/api/auth/${path}`).set(headers).send(body);
const setCookie = (response: any): string => (response.headers['set-cookie'] ?? []).join('\n');
const cookieOf = (response: any): string => setCookie(response).split(';')[0];

async function signIn(email: string) {
  const user = await makeUser({ email }, PASSWORD);
  const response = await post('login', { email, password: PASSWORD });
  return { user, response, headers: { ...COOKIE_MODE, Cookie: cookieOf(response) } };
}

describe('browser sessions', () => {
  it('keep the refresh token out of the answer and out of reach of scripts', async () => {
    const { response } = await signIn('ada@example.com');
    expect(response.body).toHaveProperty('access');
    expect(response.body).not.toHaveProperty('refresh');
    expect(setCookie(response)).toMatch(new RegExp(`^${WEB_REFRESH_COOKIE}=[^;]+;.*Path=/api/auth;.*HttpOnly; SameSite=Lax`));

    const registered = await post('register', { name: 'Bea', email: 'bea@example.com', password: PASSWORD });
    expect(registered.status).toBe(201);
    expect(registered.body).not.toHaveProperty('refresh');
    expect(setCookie(registered)).toContain('HttpOnly');
  });

  it('are refreshed from the cookie, for the user who is meant only', async () => {
    const { user, headers } = await signIn('ada@example.com');
    const refreshed = await post('refresh', { userId: user.id }, headers);
    expect(refreshed.status).toBe(200);
    expect(Object.keys(refreshed.body)).toEqual(['access']);
    expect(setCookie(refreshed)).toContain('HttpOnly');

    for (const body of [{}, { userId: 'somebody-else' }]) {
      const refused = await post('refresh', body, headers);
      expect(refused.status).toBe(401);
      expect(setCookie(refused)).toBe('');
    }
    expect((await post('refresh', { userId: user.id })).status).toBe(401);
  });

  it('cannot be used by a page that cannot send the header', async () => {
    const { user, headers } = await signIn('ada@example.com');
    const plain = { Cookie: headers.Cookie };
    expect((await post('refresh', { userId: user.id }, plain)).status).toBe(400);
    expect((await post('logout', { userId: user.id }, plain)).status).toBe(204);
    expect((await post('refresh', { userId: user.id }, headers)).status).toBe(200);
  });

  it('refuse the preflight of another website', async () => {
    const preflight = await request(app).options('/api/auth/refresh')
      .set({ Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-session-transport' });
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('end on logout, also when the access token has expired', async () => {
    const { user, headers } = await signIn('ada@example.com');
    const answer = await post('logout', { userId: user.id }, headers);
    expect(answer.status).toBe(204);
    expect(setCookie(answer)).toMatch(new RegExp(`^${WEB_REFRESH_COOKIE}=;.*Path=/api/auth;.*Expires=Thu, 01 Jan 1970`));
    expect((await post('refresh', { userId: user.id }, headers)).status).toBe(401);
  });

  it('a late logout of one user does not end the session of the next', async () => {
    const ada = await signIn('ada@example.com');
    const bea = await signIn('bea@example.com');
    const answer = await post('logout', { userId: ada.user.id }, { ...bea.headers, Authorization: auth(ada.user) });
    expect(answer.status).toBe(204);
    expect(setCookie(answer)).toBe('');
    expect((await post('refresh', { userId: bea.user.id }, bea.headers)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ada.user.id } })).tokenVersion).toBe(1);
  });

  it('take over a session that an older version of the web app kept in localStorage', async () => {
    const user = await makeUser({ email: 'ada@example.com' }, PASSWORD);
    const old = await post('login', { email: 'ada@example.com', password: PASSWORD }, {});
    const moved = await post('refresh', { userId: user.id, refreshToken: old.body.refresh });
    expect(moved.status).toBe(200);
    expect(moved.body).not.toHaveProperty('refresh');
    expect((await post('refresh', { userId: user.id }, { ...COOKIE_MODE, Cookie: cookieOf(moved) })).status).toBe(200);
  });

  it('treat an unreadable cookie as no session', async () => {
    const answer = await post('refresh', { userId: 'x' }, { ...COOKIE_MODE, Cookie: `${WEB_REFRESH_COOKIE}=%` });
    expect(answer.status).toBe(401);
  });

  it('leave installed apps as they were: tokens in the body and no cookie', async () => {
    await makeUser({ email: 'ada@example.com' }, PASSWORD);
    const signedIn = await post('login', { email: 'ada@example.com', password: PASSWORD }, {});
    expect(signedIn.body).toHaveProperty('refresh');
    const refreshed = await post('refresh', { refreshToken: signedIn.body.refresh }, {});
    expect(Object.keys(refreshed.body).sort()).toEqual(['access', 'refresh']);
    expect(setCookie(signedIn) + setCookie(refreshed)).toBe('');
  });
});
