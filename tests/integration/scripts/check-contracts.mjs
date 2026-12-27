// Finds drift between the shared contract, the API and the clients without starting anything.
// The other half runs in the tests of each application: the API answers every entry of the contract,
// and each client asserts that it sends exactly these requests.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import config from '../lib/config.js';

const { root, apps } = config;
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const { paths } = JSON.parse(read('packages/contracts/openapi.json'));
const { requests, errorCodes, enums } = JSON.parse(read('packages/contracts/client-contract.json'));
const fixtures = JSON.parse(read('packages/contracts/response-fixtures.json'));
const problems = [];

// Each contract entry is a documented route. A test of the API keeps openapi.json equal to its routes.
const routes = Object.entries(paths).flatMap(([route, methods]) => Object.keys(methods).map((method) => [method.toUpperCase(), new RegExp(`^${route.replace(/\{[^}]+\}/g, '[^/]+')}/?$`)]));
for (const [name, { method, path: route, status, responseFixture }] of Object.entries(requests)) {
  const pathname = route.split('?')[0];
  if (!routes.some(([m, pattern]) => m === method && pattern.test(pathname))) problems.push(`contract entry "${name}": ${method} ${route} is not in openapi.json`);
  if (responseFixture) {
    const documentedPath = pathname.replace(/:([a-zA-Z]+)/g, '{$1}');
    const schema = paths[documentedPath]?.[method.toLowerCase()]?.responses?.[status]?.content?.['application/json']?.schema;
    if (!schema || !Object.hasOwn(fixtures, responseFixture)) {
      problems.push(`contract entry "${name}": ${method} ${route} must document a JSON response and provide fixture ${responseFixture}`);
    }
  }
}

// Error codes and enums are the ones the API has.
const sameSet = (what, contract, api) => {
  for (const value of contract) if (!api.includes(value)) problems.push(`${what}: ${value} is in the contract, but not in the API`);
  for (const value of api) if (!contract.includes(value)) problems.push(`${what}: ${value} is in the API, but not in the contract`);
};
const errorType = /export type PublicErrorCode =([^;]+);/.exec(read('apps/api/src/lib/errors.ts'))[1];
sameSet('error codes', Object.keys(errorCodes), errorType.match(/[A-Z_]{2,}/g));
const schema = read('apps/api/prisma/schema.prisma');
for (const [name, model] of Object.entries({ subscriptionStatus: 'SubscriptionStatus', transactionStatus: 'TransactionStatus', provider: 'SubscriptionProvider' })) {
  sameSet(name, enums[name], new RegExp(`enum ${model} \\{([^}]+)\\}`).exec(schema)[1].match(/\w+/g));
}

// Addresses in the source of a client that the API does not have.
const clientSources = { web: 'src', admin: 'src', mobile: 'lib' };
let calls = 0;
for (const [app, dir] of Object.entries(clientSources)) {
  const found = execFileSync('git', ['grep', '-hoE', `['"\`]/api/[^'"\`?]*`, '--', dir, ':!*.test.*', ':!*/test/*'], { cwd: apps[app], encoding: 'utf8' });
  for (const literal of new Set(found.split('\n').filter(Boolean).map((line) => line.slice(1)))) {
    if (literal.startsWith('/api/users/debug-push')) continue; // Exists in development only, and is not documented.
    const route = literal.replace(/\$queryString$/, '').replace(/\$\{[^}]*\}?|\$\w+/g, 'x').replace(/\/$/, '');
    if (route.split('/').length < 4 && !paths[route]) continue; // A prefix, not a whole address.
    calls += 1;
    if (!routes.some(([, pattern]) => pattern.test(route))) problems.push(`${app}: ${literal} is not a route of the API`);
  }
}
// Pages that open the mobile app: Android, Apple and the website must name the same ones.
const { APP_LINK_PATHS, createAppLinkFiles } = await import(new URL('../../../apps/web/appLinks.ts', import.meta.url));
const appLinkPaths = {
  'AndroidManifest.xml': [...read('apps/mobile/android/app/src/main/AndroidManifest.xml').matchAll(/android:path(Prefix)?="(\/[^"]*)"/g)].map(([, isPrefix, value]) => (isPrefix ? `${value}*` : value)),
  'apple-app-site-association.template.json': JSON.parse(read('apps/mobile/app-links/apple-app-site-association.template.json')).applinks.details[0].components.map((component) => component['/']),
};
for (const [file, found] of Object.entries(appLinkPaths)) {
  if (`${found.sort()}` !== `${[...APP_LINK_PATHS].sort()}`) problems.push(`app links: ${file} has ${found}, but apps/web/appLinks.ts has ${APP_LINK_PATHS}`);
}
// The templates and the generated files have the same form. All values here are invented.
const [assetLinks, association] = createAppLinkFiles({ APP_LINK_ANDROID_APP_ID: 'com.acme.app', APP_LINK_ANDROID_SHA256: Array(32).fill('AB').join(':'), APP_LINK_APPLE_APP_IDS: 'ABCDE12345.com.acme.app' });
const shapeOf = (json) => JSON.stringify(JSON.parse(json), (key, value) => (['package_name', 'sha256_cert_fingerprints', 'appIDs'].includes(key) ? '…' : value));
for (const [template, generated] of [['assetlinks', assetLinks], ['apple-app-site-association', association]]) {
  if (shapeOf(read(`apps/mobile/app-links/${template}.template.json`)) !== shapeOf(generated.source)) problems.push(`app links: ${template}.template.json differs from the file that apps/web/appLinks.ts writes`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Contracts agree: ${Object.keys(requests).length} entries, ${Object.keys(errorCodes).length} error codes, ${calls} addresses used by the clients.`);
