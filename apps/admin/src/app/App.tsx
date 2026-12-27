import { billingEnabled } from './billing';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { LoginPage } from '../features/auth/LoginPage';
import { ProductsPage } from '../features/catalog/ProductsPage';
import { SubscriptionPlansPage } from '../features/catalog/SubscriptionPlansPage';
import { UserDetailPage } from '../features/users/UserDetailPage';
import { UsersPage } from '../features/users/UsersPage';
import { RequireAuth } from './RequireAuth';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/users" replace />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/users/:userId" element={<UserDetailPage />} />
          {billingEnabled ? (
            <>
              <Route path="/subscription-plans" element={<SubscriptionPlansPage />} />
              <Route path="/products" element={<ProductsPage />} />
            </>
          ) : null}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/users" replace />} />
    </Routes>
  );
}
