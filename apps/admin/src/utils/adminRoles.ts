import type { AdminRole } from '../api/types';

// These mirror the backend so the UI can explain what a role may do.
// The backend makes the actual decision on every request.

export function canManageBilling(adminRole: AdminRole | null | undefined): boolean {
  return adminRole === 'BILLING' || adminRole === 'SUPER_ADMIN';
}

export function formatAdminRole(adminRole: AdminRole | null | undefined): string {
  return adminRole ? adminRole.replace('_', ' ') : 'None';
}
