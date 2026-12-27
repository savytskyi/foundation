import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { JsonRequest } from '../api/http';
import { useApiData } from './useApiData';

const { mockAuth } = vi.hoisted(() => ({ mockAuth: { apiFetch: vi.fn() } }));
vi.mock('./AuthProvider', () => ({ useAuth: () => mockAuth }));

const load = (request: JsonRequest) => request<string>('/api/thing');
const signalOf = (call: number) => (mockAuth.apiFetch.mock.calls[call][1] as RequestInit).signal!;

describe('useApiData', () => {
  beforeEach(() => {
    mockAuth.apiFetch.mockReset();
  });

  test('cancels its requests when the page is closed', () => {
    mockAuth.apiFetch.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderHook(() => useApiData(load, 'Failed'));
    expect(signalOf(0).aborted).toBe(false);

    unmount();
    expect(signalOf(0).aborted).toBe(true);
  });

  test('shows the latest load even if an earlier one answers last', async () => {
    let answerFirst!: (value: string) => void;
    mockAuth.apiFetch
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce('new');
    const { result } = renderHook(() => useApiData(load, 'Failed'));

    await act(() => result.current.reload());
    await act(async () => answerFirst('old'));

    expect(signalOf(0).aborted).toBe(true);
    expect(result.current.data).toBe('new');
  });

  test('keeps the data on screen when a reload fails, and clears the error afterwards', async () => {
    mockAuth.apiFetch.mockResolvedValueOnce('data').mockRejectedValueOnce('nope').mockResolvedValueOnce('fresh');
    const { result } = renderHook(() => useApiData(load, 'Failed'));
    await waitFor(() => expect(result.current.data).toBe('data'));

    await act(() => result.current.reload());
    expect(result.current).toMatchObject({ data: 'data', error: 'Failed' });

    await act(() => result.current.reload());
    expect(result.current).toMatchObject({ data: 'fresh', error: null });
  });

  test('waits until it is enabled', async () => {
    mockAuth.apiFetch.mockResolvedValue('data');
    const { result, rerender } = renderHook(({ enabled }) => useApiData(load, 'Failed', { enabled }), {
      initialProps: { enabled: false },
    });
    expect(mockAuth.apiFetch).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data).toBe('data'));
  });
});
