import { execFileSync } from 'child_process';
import { X509Certificate } from 'crypto';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import os from 'os';
import path from 'path';
import { SignedDataVerifier } from '@apple/app-store-server-library';
import { AppleSignedDataVerifier } from '../../services/apple/appleSignedDataVerifier';

/** A private certificate authority with the same shape as Apple's. Verified by Apple's real library. */
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'apple-ca-'));
const originalEnv = { ...process.env };
const pem = (name: string) => fs.readFileSync(path.join(directory, name), 'utf8');
const der = (name: string) => new X509Certificate(pem(`${name}.pem`)).raw.toString('base64');
const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: directory, stdio: 'pipe' });

const CA = 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n';
const MARK_INTERMEDIATE = '1.2.840.113635.100.6.2.1=ASN1:NULL\n';
const MARK_LEAF = '1.2.840.113635.100.6.11.1=ASN1:NULL\n';

function issue(name: string, issuer: string, extensions: string) {
  fs.writeFileSync(path.join(directory, `${name}.ext`), extensions);
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`);
  openssl('req', '-new', '-key', `${name}.key`, '-subj', `/CN=${name}`, '-out', `${name}.csr`);
  openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${issuer}.pem`, '-CAkey', `${issuer}.key`, '-set_serial', String(Math.floor(Math.random() * 1e9)), '-days', '30', '-extfile', `${name}.ext`, '-out', `${name}.pem`);
}

beforeAll(() => {
  for (const root of ['root', 'otherRoot']) {
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${root}.key`);
    openssl('req', '-x509', '-new', '-key', `${root}.key`, '-subj', `/CN=${root}`, '-days', '30', '-out', `${root}.pem`);
  }
  issue('intermediate', 'root', CA + MARK_INTERMEDIATE);
  issue('leaf', 'intermediate', `basicConstraints=critical,CA:FALSE\n${MARK_LEAF}`);
  issue('unmarkedLeaf', 'intermediate', 'basicConstraints=critical,CA:FALSE\n');
  issue('developer', 'root', `basicConstraints=critical,CA:FALSE\n${MARK_INTERMEDIATE}`);
  issue('forged', 'developer', `basicConstraints=critical,CA:FALSE\n${MARK_LEAF}`);
  issue('otherIntermediate', 'otherRoot', CA + MARK_INTERMEDIATE);
  issue('otherLeaf', 'otherIntermediate', `basicConstraints=critical,CA:FALSE\n${MARK_LEAF}`);
});
afterAll(() => fs.rmSync(directory, { recursive: true, force: true }));

let revocationCheck: jest.SpyInstance;
beforeEach(() => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    APPLE_ROOT_CA_PEM: pem('root.pem'),
    APPLE_APP_BUNDLE_ID: 'com.audit.app',
    APPLE_APP_STORE_APP_ID: '123456',
    APPLE_APP_STORE_SERVER_ENVIRONMENT: 'production',
  });
  // The only simulated part: asking Apple over the network whether a certificate was revoked.
  revocationCheck = jest.spyOn(SignedDataVerifier.prototype as any, 'checkOCSPStatus').mockResolvedValue(undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

const transaction = { bundleId: 'com.audit.app', environment: 'Production', transactionId: '1', signedDate: Date.now() };
const sign = (payload: object, chain = ['leaf', 'intermediate', 'root'], key = chain[0]) =>
  jwt.sign(payload, pem(`${key}.key`), { algorithm: 'ES256', header: { alg: 'ES256', x5c: chain.map(der) } as any });
const verify = (signed: string, kind: any = 'transaction') => new AppleSignedDataVerifier().verifyAndDecode(signed, kind);

it('accepts data signed by a complete, correctly marked chain, and checks revocation', async () => {
  expect(await verify(sign(transaction))).toMatchObject(transaction);
  expect(revocationCheck).toHaveBeenCalledTimes(2);
});

it('accepts a notification for this app only', async () => {
  const notification = (data: object) => sign({
    notificationType: 'TEST', notificationUUID: 'u', version: '2.0', signedDate: Date.now(),
    data: { bundleId: 'com.audit.app', appAppleId: 123456, environment: 'Production', ...data },
  });
  expect(await verify(notification({}), 'notification')).toMatchObject({ notificationType: 'TEST' });
  expect(await verify(notification({ appAppleId: 999 }), 'notification')).toBeNull();
  expect(await verify(notification({ bundleId: 'com.other' }), 'notification')).toBeNull();
});

it.each([
  ['a leaf signed by an ordinary certificate', () => sign(transaction, ['forged', 'developer', 'root'])],
  ['a leaf without the App Store marker', () => sign(transaction, ['unmarkedLeaf', 'intermediate', 'root'])],
  ['another root', () => sign(transaction, ['otherLeaf', 'otherIntermediate', 'otherRoot'])],
  ['a shortened chain', () => sign(transaction, ['leaf', 'intermediate'])],
  ['a signature by a different key', () => sign(transaction, ['leaf', 'intermediate', 'root'], 'unmarkedLeaf')],
  ['another app', () => sign({ ...transaction, bundleId: 'com.other' })],
  ['sandbox data on a production server', () => sign({ ...transaction, environment: 'Sandbox' })],
  ['locally signed Xcode data', () => sign({ ...transaction, environment: 'Xcode' })],
  ['an unsigned token', () => jwt.sign(transaction, '', { algorithm: 'none' })],
  ['garbage', () => 'garbage'],
])('refuses %s', async (_name, build) => {
  expect(await verify(build())).toBeNull();
});

it('refuses data while revocation cannot be checked', async () => {
  revocationCheck.mockRejectedValue(new Error('offline'));
  issue('freshLeaf', 'intermediate', `basicConstraints=critical,CA:FALSE\n${MARK_LEAF}`);
  expect(await verify(sign(transaction, ['freshLeaf', 'intermediate', 'root']))).toBeNull();
});
