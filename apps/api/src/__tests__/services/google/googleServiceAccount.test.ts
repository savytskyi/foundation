import {
  normalizeGoogleServiceAccount,
  parseGoogleServiceAccountJson,
} from '../../../services/google/googleServiceAccount';

describe('googleServiceAccount helpers', () => {
  describe('normalizeGoogleServiceAccount', () => {
    it('returns null for invalid input types', () => {
      expect(normalizeGoogleServiceAccount(null)).toBeNull();
      expect(normalizeGoogleServiceAccount('string')).toBeNull();
      expect(normalizeGoogleServiceAccount([])).toBeNull();
    });

    it('returns null when client email is missing or blank', () => {
      expect(
        normalizeGoogleServiceAccount({
          private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
        }),
      ).toBeNull();

      expect(
        normalizeGoogleServiceAccount({
          client_email: '   ',
          private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
        }),
      ).toBeNull();
    });

    it('returns null when private key is missing or blank', () => {
      expect(
        normalizeGoogleServiceAccount({
          client_email: 'service@example.com',
        }),
      ).toBeNull();

      expect(
        normalizeGoogleServiceAccount({
          client_email: 'service@example.com',
          private_key: '   ',
        }),
      ).toBeNull();
    });

    it('normalizes snake_case account fields and escaped newlines', () => {
      const result = normalizeGoogleServiceAccount({
        client_email: 'service@example.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
        project_id: 'project-1',
      });

      expect(result).toEqual({
        client_email: 'service@example.com',
        private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----',
        project_id: 'project-1',
      });
    });

    it('normalizes camelCase account fields and trims projectId', () => {
      const result = normalizeGoogleServiceAccount({
        clientEmail: 'camel@example.com',
        privateKey: 'key-content',
        projectId: '  project-2  ',
      });

      expect(result).toEqual({
        client_email: 'camel@example.com',
        private_key: 'key-content',
        project_id: 'project-2',
      });
    });

    it('returns undefined project_id when project field is blank', () => {
      const result = normalizeGoogleServiceAccount({
        client_email: 'service@example.com',
        private_key: 'key-content',
        project_id: '  ',
      });

      expect(result).toEqual({
        client_email: 'service@example.com',
        private_key: 'key-content',
        project_id: undefined,
      });
    });
  });

  describe('parseGoogleServiceAccountJson', () => {
    it('returns null when json is invalid', () => {
      expect(parseGoogleServiceAccountJson('{bad-json')).toBeNull();
    });

    it('returns null when json does not include required account fields', () => {
      expect(parseGoogleServiceAccountJson(JSON.stringify({ project_id: 'project-1' }))).toBeNull();
    });

    it('parses and normalizes valid json account data', () => {
      const result = parseGoogleServiceAccountJson(
        JSON.stringify({
          client_email: 'service@example.com',
          private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----',
          project_id: 'project-1',
        }),
      );

      expect(result).toEqual({
        client_email: 'service@example.com',
        private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----',
        project_id: 'project-1',
      });
    });
  });
});
