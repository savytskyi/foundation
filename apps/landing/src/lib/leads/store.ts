import type { Attribution } from "../attribution";
import { getLeadStoreFirestore } from "./firestore";

export interface Lead {
  source: "contact_form" | "email_capture";
  email: string;
  name?: string;
  message?: string;
  /** Path of the page with the form. */
  page?: string;
  /** Campaign parameters, only if the visitor agreed. */
  attribution: Attribution;
  submittedAt: string;
}

export const LEAD_PROFILES_COLLECTION = "lead_profiles";
export const LEAD_EVENTS_COLLECTION = "lead_events";

const withoutEmpty = (value: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== ""));

/** Adds the submission, and creates or updates the one profile kept for each email address. */
export const storeLead = async (lead: Lead): Promise<void> => {
  const firestore = getLeadStoreFirestore();
  const email = lead.email.toLowerCase();
  const submission = withoutEmpty({ ...lead, email });
  // A slash is valid in an email address but not in a document id.
  const profileRef = firestore.collection(LEAD_PROFILES_COLLECTION).doc(email.replaceAll("/", "%2F"));
  const eventRef = firestore.collection(LEAD_EVENTS_COLLECTION).doc();

  await firestore.runTransaction(async (transaction) => {
    const existing = (await transaction.get(profileRef)).data() ?? {};

    transaction.set(eventRef, submission);
    transaction.set(profileRef, withoutEmpty({
      ...existing,
      email,
      name: lead.name || existing.name,
      firstSource: existing.firstSource ?? lead.source,
      latestSource: lead.source,
      latestMessage: lead.message || existing.latestMessage,
      createdAt: existing.createdAt ?? lead.submittedAt,
      updatedAt: lead.submittedAt,
      attribution: Object.keys(lead.attribution).length > 0 ? lead.attribution : existing.attribution,
      eventCount: (typeof existing.eventCount === "number" ? existing.eventCount : 0) + 1,
    }));
  });
};
