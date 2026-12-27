import { home } from "../../lib/content";
import { createLeadFormRoute } from "../../lib/leads/form";

export const prerender = false;

export const POST = createLeadFormRoute({
  source: "email_capture",
  enabled: home.emailCapture.enabled,
  messages: home.emailCapture.messages,
});
