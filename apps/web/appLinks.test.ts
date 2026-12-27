import { describe, expect, it } from 'vitest';
import { createAppLinkFiles } from './appLinks';

// Invented values with the right form.
const sha = Array.from({ length: 32 }, () => 'AB').join(':');
const android = { APP_LINK_ANDROID_APP_ID: 'com.acme.app', APP_LINK_ANDROID_SHA256: sha };
const apple = { APP_LINK_APPLE_APP_IDS: 'ABCDE12345.com.acme.app' };

describe('app link files', () => {
  it('writes nothing without settings', () => {
    expect(createAppLinkFiles({ APP_LINK_ANDROID_APP_ID: ' ', APP_LINK_APPLE_APP_IDS: '' })).toEqual([]);
  });

  it('writes both files, for every certificate and app', () => {
    const [assetLinks, association] = createAppLinkFiles({
      ...android,
      APP_LINK_ANDROID_SHA256: `${sha}, ${sha.toLowerCase()}`,
      ...apple,
    });

    expect(assetLinks.fileName).toBe('.well-known/assetlinks.json');
    expect(JSON.parse(assetLinks.source)).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'com.acme.app', sha256_cert_fingerprints: [sha, sha] },
    }]);
    expect(association.fileName).toBe('.well-known/apple-app-site-association');
    expect(JSON.parse(association.source)).toEqual({
      applinks: {
        details: [{ appIDs: ['ABCDE12345.com.acme.app'], components: [{ '/': '/home' }, { '/': '/home/*' }, { '/': '/auth/*' }] }],
      },
    });
  });

  it('needs only the platforms you publish on', () => {
    expect(createAppLinkFiles(android)).toHaveLength(1);
    expect(createAppLinkFiles(apple)).toHaveLength(1);
  });

  it.each([
    ['the app ID of the template', { ...android, APP_LINK_ANDROID_APP_ID: 'com.example.saas' }, 'is not the ID of your app'],
    ['no certificate', { ...android, APP_LINK_ANDROID_SHA256: '' }, 'APP_LINK_ANDROID_SHA256 is required'],
    ['no app ID', { ...android, APP_LINK_ANDROID_APP_ID: '' }, 'APP_LINK_ANDROID_APP_ID'],
    ['a SHA-1 certificate', { ...android, APP_LINK_ANDROID_SHA256: sha.slice(0, 59) }, 'is not a SHA-256 fingerprint'],
    ['no Apple team', { APP_LINK_APPLE_APP_IDS: 'com.acme.app' }, 'team ID'],
    ['a placeholder', { APP_LINK_APPLE_APP_IDS: 'ABCDE12345.<BUNDLE_ID>' }, 'is not the ID of your app'],
  ])('stops the build with %s', (_case, env, message) => {
    expect(() => createAppLinkFiles(env)).toThrow(message);
  });
});
