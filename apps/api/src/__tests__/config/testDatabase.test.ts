import { assertTestDatabase, testDatabaseProblem } from '../../config/testDatabase';

describe('test database rules', () => {
  it.each([
    'postgresql://postgres:postgres@127.0.0.1:5433/unit_tests',
    'postgres://localhost/integration_test_1',
    'postgresql://u:p@[::1]:5433/integration_test_template',
    'postgresql://postgres-test/integration_test_ecosystem_3210',
  ])('accepts %s', (url) => {
    expect(testDatabaseProblem(url)).toBeNull();
  });

  it.each([
    ['nothing', undefined],
    ['an empty value', ' '],
    ['something else than a URL', 'integration_test_1'],
    ['another protocol', 'mysql://localhost/integration_test_1'],
    ['a development database', 'postgresql://localhost:5433/template_app'],
    ['the maintenance database', 'postgresql://localhost:5433/postgres'],
    ['no database', 'postgresql://localhost:5433'],
    ['a name that only starts like a test', 'postgresql://localhost/unit_tests_and_customers'],
    ['a name that hides another one', 'postgresql://localhost/integration_test_1%3Fhost=db'],
    ['another server', 'postgresql://db.example.com/integration_test_1'],
    ['a server that looks local', 'postgresql://localhost.example.com/integration_test_1'],
    ['another server in a parameter', 'postgresql://localhost/integration_test_1?host=db.example.com'],
  ])('refuses %s', (_name, url) => {
    expect(() => assertTestDatabase(url)).toThrow('Refusing to use this database in tests');
  });

  it('does not repeat the address, which holds a password', () => {
    expect(() => assertTestDatabase('postgresql://admin:s3cret@db.example.com/app'))
      .toThrow(expect.objectContaining({ message: expect.not.stringMatching(/s3cret|example\.com/) }));
  });
});
