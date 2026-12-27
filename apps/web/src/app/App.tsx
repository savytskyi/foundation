import { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { LoadingState } from '../components/ui';
import { appEnv } from '../config/env';
import { getAfterSignInPath } from '../session/afterSignIn';
import { AppShell } from './AppShell';
import {
  AuthPage,
  BillingPage,
  DashboardPage,
  ForgotPasswordPage,
  PhoneVerificationPage,
  ProfilePage,
  ResetPasswordPage,
  SettingsPage,
  StorePage,
  StripeLayout,
} from './pages';
import { useAuth } from '../session/AuthProvider';
import { PrivacyLink, PrivacyPanel } from '../session/PrivacyPanel';

function AppBootScreen({ label }: { label: string }) {
  return (
    <div className="boot-screen">
      <LoadingState label={label} />
    </div>
  );
}

function ProtectedApp() {
  const { isAuthenticated, signOut, user } = useAuth();
  const location = useLocation();

  // This only decides what to show. The API checks every request by itself.
  // The key drops everything a page still holds when another account signs in.
  return isAuthenticated ? (
    <AppShell key={user?.id} />
  ) : (
    <Navigate to="/login" replace state={signOut ?? { from: `${location.pathname}${location.search}` }} />
  );
}

function Titled({ title, children }: { title: string; children: JSX.Element }) {
  useEffect(() => {
    document.title = `${title} · ${appEnv.appName}`;
  }, [title]);

  return children;
}

function GuestOnly({ title, children }: { title: string; children: JSX.Element }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  return isAuthenticated ? (
    <Navigate to={getAfterSignInPath(location)} replace />
  ) : (
    <Titled title={title}>
      <>
        {children}
        <PrivacyLink />
      </>
    </Titled>
  );
}

export function App() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const { store, billing } = appEnv.features;

  if (isBootstrapping) {
    return <AppBootScreen label="Restoring your session..." />;
  }

  return (
    <>
      <Suspense fallback={<AppBootScreen label="Loading..." />}>
        <Routes>
          <Route
            path="/"
            element={<Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />}
          />
          <Route path="/auth" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<GuestOnly title="Sign in"><AuthPage initialMode="signin" /></GuestOnly>} />
          <Route path="/signup" element={<GuestOnly title="Create account"><AuthPage initialMode="register" /></GuestOnly>} />
          <Route path="/auth/forgot-password" element={<GuestOnly title="Reset password"><ForgotPasswordPage /></GuestOnly>} />
          <Route
            path="/auth/reset-password/:uid/:token"
            element={<Titled title="Choose a new password"><ResetPasswordPage /></Titled>}
          />
          <Route
            path="/auth/verify-phone"
            element={<GuestOnly title="Verify phone"><PhoneVerificationPage /></GuestOnly>}
          />
          <Route element={<ProtectedApp />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route element={<StripeLayout />}>
              {store ? <Route path="/store" element={<StorePage />} /> : null}
              {billing ? <Route path="/billing" element={<BillingPage />} /> : null}
            </Route>
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route
            path="*"
            element={<Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />}
          />
        </Routes>
      </Suspense>
      <PrivacyPanel />
    </>
  );
}
