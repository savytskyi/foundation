import type { APIRoute } from "astro";

export const callRoute = (
  handler: APIRoute,
  request: Request,
  clientAddress = "203.0.113.1",
): ReturnType<APIRoute> => handler({ request, clientAddress } as Parameters<APIRoute>[0]);

export const readJson = async <T>(response: Response): Promise<T> => JSON.parse(await response.text()) as T;
