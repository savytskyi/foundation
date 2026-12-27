import type { Server } from 'node:http';
import { auth, makeUser, newApp, prisma, request, reset } from './helpers';

const mockObjects = new Set<string>();
const mockDelete = jest.fn(async (name: string) => { mockObjects.delete(name); });
const mockSave = jest.fn(async (name: string) => { mockObjects.add(name); });
const mockFile = (name: string) => ({
  name,
  save: () => mockSave(name),
  makePublic: async () => undefined,
  delete: () => mockDelete(name),
});

jest.mock('firebase-admin', () => ({
  app: () => ({}),
  storage: () => ({
    bucket: () => ({
      name: 'test-bucket',
      file: mockFile,
      getFiles: async ({ prefix }: { prefix: string }) => [
        [...mockObjects].filter((name) => name.startsWith(prefix)).map(mockFile),
      ],
    }),
  }),
}));

const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const legacyPhoto = (id: string) => `profiles/${id}_123.png`;
const url = (key: string) => `https://storage.googleapis.com/test-bucket/${key}`;

let app: Server;
const upload = (token: string) => request(app).post('/api/users/profile/photo')
  .set('Authorization', token).send({ imageBase64 });
const deleteAccount = (token: string) => request(app).delete('/api/settings/account')
  .set('Authorization', token).send({});

beforeEach(async () => {
  await reset();
  mockObjects.clear();
  jest.clearAllMocks();
  process.env.FIREBASE_STORAGE_BUCKET = 'test-bucket';
  app = await newApp();
});

afterEach(() => {
  delete process.env.FIREBASE_STORAGE_BUCKET;
});

it('cleans up a replaced legacy photo and a photo cleared through profile settings', async () => {
  const user = await makeUser();
  const previous = legacyPhoto(user.id);
  mockObjects.add(previous);
  await prisma.user.update({ where: { id: user.id }, data: { profilePhotoUrl: url(previous) } });

  const { body } = await upload(auth(user)).expect(200);
  expect([...mockObjects].map(url)).toEqual([body.profilePhotoUrl]);
  expect(mockDelete).toHaveBeenCalledWith(previous);

  await request(app).put('/api/users/profile')
    .set('Authorization', auth(user)).send({ profilePhotoUrl: null }).expect(200);
  expect(mockObjects.size).toBe(0);
});

it('only cleans up owned photos even when a legacy profile points to somebody else’s photo', async () => {
  const other = await makeUser();
  const otherPhoto = legacyPhoto(other.id);
  const user = await makeUser({ profilePhotoUrl: url(otherPhoto) });
  const previous = legacyPhoto(user.id);
  const unrelated = `profiles/${user.id}_notes.png`;
  [otherPhoto, previous, unrelated].forEach((key) => mockObjects.add(key));

  await upload(auth(user)).expect(200);
  expect(mockDelete).not.toHaveBeenCalled();
  await request(app).put('/api/users/profile')
    .set('Authorization', auth(user)).send({ profilePhotoUrl: url(otherPhoto) }).expect(400);

  await deleteAccount(auth(user)).expect(200);
  expect(mockObjects).toEqual(new Set([otherPhoto, unrelated]));
});

it('keeps the replacement and completes account deletion when storage refuses a delete', async () => {
  const user = await makeUser();
  const previous = legacyPhoto(user.id);
  mockObjects.add(previous);
  await prisma.user.update({ where: { id: user.id }, data: { profilePhotoUrl: url(previous) } });

  mockDelete.mockRejectedValueOnce(new Error('Storage unavailable'));
  const { body } = await upload(auth(user)).expect(200);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ profilePhotoUrl: body.profilePhotoUrl });
  expect(mockObjects.has(previous)).toBe(true);

  mockDelete.mockRejectedValueOnce(new Error('Storage unavailable'));
  await deleteAccount(auth(user)).expect(200);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: true, profilePhotoUrl: null });
  expect(mockObjects.size).toBe(1);
});

it('removes an in-flight upload if account deletion wins the database update', async () => {
  const user = await makeUser();
  const token = auth(user);
  let releaseUpload!: () => void;
  const uploadPaused = new Promise<void>((resolve) => { releaseUpload = resolve; });
  let started!: () => void;
  const uploading = new Promise<void>((resolve) => { started = resolve; });
  mockSave.mockImplementationOnce(async (name) => {
    started();
    await uploadPaused;
    mockObjects.add(name);
  });

  const pending = upload(token).expect(409).then((response) => response);
  try {
    await uploading;
    await deleteAccount(token).expect(200);
  } finally {
    releaseUpload();
    await pending;
  }
  expect(mockObjects.size).toBe(0);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
    .toMatchObject({ isDeleted: true, profilePhotoUrl: null });
});
