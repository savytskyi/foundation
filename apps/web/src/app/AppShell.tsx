import * as Sentry from '@sentry/react';
import { Suspense, useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LoadErrorState, LoadingState } from '../components/ui';
import { appEnv } from '../config/env';
import { useAuth } from '../session/AuthProvider';
import { EmailVerificationBanner } from './EmailVerificationBanner';

const navItems = [
  { path: '/dashboard', label: 'Overview' },
  ...(appEnv.features.store ? [{ path: '/store', label: 'Store' }] : []),
  ...(appEnv.features.billing ? [{ path: '/billing', label: 'Billing' }] : []),
  { path: '/profile', label: 'Profile' },
  { path: '/settings', label: 'Settings' },
];

/** Also covers a page whose code is gone because a new version was deployed; reloading fetches that. */
function PageFailure() {
  return (
    <LoadErrorState message="This page could not be shown. Reload to try again." onRetry={() => window.location.reload()} />
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const shownPath = useRef(location.pathname);
  const currentItem = navItems.find((item) => location.pathname.startsWith(item.path)) ?? navItems[0];

  useEffect(() => {
    document.title = `${currentItem.label} · ${appEnv.appName}`;
  }, [currentItem.label]);

  // A new page replaces the old one without a page load, so nothing would tell a screen reader.
  useEffect(() => {
    if (shownPath.current !== location.pathname) {
      shownPath.current = location.pathname;
      mainRef.current?.focus();
    }
  }, [location.pathname]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <aside className="sidebar">
        <div className="brand-block">
          <Link to="/dashboard" className="brand-link">
            {appEnv.appName}
          </Link>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div>
            <p className="sidebar-user-name">{user?.name ?? 'Guest'}</p>
            <p className="sidebar-user-copy">{user?.email ?? user?.phoneNumber ?? 'No contact method'}</p>
          </div>
          <button type="button" className="ghost-button" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <header className="mobile-topbar">
          <div>
            <p className="eyebrow">{appEnv.appName}</p>
            <h1>{currentItem.label}</h1>
          </div>
          <button type="button" className="ghost-button" onClick={handleLogout}>
            Logout
          </button>
        </header>

        <main id="main-content" className="page-shell" ref={mainRef} tabIndex={-1}>
          {user?.email && !user.emailVerified ? <EmailVerificationBanner email={user.email} /> : null}
          {/* The key lets another page open after one has failed. */}
          <Sentry.ErrorBoundary key={location.pathname} fallback={<PageFailure />}>
            <Suspense fallback={<LoadingState />}>
              <Outlet />
            </Suspense>
          </Sentry.ErrorBoundary>
        </main>

        <nav className="mobile-nav" aria-label="Mobile navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) => `mobile-nav-link${isActive ? ' mobile-nav-link-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
