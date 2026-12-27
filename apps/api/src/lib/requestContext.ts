import { AsyncLocalStorage } from 'node:async_hooks';

export const REQUEST_ID_HEADER = 'X-Request-Id';

type RequestContext = { requestId: string };

const storage = new AsyncLocalStorage<RequestContext>();

/** Everything started inside `work` can read the ID, without passing it through every function. */
export function runWithRequestId<T>(requestId: string, work: () => T): T {
  return storage.run({ requestId }, work);
}

export function getRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
