import {
  isAppleAppStoreEnvironmentAllowed,
  normalizeAppleAppStoreEnvironment,
  resolveAppleAppStoreEnvironments,
} from '../../../services/apple/appleAppStoreEnvironment';

describe('appleAppStoreEnvironment', () => {
  describe('normalizeAppleAppStoreEnvironment', () => {
    it('normalizes valid environment names', () => {
      expect(normalizeAppleAppStoreEnvironment(' Production ')).toBe(
        'production',
      );
      expect(normalizeAppleAppStoreEnvironment('sandbox')).toBe('sandbox');
    });

    it('returns null for unsupported values', () => {
      expect(normalizeAppleAppStoreEnvironment('both')).toBeNull();
      expect(normalizeAppleAppStoreEnvironment('')).toBeNull();
      expect(normalizeAppleAppStoreEnvironment(undefined)).toBeNull();
    });
  });

  describe('resolveAppleAppStoreEnvironments', () => {
    it('defaults to production in production', () => {
      expect(resolveAppleAppStoreEnvironments(undefined, 'production')).toEqual([
        'production',
      ]);
    });

    it('defaults to both environments outside production', () => {
      expect(resolveAppleAppStoreEnvironments(undefined, 'test')).toEqual([
        'production',
        'sandbox',
      ]);
    });

    it('accepts explicit production or sandbox values', () => {
      expect(resolveAppleAppStoreEnvironments('production', 'production')).toEqual([
        'production',
      ]);
      expect(resolveAppleAppStoreEnvironments(' sandbox ', 'production')).toEqual([
        'sandbox',
      ]);
    });

    it('rejects both in production', () => {
      expect(() =>
        resolveAppleAppStoreEnvironments('both', 'production'),
      ).toThrow(
        'APPLE_APP_STORE_SERVER_ENVIRONMENT must be set to production or sandbox in production',
      );
    });

    it('allows both outside production', () => {
      expect(resolveAppleAppStoreEnvironments('both', 'development')).toEqual([
        'production',
        'sandbox',
      ]);
    });

    it('rejects invalid configuration values', () => {
      expect(() =>
        resolveAppleAppStoreEnvironments('staging', 'development'),
      ).toThrow(
        'APPLE_APP_STORE_SERVER_ENVIRONMENT must be one of production, sandbox, or both',
      );
    });
  });

  describe('isAppleAppStoreEnvironmentAllowed', () => {
    it('returns true only for allowed normalized environments', () => {
      expect(
        isAppleAppStoreEnvironmentAllowed(' production ', ['production']),
      ).toBe(true);
      expect(
        isAppleAppStoreEnvironmentAllowed('sandbox', ['production']),
      ).toBe(false);
      expect(
        isAppleAppStoreEnvironmentAllowed(undefined, ['production']),
      ).toBe(false);
    });
  });
});
