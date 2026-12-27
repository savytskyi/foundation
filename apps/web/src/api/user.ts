import type { JsonRequest } from './http';
import { withJsonHeaders } from './http';
import type { Consent } from './types';

export function syncUserAttribution(
  request: JsonRequest,
  attribution: Record<string, string>,
  accessToken?: string,
) {
  return request<{ attribution: Record<string, unknown> | null }>(
    '/api/users/attribution',
    withJsonHeaders(
      {
        method: 'POST',
        body: JSON.stringify({ attribution }),
      },
      accessToken,
    ),
  );
}

export function updateConsent(request: JsonRequest, consent: Consent, accessToken?: string) {
  return request<{ consent: Consent }>(
    '/api/users/consent',
    withJsonHeaders({ method: 'PUT', body: JSON.stringify(consent) }, accessToken),
  );
}
