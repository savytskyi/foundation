/**
 * What counts as a test database. An address is accepted only if it proves to be one; it is never compared
 * with real addresses, because then tests would have to read real credentials first.
 *
 * Used by everything that can open or migrate a database while NODE_ENV is "test".
 */
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]', 'postgres-test'];
const TEST_DATABASE_NAME = /^(unit_tests|integration_test_[a-z0-9_]+)$/;

export const isTestDatabaseName = (name: string): boolean => TEST_DATABASE_NAME.test(name);

/** Null when the server may be used for tests. Reasons never contain the address: it holds a password. */
export function testServerProblem(value: string | undefined): string | null {
  let url: URL;
  try {
    url = new URL(value?.trim() ?? '');
  } catch {
    return 'the address is missing or not a URL';
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) return 'it is not a PostgreSQL address';
  // "?host=" and similar parameters replace the host that is checked here.
  if (url.search) return 'the address has parameters';
  if (!LOCAL_HOSTS.includes(url.hostname)) return 'the server is not on this computer';
  return null;
}

export function testDatabaseProblem(value: string | undefined): string | null {
  const problem = testServerProblem(value);
  if (problem) return problem;

  return isTestDatabaseName(new URL(value!.trim()).pathname.slice(1))
    ? null
    : 'the database is not called unit_tests or integration_test_…';
}

export function assertTestDatabase(value: string | undefined): void {
  const problem = testDatabaseProblem(value);
  if (problem) {
    throw new Error(`Refusing to use this database in tests: ${problem}. See "Tests" in apps/api/README.md.`);
  }
}
