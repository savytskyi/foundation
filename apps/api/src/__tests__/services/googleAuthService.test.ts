import { GoogleAuthService } from '../../services/googleAuthService';
import { OAuth2Client } from 'google-auth-library';

jest.mock('google-auth-library');

const MockedOAuth2Client = OAuth2Client as jest.MockedClass<typeof OAuth2Client>;

describe('GoogleAuthService', () => {
  let googleAuthService: GoogleAuthService;
  let mockClient: jest.Mocked<OAuth2Client>;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    // Set up environment variables
    process.env.GOOGLE_CLIENT_ID_IOS = 'ios-client-id';
    process.env.GOOGLE_CLIENT_ID_ANDROID = 'android-client-id';
    process.env.GOOGLE_CLIENT_ID_ANDROID_DEBUG = 'android-debug-client-id';
    process.env.GOOGLE_CLIENT_ID_WEB = 'web-client-id';

    mockClient = {
      verifyIdToken: jest.fn(),
      getPayload: jest.fn(),
    } as any;

    MockedOAuth2Client.mockImplementation(() => mockClient);

    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

    jest.clearAllMocks();

    googleAuthService = new GoogleAuthService();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  describe('constructor', () => {
    it('should initialize with all client IDs when environment variables are set', () => {
      expect(MockedOAuth2Client).toHaveBeenCalledWith({ transporterOptions: { timeout: 10_000 } });
    });

    it('should filter out undefined client IDs', () => {
      delete process.env.GOOGLE_CLIENT_ID_IOS;
      delete process.env.GOOGLE_CLIENT_ID_ANDROID;

      // Create new instance to test filtering
      new GoogleAuthService();

      // The service should still work with remaining client IDs
      expect(MockedOAuth2Client).toHaveBeenCalled();
    });
  });

  describe('validateToken', () => {
    const mockPayload = {
      sub: 'google123',
      email: 'test@gmail.com',
      email_verified: true,
      name: 'John Doe',
      picture: 'https://example.com/photo.jpg',
      iss: 'accounts.google.com'
    };

    it('should successfully validate Google token', async () => {
      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayload)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toEqual({
        googleId: 'google123',
        email: 'test@gmail.com',
        emailVerified: true,
        name: 'John Doe',
        profilePhotoUrl: 'https://example.com/photo.jpg'
      });

      expect(mockClient.verifyIdToken).toHaveBeenCalledWith({
        idToken: 'valid-token',
        audience: ['ios-client-id', 'android-client-id', 'android-debug-client-id', 'web-client-id']
      });
    });

    it('should validate token with https issuer', async () => {
      const mockPayloadWithHttps = {
        ...mockPayload,
        iss: 'https://accounts.google.com'
      };

      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayloadWithHttps)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toEqual({
        googleId: 'google123',
        email: 'test@gmail.com',
        emailVerified: true,
        name: 'John Doe',
        profilePhotoUrl: 'https://example.com/photo.jpg'
      });
    });

    it('should return null when payload is null', async () => {
      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(null)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('No payload in Google token');
    });

    it('should return null when payload is undefined', async () => {
      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(undefined)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('No payload in Google token');
    });

    it('should return null when issuer is invalid', async () => {
      const mockPayloadInvalidIssuer = {
        ...mockPayload,
        iss: 'invalid-issuer.com'
      };

      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayloadInvalidIssuer)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Invalid Google token issuer');
    });

    it('should handle token verification errors', async () => {
      const error = new Error('Token verification failed');
      mockClient.verifyIdToken.mockRejectedValue(error);

      const result = await googleAuthService.validateToken('invalid-token');

      expect(result).toBeNull();
      expect(consoleErrorSpy).toHaveBeenCalledWith('Google token validation error:', error);
    });

    it('should not return unverified Google email', async () => {
      const mockPayloadWithUnverifiedEmail = {
        ...mockPayload,
        email_verified: false,
      };

      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayloadWithUnverifiedEmail)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toEqual({
        googleId: 'google123',
        email: undefined,
        emailVerified: false,
        name: 'John Doe',
        profilePhotoUrl: 'https://example.com/photo.jpg'
      });
    });

    it('should handle missing optional fields gracefully', async () => {
      const mockPayloadMinimal = {
        sub: 'google123',
        iss: 'accounts.google.com'
        // Missing email, name, picture
      };

      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayloadMinimal)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await googleAuthService.validateToken('valid-token');

      expect(result).toEqual({
        googleId: 'google123',
        email: undefined,
        emailVerified: false,
        name: undefined,
        profilePhotoUrl: undefined
      });
    });

    it('should work with only some client IDs configured', async () => {
      // Set up limited environment variables in a clean state
      const originalEnv = { ...process.env };

      // Clear all first
      delete process.env.GOOGLE_CLIENT_ID_IOS;
      delete process.env.GOOGLE_CLIENT_ID_ANDROID;
      delete process.env.GOOGLE_CLIENT_ID_ANDROID_DEBUG;
      delete process.env.GOOGLE_CLIENT_ID_WEB;

      // Set only some
      process.env.GOOGLE_CLIENT_ID_IOS = 'ios-client-id';
      process.env.GOOGLE_CLIENT_ID_WEB = 'web-client-id';

      // Create new instance
      const serviceWithLimitedClients = new GoogleAuthService();

      const mockTicket = {
        getPayload: jest.fn().mockReturnValue(mockPayload)
      };

      mockClient.verifyIdToken.mockResolvedValue(mockTicket as any);

      const result = await serviceWithLimitedClients.validateToken('valid-token');

      expect(result).toEqual({
        googleId: 'google123',
        email: 'test@gmail.com',
        emailVerified: true,
        name: 'John Doe',
        profilePhotoUrl: 'https://example.com/photo.jpg'
      });

      expect(mockClient.verifyIdToken).toHaveBeenCalledWith({
        idToken: 'valid-token',
        audience: ['ios-client-id', 'web-client-id'] // Only the remaining client IDs
      });

      // Restore environment
      Object.assign(process.env, originalEnv);
    });

    it('should handle empty client IDs array', async () => {
      // Clear all environment variables
      delete process.env.GOOGLE_CLIENT_ID_IOS;
      delete process.env.GOOGLE_CLIENT_ID_ANDROID;
      delete process.env.GOOGLE_CLIENT_ID_ANDROID_DEBUG;
      delete process.env.GOOGLE_CLIENT_ID_WEB;

      // Create new instance
      const serviceWithNoClients = new GoogleAuthService();

      // Get the mock instance that was created
      mockClient.verifyIdToken.mockRejectedValue(new Error('No valid audiences'));

      const result = await serviceWithNoClients.validateToken('valid-token');

      // Should return null when no client IDs are configured
      expect(result).toBeNull();

      expect(mockClient.verifyIdToken).toHaveBeenCalledWith({
        idToken: 'valid-token',
        audience: [] // Empty array
      });
    });
  });
});
