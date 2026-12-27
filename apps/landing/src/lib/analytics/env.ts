import { readEnv } from "../env";
import type { AnalyticsConfig } from "./config";

export const getAnalyticsConfig = (): AnalyticsConfig => ({
  posthogKey: readEnv("POSTHOG_API_KEY"),
  posthogHost: readEnv("POSTHOG_HOST"),
  sessionReplay: readEnv("POSTHOG_SESSION_REPLAY_ENABLED")?.toLowerCase() === "true",
  sentryDsn: readEnv("SENTRY_DSN"),
  metaPixelId: readEnv("META_PIXEL_ID"),
  googleTagId: readEnv("GOOGLE_TAG_ID"),
  linkedinPartnerId: readEnv("LINKEDIN_PARTNER_ID"),
});
