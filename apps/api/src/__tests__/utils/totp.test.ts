import crypto from 'crypto';
import {
  buildTotpAuthUrl,
  generateTotpSecret,
  verifyTotpCode,
} from '../../utils/totp';

const RFC_6238_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('totp utilities', () => {
  describe('verifyTotpCode', () => {
    it('accepts a known RFC 6238 SHA1 test vector truncated to six digits', () => {
      expect(verifyTotpCode(RFC_6238_SECRET, '287082', new Date(59_000))).toBe(true);
      expect(verifyTotpCode(RFC_6238_SECRET, '081804', new Date(1_111_111_109_000))).toBe(true);
      expect(verifyTotpCode(RFC_6238_SECRET, '279037', new Date(2_000_000_000_000))).toBe(true);
    });

    it('accepts one adjacent 30-second window on either side for clock drift', () => {
      const nowAtCounterOne = new Date(59_000);

      expect(verifyTotpCode(RFC_6238_SECRET, '755224', nowAtCounterOne)).toBe(true);
      expect(verifyTotpCode(RFC_6238_SECRET, '359152', nowAtCounterOne)).toBe(true);
    });

    it('rejects codes outside the allowed clock-drift window', () => {
      expect(verifyTotpCode(RFC_6238_SECRET, '081804', new Date(59_000))).toBe(false);
    });

    it('rejects non-six-digit codes without attempting verification', () => {
      expect(verifyTotpCode(RFC_6238_SECRET, '12345', new Date(59_000))).toBe(false);
      expect(verifyTotpCode(RFC_6238_SECRET, '1234567', new Date(59_000))).toBe(false);
      expect(verifyTotpCode(RFC_6238_SECRET, 'ABCDEF', new Date(59_000))).toBe(false);
    });

    it('normalizes lowercase, whitespace, and padding in stored secrets', () => {
      const formattedSecret = 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq====';

      expect(verifyTotpCode(formattedSecret, '287082', new Date(59_000))).toBe(true);
    });

    it('returns false instead of throwing for malformed stored secrets', () => {
      expect(verifyTotpCode('not-a-valid-secret!', '123456', new Date(59_000))).toBe(false);
    });
  });

  describe('generateTotpSecret', () => {
    it('generates a 160-bit base32 secret without padding', () => {
      const secret = generateTotpSecret();

      expect(secret).toHaveLength(32);
      expect(secret).toMatch(/^[A-Z2-7]+$/);
    });

    it('encodes trailing bits when the random byte length is not divisible by five bits', () => {
      const randomBytesSpy = jest
        .spyOn(crypto, 'randomBytes')
        .mockReturnValue(Buffer.from([0xff]) as never);

      try {
        expect(generateTotpSecret()).toBe('74');
      } finally {
        randomBytesSpy.mockRestore();
      }
    });
  });

  describe('buildTotpAuthUrl', () => {
    it('builds an authenticator-compatible otpauth URL with an encoded label and TOTP parameters', () => {
      const url = new URL(buildTotpAuthUrl({
        issuer: 'MFA Admin',
        accountName: 'owner+alerts@example.com',
        secret: RFC_6238_SECRET,
      }));

      expect(url.protocol).toBe('otpauth:');
      expect(url.hostname).toBe('totp');
      expect(decodeURIComponent(url.pathname.slice(1))).toBe('MFA Admin:owner+alerts@example.com');
      expect(url.searchParams.get('secret')).toBe(RFC_6238_SECRET);
      expect(url.searchParams.get('issuer')).toBe('MFA Admin');
      expect(url.searchParams.get('algorithm')).toBe('SHA1');
      expect(url.searchParams.get('digits')).toBe('6');
      expect(url.searchParams.get('period')).toBe('30');
    });
  });
});
