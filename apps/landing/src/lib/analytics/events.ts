/** Components announce events here. `browser.ts` decides, from the consent, whether they go anywhere. */
export const TRACK_EVENT = "site:track";
export const LEAD_EVENT = "site:lead";

export type EventProperties = Record<string, string | number | boolean>;

export const track = (name: string, properties: EventProperties = {}): void => {
  document.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail: { name, properties } }));
};

/** A form was accepted by the server. Also reported to the marketing tags. */
export const trackLead = (form: string): void => {
  document.dispatchEvent(new CustomEvent(LEAD_EVENT, { detail: { form } }));
};
