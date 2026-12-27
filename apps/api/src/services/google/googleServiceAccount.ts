type JsonLike = Record<string, unknown>;

export type GoogleServiceAccount = {
  client_email: string;
  private_key: string;
  project_id?: string;
};

function getTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getPrivateKey(value: unknown): string | null {
  const key = getTrimmedString(value);
  if (!key) {
    return null;
  }

  return key.replace(/\\n/g, '\n');
}

export function normalizeGoogleServiceAccount(value: unknown): GoogleServiceAccount | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const data = value as JsonLike;
  const clientEmail = getTrimmedString(data.client_email) || getTrimmedString(data.clientEmail);
  const privateKey = getPrivateKey(data.private_key) || getPrivateKey(data.privateKey);
  const projectId = getTrimmedString(data.project_id) || getTrimmedString(data.projectId) || undefined;

  if (!clientEmail || !privateKey) {
    return null;
  }

  return {
    client_email: clientEmail,
    private_key: privateKey,
    project_id: projectId,
  };
}

export function parseGoogleServiceAccountJson(rawJson: string): GoogleServiceAccount | null {
  try {
    const parsed = JSON.parse(rawJson);
    return normalizeGoogleServiceAccount(parsed);
  } catch {
    return null;
  }
}
