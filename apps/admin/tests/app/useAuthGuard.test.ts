import { afterEach, describe, expect, it, vi } from 'vitest';

describe('useAuth provider guard', () => {
  afterEach(() => {
    vi.doUnmock('react');
    vi.resetModules();
  });

  it('throws a clear error when useAuth is evaluated without provider context', async () => {
    vi.doMock('react', async () => {
      const actual = await vi.importActual<typeof import('react')>('react');

      return {
        ...actual,
        useContext: vi.fn(() => null),
      };
    });

    const { useAuth } = await import('../../src/app/AuthProvider');

    expect(() => useAuth()).toThrow('useAuth must be used within AuthProvider');
  });
});
