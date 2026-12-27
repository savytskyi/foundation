import { billingEnabled } from '../app/billing';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';
import { APP_NAME } from '../branding';
import { formatAdminRole } from '../utils/adminRoles';

const navigation = [
  { to: '/users', label: 'Users' },
  ...(billingEnabled ? [
    { to: '/subscription-plans', label: 'Subscription Plans' },
    { to: '/products', label: 'Products' },
  ] : []),
];

export function AppShell() {
  const { user, logout } = useAuth();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <div className="sidebar__eyebrow">{APP_NAME}</div>
          <h1>Admin Panel</h1>
          <p>Staff-only access to users and the catalog.</p>
        </div>

        <nav className="sidebar__nav" aria-label="Main">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                isActive ? 'sidebar__link sidebar__link--active' : 'sidebar__link'
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar__footer">
          <div>
            <div className="sidebar__eyebrow">Signed in as</div>
            <strong>{user?.name}</strong>
            <div>{user?.email ?? 'No email'}</div>
            <div>Role: {formatAdminRole(user?.adminRole)}</div>
          </div>
          <button type="button" className="button button--ghost" onClick={() => void logout()}>
            Logout
          </button>
        </div>
      </aside>

      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
