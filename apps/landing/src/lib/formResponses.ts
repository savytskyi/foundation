import { site, ui } from "./content";
import { escapeHtml } from "./html";

const DEFAULT_SUCCESS_REDIRECT = "/thank-you";

interface SuccessResponseOptions {
  message: string;
  redirectTo?: string;
  headers?: HeadersInit;
}

interface FailureResponseOptions {
  title?: string;
  message: string;
  status: number;
  headers?: HeadersInit;
}

const jsonMessage = (message: string, status = 200, headers: HeadersInit = {}): Response =>
  new Response(JSON.stringify({ message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

const wantsJsonResponse = (request: Request): boolean => {
  const accept = request.headers.get("accept") ?? "";
  const contentType = request.headers.get("content-type") ?? "";
  return accept.includes("application/json") || contentType.includes("application/json");
};

export const sanitizeRedirectPath = (value: string, fallback = DEFAULT_SUCCESS_REDIRECT): string => {
  if (!value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }

  const url = new URL(value, "https://landing.local");
  return `${url.pathname}${url.search}${url.hash}`;
};

const getBackPath = (request: Request): string => {
  const referer = request.headers.get("referer");

  if (!referer) {
    return "/";
  }

  try {
    const refererUrl = new URL(referer);
    const requestUrl = new URL(request.url);

    if (refererUrl.host !== requestUrl.host) {
      return "/";
    }

    return `${refererUrl.pathname}${refererUrl.search}${refererUrl.hash}`;
  } catch {
    return "/";
  }
};

const htmlMessage = (title: string, message: string, backPath: string, status: number, headers: HeadersInit = {}): Response =>
  new Response(
    `<!doctype html>
<html lang="${escapeHtml(site.locale)}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;color:#111827;">
    <main style="max-width:40rem;margin:0 auto;padding:4rem 1.5rem;">
      <div style="background:#ffffff;border:1px solid rgba(15,23,42,0.08);border-radius:1.5rem;padding:2rem;box-shadow:0 18px 48px -28px rgba(15,23,42,0.35);">
        <h1 style="margin:0 0 1rem;font-size:2rem;line-height:1.1;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 1.5rem;font-size:1rem;line-height:1.65;color:#475569;">${escapeHtml(message)}</p>
        <a href="${escapeHtml(backPath)}" style="display:inline-block;padding:0.85rem 1.2rem;border-radius:999px;background:#0f172a;color:#ffffff;font-weight:600;text-decoration:none;">${escapeHtml(ui.forms.backLabel)}</a>
      </div>
    </main>
  </body>
</html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        ...headers,
      },
    },
  );

export const respondWithSuccess = (
  request: Request,
  { message, redirectTo = DEFAULT_SUCCESS_REDIRECT, headers = {} }: SuccessResponseOptions,
): Response => {
  if (wantsJsonResponse(request)) {
    return jsonMessage(message, 200, headers);
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(sanitizeRedirectPath(redirectTo, DEFAULT_SUCCESS_REDIRECT), request.url).toString(),
      "Cache-Control": "no-store",
      ...headers,
    },
  });
};

export const respondWithFailure = (
  request: Request,
  { title = ui.forms.errorTitle, message, status, headers = {} }: FailureResponseOptions,
): Response => {
  if (wantsJsonResponse(request)) {
    return jsonMessage(message, status, headers);
  }

  return htmlMessage(title, message, getBackPath(request), status, headers);
};
