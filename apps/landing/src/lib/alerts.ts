import { site } from "./content";
import { readEnv } from "./env";
import { escapeHtml } from "./html";
import { isMailgunConfigured, sendMail } from "./mailgun";

interface OperationalAlertInput {
  title: string;
  message: string;
  request?: Request;
  error?: unknown;
}

const DEFAULT_ALERT_DEDUP_WINDOW_MS = 15 * 60 * 1000;

const alertStore = new Map<string, number>();

const parsePositiveNumber = (value: string | undefined, fallback: number): number => {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const getAlertDedupWindowMs = (): number =>
  parsePositiveNumber(readEnv("ALERT_DEDUP_WINDOW_MS"), DEFAULT_ALERT_DEDUP_WINDOW_MS);

const getAlertsRecipient = (): string =>
  readEnv("ALERTS_TO") ?? site.company.email;

const pruneExpiredAlerts = (now: number): void => {
  const dedupWindowMs = getAlertDedupWindowMs();

  for (const [key, lastSentAt] of alertStore.entries()) {
    if (now - lastSentAt >= dedupWindowMs) {
      alertStore.delete(key);
    }
  }
};

const stringifyValue = (value: unknown): string => {
  if (value instanceof Error) {
    return [value.name, value.message, value.stack].filter(Boolean).join("\n");
  }

  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const shouldSendAlert = (key: string): boolean => {
  const now = Date.now();
  pruneExpiredAlerts(now);

  const lastSentAt = alertStore.get(key);

  if (lastSentAt && now - lastSentAt < getAlertDedupWindowMs()) {
    return false;
  }

  alertStore.set(key, now);
  return true;
};

export const sendOperationalAlert = async ({
  title,
  message,
  request,
  error,
}: OperationalAlertInput): Promise<void> => {
  if (!isMailgunConfigured()) {
    return;
  }

  if (!shouldSendAlert(`${title}:${message}`)) {
    return;
  }

  // Not the address or query, which can hold personal data.
  const details = request ? { method: request.method, path: new URL(request.url).pathname } : {};
  const safeMessage = escapeHtml(message);
  const safeDetails = escapeHtml(stringifyValue(details));

  try {
    await sendMail({
      to: getAlertsRecipient(),
      subject: `[${site.name}] ${title}`,
      html: `
        <h2>${escapeHtml(title)}</h2>
        <p>${safeMessage}</p>
        ${error ? `<h3>Error</h3><pre>${escapeHtml(stringifyValue(error))}</pre>` : ""}
        <h3>Details</h3>
        <pre>${safeDetails}</pre>
      `,
      text: [
        title,
        "",
        message,
        ...(error ? ["", "Error:", stringifyValue(error)] : []),
        "",
        "Details:",
        stringifyValue(details),
      ].join("\n"),
    });
  } catch (alertError) {
    console.error("Error sending operational alert:", alertError);
  }
};
