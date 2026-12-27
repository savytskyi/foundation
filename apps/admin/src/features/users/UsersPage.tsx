import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { UserListResponse } from '../../api/types';
import { useAuth } from '../../app/AuthProvider';
import { useResource } from '../../app/useResource';
import { DataTable } from '../../components/DataTable';
import { LoadError } from '../../components/LoadError';
import { PageHeader } from '../../components/PageHeader';
import { SectionCard } from '../../components/SectionCard';
import { StatusBadge } from '../../components/StatusBadge';
import { formatAdminRole } from '../../utils/adminRoles';
import { formatDateTime, formatMaybe } from '../../utils/format';

type ListState = { search: string; page: number };

export function UsersPage() {
  const { apiFetch } = useAuth();
  const navigate = useNavigate();
  // Kept in the history entry, so going back from a user restores the list. Not in the
  // URL: searches contain names, emails and phone numbers.
  const { search, page } = (useLocation().state as ListState | null) ?? { search: '', page: 1 };
  const [searchDraft, setSearchDraft] = useState(search);
  const load = useCallback(
    () => apiFetch<UserListResponse>(`/api/admin/users?search=${encodeURIComponent(search)}&page=${page}&pageSize=20`),
    [apiFetch, page, search],
  );
  const { data, error, isLoading, reload } = useResource(load, 'Unable to load users');
  const totalPages = data && !error ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const isPastLastPage = !isLoading && !error && page > totalPages;

  const showList = useCallback(
    (state: ListState, options: { replace?: boolean } = {}) => void navigate('.', { state, ...options }),
    [navigate],
  );

  useEffect(() => {
    setSearchDraft(search);
  }, [search]);

  useEffect(() => {
    if (isPastLastPage) {
      showList({ search, page: totalPages }, { replace: true });
    }
  }, [isPastLastPage, search, showList, totalPages]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    showList({ search: searchDraft.trim(), page: 1 });
  };

  const users = data?.items ?? [];

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Users"
        title="User Directory"
        description="Search the user base, inspect account state, and jump into account-level operations."
      />

      <SectionCard
        title="All Users"
        description="Every account that has not been deleted, newest first."
      >
        <form className="toolbar" onSubmit={handleSearch}>
          <input
            type="search"
            aria-label="Search users"
            placeholder="Search by id, name, email, or phone"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
          />
          <button type="submit" className="button button--primary">
            Search
          </button>
        </form>

        {error ? <LoadError message={error} onRetry={reload} /> : null}

        <DataTable
          label="Users"
          columns={['User', 'Status', 'Credits', 'Subscriptions', 'Purchases', 'Last Seen']}
          message={
            isLoading || isPastLastPage
              ? 'Loading users...'
              : error
                ? 'The user list could not be loaded.'
                : users.length === 0
                  ? 'No users matched this search.'
                  : null
          }
        >
          {users.map((user) => (
            <tr key={user.id}>
              <td>
                <Link className="table__link" to={`/users/${user.id}`}>
                  {user.name}
                </Link>
                <div className="table__meta">{formatMaybe(user.email)}</div>
                <div className="table__meta">{formatMaybe(user.phoneNumber)}</div>
              </td>
              <td>
                <div className="badge-row">
                  <StatusBadge label={user.status} tone={user.status === 'ACTIVE' ? 'success' : 'warning'} />
                  <StatusBadge label={user.isActive ? 'Enabled' : 'Disabled'} tone={user.isActive ? 'info' : 'danger'} />
                  {user.isStaff ? <StatusBadge label="Staff" tone="default" /> : null}
                  {user.adminRole ? <StatusBadge label={formatAdminRole(user.adminRole)} tone="default" /> : null}
                </div>
              </td>
              <td>{user.credits}</td>
              <td>{user._count.subscriptions}</td>
              <td>{user._count.oneTimePurchases}</td>
              <td>{formatDateTime(user.lastSeenAt)}</td>
            </tr>
          ))}
        </DataTable>

        <nav className="pagination" aria-label="Pages">
          <button type="button" className="button button--ghost" onClick={() => showList({ search, page: page - 1 })} disabled={isLoading || page === 1}>
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="button button--ghost"
            onClick={() => showList({ search, page: page + 1 })}
            disabled={isLoading || page >= totalPages}
          >
            Next
          </button>
        </nav>
      </SectionCard>
    </div>
  );
}
