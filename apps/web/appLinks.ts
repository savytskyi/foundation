// The two files that let https links to this website open the mobile app. They belong to the website, because
// they prove that its owner agrees. See docs/APP_LINKS.md in apps/mobile.

/** Pages that exist in the app too. The Android manifest and the templates in apps/mobile list the same ones. */
export const APP_LINK_PATHS = ['/home', '/home/*', '/auth/*'];

type Env = Record<string, string | undefined>;
type AppLinkFile = { fileName: string; source: string };

const APP_ID = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/;
const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const TEAM_ID = /^[A-Z0-9]{10}$/;

const list = (value: string | undefined) => (value ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);
const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function requireAppId(name: string, value: string) {
  if (!APP_ID.test(value) || value.startsWith('com.example.')) {
    throw new Error(`${name}: "${value}" is not the ID of your app. Use the one the app is published with.`);
  }
}

/** Nothing without settings. A wrong value stops the build, because phones ignore a wrong file without a word. */
export function createAppLinkFiles(env: Env): AppLinkFile[] {
  const files: AppLinkFile[] = [];
  const packageName = env.APP_LINK_ANDROID_APP_ID?.trim() ?? '';
  const fingerprints = list(env.APP_LINK_ANDROID_SHA256).map((value) => value.toUpperCase());
  const appleIds = list(env.APP_LINK_APPLE_APP_IDS);

  if (packageName || fingerprints.length > 0) {
    requireAppId('APP_LINK_ANDROID_APP_ID', packageName);
    if (fingerprints.length === 0) {
      throw new Error('APP_LINK_ANDROID_SHA256 is required with APP_LINK_ANDROID_APP_ID.');
    }
    for (const fingerprint of fingerprints) {
      if (!SHA256.test(fingerprint)) {
        throw new Error(`APP_LINK_ANDROID_SHA256: "${fingerprint}" is not a SHA-256 fingerprint (32 pairs, separated by colons).`);
      }
    }
    files.push({
      fileName: '.well-known/assetlinks.json',
      source: toJson([{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: fingerprints },
      }]),
    });
  }

  if (appleIds.length > 0) {
    for (const appleId of appleIds) {
      const [teamId, ...bundleId] = appleId.split('.');
      if (!TEAM_ID.test(teamId)) {
        throw new Error(`APP_LINK_APPLE_APP_IDS: "${appleId}" must start with your 10-character team ID, then a dot and the bundle ID.`);
      }
      requireAppId('APP_LINK_APPLE_APP_IDS', bundleId.join('.'));
    }
    files.push({
      fileName: '.well-known/apple-app-site-association',
      source: toJson({
        applinks: { details: [{ appIDs: appleIds, components: APP_LINK_PATHS.map((path) => ({ '/': path })) }] },
      }),
    });
  }

  return files;
}
