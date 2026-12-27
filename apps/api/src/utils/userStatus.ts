type AuthStateUser = {
  isActive?: boolean | null;
  isDeleted?: boolean | null;
  status?: 'ACTIVE' | 'INACTIVE' | null;
};

export function isUserEnabled<T extends AuthStateUser>(user: T | null | undefined): user is T {
  return !!user && user.isActive !== false && user.isDeleted !== true && user.status !== 'INACTIVE';
}
