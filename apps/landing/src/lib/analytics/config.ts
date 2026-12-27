/** Everything here is written into the page, so it must never contain a secret. */
export interface AnalyticsConfig {
  posthogKey?: string;
  posthogHost?: string;
  sessionReplay?: boolean;
  sentryDsn?: string;
  metaPixelId?: string;
  googleTagId?: string;
  linkedinPartnerId?: string;
}

export const usesAnalytics = (config: AnalyticsConfig): boolean => Boolean(config.posthogKey || config.sentryDsn);

export const usesMarketing = (config: AnalyticsConfig): boolean =>
  Boolean(config.metaPixelId || config.googleTagId || config.linkedinPartnerId);
