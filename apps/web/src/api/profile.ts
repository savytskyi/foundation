import type { JsonRequest } from './http';

export function updateProfileDetails(
  request: JsonRequest,
  input: { name: string; bio: string; birthdate?: string | null },
) {
  return request('/api/settings/profile', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function uploadProfilePhoto(request: JsonRequest, imageBase64: string) {
  return request<{ profilePhotoUrl: string }>('/api/users/profile/photo', {
    method: 'POST',
    body: JSON.stringify({ imageBase64 }),
  });
}

export function deleteAccount(request: JsonRequest, password?: string) {
  return request<{ message: string; activeStoreSubscriptions?: Array<'APPLE' | 'GOOGLE'> }>('/api/settings/account', {
    method: 'DELETE',
    body: JSON.stringify(password ? { password } : {}),
  });
}
