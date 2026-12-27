import type { JsonRequest } from './http';
import type { FAQ } from './types';
import { expectList } from './validate';

export type SocialProvider = 'google' | 'apple' | 'facebook';

export async function getFAQs(request: JsonRequest) {
  return expectList(await request<FAQ[]>('/api/settings/faqs'));
}

export function submitSupportRequest(
  request: JsonRequest,
  input: {
    title: string;
    email?: string;
    description: string;
    isBugReport?: boolean;
  },
) {
  return request<{ message: string; requestId: string }>('/api/settings/support', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function connectSocialAccount(
  request: JsonRequest,
  provider: Exclude<SocialProvider, 'facebook'>,
  authToken: string,
  { nonce, password }: { nonce?: string; password?: string } = {},
) {
  return request<{ message: string; user: unknown }>('/api/settings/social/connect', {
    method: 'POST',
    body: JSON.stringify({ provider, authToken, ...(nonce ? { nonce } : {}), ...(password ? { password } : {}) }),
  });
}

export function disconnectSocialAccount(
  request: JsonRequest,
  provider: Exclude<SocialProvider, 'facebook'>,
) {
  return request<{ message: string; user: unknown }>(`/api/settings/social/${provider}`, {
    method: 'DELETE',
  });
}
