import { contact } from "../../lib/content";
import { createLeadFormRoute } from "../../lib/leads/form";

export const prerender = false;

export const POST = createLeadFormRoute({
  source: "contact_form",
  enabled: contact.form.enabled,
  requiresMessage: true,
  messages: contact.form.messages,
});
