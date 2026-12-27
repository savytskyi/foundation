import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { appEnv } from '../config/env';

type GoogleSignInButtonProps = {
  onCredential: (credential: string) => Promise<void>;
  onError: (message: string) => void;
};

/** Google's own button. Its script is downloaded only where this is shown. */
export function GoogleSignInButton({ onCredential, onError }: GoogleSignInButtonProps) {
  return (
    <GoogleOAuthProvider clientId={appEnv.googleClientId}>
      <GoogleLogin
        onSuccess={({ credential }) => {
          if (!credential) {
            onError('Google Sign In did not return a credential.');
            return;
          }

          void onCredential(credential);
        }}
        onError={() => onError('Google Sign In failed.')}
        shape="pill"
        text="continue_with"
        theme="outline"
      />
    </GoogleOAuthProvider>
  );
}
