import { site } from "../content";
import { readEnv } from "../env";
import { escapeHtml } from "../html";
import { sendMail } from "../mailgun";
import type { Lead } from "./store";

const SUBJECTS: Record<Lead["source"], string> = {
  contact_form: `New ${site.name} contact message`,
  email_capture: `New ${site.name} email signup`,
};

/** Tells the site owner about a form submission. */
export const sendLeadNotification = async (lead: Lead): Promise<void> => {
  const rows: Array<[string, string | undefined]> = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Page", lead.page],
    ["Submitted at", lead.submittedAt],
    ...Object.entries(lead.attribution),
  ];
  const filledRows = rows.filter((row): row is [string, string] => Boolean(row[1]));
  const subject = SUBJECTS[lead.source];

  await sendMail({
    to: readEnv("EMAIL_CAPTURE_TO") ?? site.company.email,
    subject,
    replyTo: lead.email,
    html: [
      `<h2>${escapeHtml(subject)}</h2>`,
      `<ul>${filledRows.map(([label, value]) => `<li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</li>`).join("")}</ul>`,
      lead.message ? `<p>${escapeHtml(lead.message).replace(/\n/g, "<br />")}</p>` : "",
    ].join(""),
    text: [...filledRows.map(([label, value]) => `${label}: ${value}`), ...(lead.message ? ["", lead.message] : [])].join("\n"),
  });
};

export const isAutoReplyEnabled = (): boolean => readEnv("EMAIL_CAPTURE_AUTO_REPLY_ENABLED")?.toLowerCase() === "true";

export const sendSignupAutoReply = async (email: string): Promise<void> => {
  const lines = [
    `Thanks for your interest in ${site.name}.`,
    "We received your request and will be in touch.",
    "If you did not ask for this, you can ignore this email.",
  ];

  await sendMail({
    to: email,
    subject: `Thanks for your interest in ${site.name}`,
    replyTo: site.company.email,
    html: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join(""),
    text: lines.join("\n\n"),
  });
};
