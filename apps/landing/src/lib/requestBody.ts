export class RequestBodySizeLimitError extends Error {
  constructor(readonly limitBytes: number) {
    super(`Request body must be ${formatBodySize(limitBytes)} or smaller.`);
    this.name = "RequestBodySizeLimitError";
  }
}

const formatBodySize = (bytes: number): string => {
  if (bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)} MB`;
  }

  if (bytes % 1024 === 0) {
    return `${bytes / 1024} KB`;
  }

  return `${bytes} bytes`;
};

const getContentLength = (request: Request): number | undefined => {
  const value = request.headers.get("content-length");

  if (!value) {
    return undefined;
  }

  const contentLength = Number(value);
  return Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : undefined;
};

const readLimitedRequestBody = async (request: Request, limitBytes: number): Promise<Uint8Array<ArrayBuffer>> => {
  const contentLength = getContentLength(request);

  if (contentLength !== undefined && contentLength > limitBytes) {
    throw new RequestBodySizeLimitError(limitBytes);
  }

  if (!request.body) {
    return new Uint8Array();
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      if (!value) {
        continue;
      }

      receivedBytes += value.byteLength;

      if (receivedBytes > limitBytes) {
        throw new RequestBodySizeLimitError(limitBytes);
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(receivedBytes);
  let offset = 0;

  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return body;
};

export const readLimitedRequestText = async (request: Request, limitBytes: number): Promise<string> =>
  new TextDecoder().decode(await readLimitedRequestBody(request, limitBytes));

export const parseLimitedJsonRequest = async (request: Request, limitBytes: number): Promise<unknown> =>
  JSON.parse(await readLimitedRequestText(request, limitBytes));

export const parseLimitedJsonObjectRequest = async (request: Request, limitBytes: number): Promise<Record<string, unknown>> => {
  const body = await parseLimitedJsonRequest(request, limitBytes);

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new SyntaxError("Request body must be a JSON object.");
  }

  return body as Record<string, unknown>;
};

export const parseLimitedFormDataRequest = async (request: Request, limitBytes: number): Promise<FormData> => {
  const contentType = request.headers.get("content-type");
  const headers = contentType ? { "Content-Type": contentType } : undefined;

  return new Response(await readLimitedRequestBody(request, limitBytes), { headers }).formData();
};
