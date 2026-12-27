import type { APIRoute } from "astro";
import { sendOperationalAlert } from "../alerts";
import { parseAttribution } from "../attribution";
import { ui } from "../content";
import { checkFormRateLimit, isAllowedFormOrigin } from "../formProtection";
import { respondWithFailure, respondWithSuccess, sanitizeRedirectPath } from "../formResponses";
import { isMailgunConfigured } from "../mailgun";
import { RequestBodySizeLimitError, parseLimitedFormDataRequest, parseLimitedJsonObjectRequest } from "../requestBody";
import { canReceiveLeads, isFirebaseConfigured } from "./config";
import { isAutoReplyEnabled, sendLeadNotification, sendSignupAutoReply } from "./mailer";
import { storeLead, type Lead } from "./store";

interface LeadFormOptions {
  source: Lead["source"];
  enabled: boolean;
  requiresMessage?: boolean;
  messages: { success: string; invalidEmail: string; failure: string };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX_LENGTH = 320;
const NAME_MAX_LENGTH = 120;
const MESSAGE_MAX_LENGTH = 5000;
const BODY_LIMIT_BYTES = 64 * 1024;

const readFields = async (request: Request): Promise<Record<string, unknown>> =>
  request.headers.get("content-type")?.includes("application/json")
    ? parseLimitedJsonObjectRequest(request, BODY_LIMIT_BYTES)
    : Object.fromEntries(await parseLimitedFormDataRequest(request, BODY_LIMIT_BYTES));

/** Only the path: the query can hold campaign and click ids that the visitor did not agree to share. */
const getPage = (request: Request): string | undefined => {
  const referer = request.headers.get("referer");
  return referer && URL.canParse(referer) ? new URL(referer).pathname : undefined;
};

/** Stores and/or mails the lead. Succeeds if at least one way worked, so that no lead is lost silently. */
const deliverLead = async (lead: Lead, request: Request): Promise<void> => {
  const deliveries = [
    ...(isFirebaseConfigured() ? [storeLead(lead)] : []),
    ...(isMailgunConfigured() ? [sendLeadNotification(lead)] : []),
  ];
  const failures = (await Promise.allSettled(deliveries)).filter((result) => result.status === "rejected");

  if (failures.length === deliveries.length) {
    throw failures[0]?.reason;
  }

  if (failures[0]) {
    console.error("A lead was only partly delivered:", failures[0].reason);
    await sendOperationalAlert({
      title: "Lead only partly delivered",
      message: "A form submission was either not stored or not mailed. Check the other destination.",
      request,
      error: failures[0].reason,
    });
  }

  if (lead.source === "email_capture" && isMailgunConfigured() && isAutoReplyEnabled()) {
    await sendSignupAutoReply(lead.email).catch((error: unknown) => console.error("The auto-reply was not sent:", error));
  }
};

export const createLeadFormRoute = ({ source, enabled, requiresMessage = false, messages }: LeadFormOptions): APIRoute =>
  async ({ request, clientAddress }) => {
    const fail = (message: string, status: number, headers?: HeadersInit): Response =>
      respondWithFailure(request, { message, status, headers });

    if (!enabled || !canReceiveLeads()) {
      return fail(ui.forms.unavailable, 404);
    }

    if (!isAllowedFormOrigin(request)) {
      return fail(ui.forms.refused, 403);
    }

    let fields: Record<string, unknown>;

    try {
      fields = await readFields(request);
    } catch (error) {
      return error instanceof RequestBodySizeLimitError ? fail(error.message, 413) : fail(ui.forms.invalidBody, 400);
    }

    const read = (name: string): string => (typeof fields[name] === "string" ? fields[name].trim() : "");
    const succeed = (): Response =>
      respondWithSuccess(request, { message: messages.success, redirectTo: sanitizeRedirectPath(read("redirectTo")) });

    // Look successful to bots, so that they do not adapt.
    if (read("company")) {
      return succeed();
    }

    const email = read("email");
    const name = read("name");
    const message = read("message");

    if (requiresMessage && (!name || name.length > NAME_MAX_LENGTH)) {
      return fail(ui.forms.invalidName, 400);
    }

    if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
      return fail(messages.invalidEmail, 400);
    }

    if (requiresMessage && (!message || message.length > MESSAGE_MAX_LENGTH)) {
      return fail(ui.forms.invalidMessage, 400);
    }

    const rateLimit = await checkFormRateLimit(clientAddress, source);

    if (!rateLimit.allowed) {
      return fail(ui.forms.tooManyAttempts, 429, {
        "Retry-After": String(rateLimit.retryAfterSeconds),
      });
    }

    try {
      await deliverLead({
        source,
        email,
        ...(requiresMessage ? { name, message } : {}),
        page: getPage(request),
        attribution: parseAttribution(fields.attribution),
        submittedAt: new Date().toISOString(),
      }, request);
    } catch (error) {
      console.error("A lead could not be delivered:", error);
      await sendOperationalAlert({
        title: "Form submission failed",
        message: `A ${source} submission could not be stored or mailed.`,
        request,
        error,
      });
      return fail(messages.failure, 500);
    }

    return succeed();
  };
