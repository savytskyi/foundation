/** Campaign parameters, by the consent they need. Used in the browser and to validate form posts. */
export const ANALYTICS_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export const MARKETING_PARAMS = ["gclid", "fbclid", "msclkid"] as const;

export type Attribution = Record<string, string>;

const MAX_VALUE_LENGTH = 200;

/** Keeps only known parameters with usable values. */
export const pickAttribution = (
  source: Record<string, unknown>,
  names: readonly string[] = [...ANALYTICS_PARAMS, ...MARKETING_PARAMS],
): Attribution =>
  Object.fromEntries(
    names.flatMap((name) => {
      const value = source[name];
      return typeof value === "string" && value.trim() ? [[name, value.trim().slice(0, MAX_VALUE_LENGTH)]] : [];
    }),
  );

export const parseAttribution = (value: unknown): Attribution => {
  try {
    const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" ? pickAttribution(parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
