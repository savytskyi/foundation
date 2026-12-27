import { readEnv } from "./env";

interface MailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

const TIMEOUT_MS = 10_000;

export const isMailgunConfigured = (): boolean => Boolean(readEnv("MAILGUN_API_KEY") && readEnv("MAILGUN_DOMAIN"));

export const sendMail = async ({ to, subject, html, text, replyTo }: MailOptions): Promise<void> => {
  const apiKey = readEnv("MAILGUN_API_KEY");
  const domain = readEnv("MAILGUN_DOMAIN");

  if (!apiKey || !domain) {
    throw new Error("Mailgun credentials are not configured.");
  }

  const baseUrl = (readEnv("MAILGUN_URL") ?? "https://api.mailgun.net").replace(/\/+$/, "");
  const username = readEnv("MAILGUN_USERNAME") ?? "api";
  const response = await fetch(`${baseUrl}/v3/${encodeURIComponent(domain)}/messages`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${username}:${apiKey}`).toString("base64")}` },
    body: new URLSearchParams({
      from: readEnv("MAILGUN_FROM") ?? `noreply@${domain}`,
      to,
      subject,
      html,
      text,
      ...(replyTo ? { "h:Reply-To": replyTo } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Mailgun refused the message with status ${response.status}.`);
  }
};
