import { lazy, type ComponentType } from 'react';

const load = {
  auth: () => import('../features/auth/AuthPage'),
  passwordReset: () => import('../features/auth/PasswordResetPages'),
  phoneVerification: () => import('../features/auth/PhoneVerificationPage'),
  dashboard: () => import('../features/dashboard/DashboardPage'),
  stripe: () => import('../payments/StripeLayout'),
  store: () => import('../features/store/StorePage'),
  billing: () => import('../features/billing/BillingPage'),
  profile: () => import('../features/profile/ProfilePage'),
  settings: () => import('../features/settings/SettingsPage'),
};

function page<K extends string, P>(loader: () => Promise<Record<K, ComponentType<P>>>, name: K) {
  return lazy(async () => ({ default: (await loader())[name] }));
}

export const AuthPage = page(load.auth, 'AuthPage');
export const ForgotPasswordPage = page(load.passwordReset, 'ForgotPasswordPage');
export const ResetPasswordPage = page(load.passwordReset, 'ResetPasswordPage');
export const PhoneVerificationPage = page(load.phoneVerification, 'PhoneVerificationPage');
export const DashboardPage = page(load.dashboard, 'DashboardPage');
export const StripeLayout = page(load.stripe, 'StripeLayout');
export const StorePage = page(load.store, 'StorePage');
export const BillingPage = page(load.billing, 'BillingPage');
export const ProfilePage = page(load.profile, 'ProfilePage');
export const SettingsPage = page(load.settings, 'SettingsPage');

const PRELOADS: Record<string, Array<() => Promise<unknown>>> = {
  '/login': [load.auth],
  '/signup': [load.auth],
  '/dashboard': [load.dashboard],
  '/store': [load.stripe, load.store],
  '/billing': [load.stripe, load.billing],
  '/profile': [load.profile],
  '/settings': [load.settings],
};

/**
 * The first page waits until the session is restored. Downloading its code meanwhile avoids
 * a second wait. A failure here is ignored: showing the page tries again and reports it.
 */
export function preloadPage(pathname: string) {
  return Promise.allSettled((PRELOADS[pathname] ?? []).map((loader) => loader()));
}
