import { site } from "./content";
import { getSiteUrl } from "./seo";

const LEGAL_TOKENS = {
  companyEmail: site.company.email,
  companyName: site.company.name,
  contactEmail: site.company.email,
  siteName: site.name,
  siteUrl: getSiteUrl(),
} as const;

const LEGAL_TOKEN_PATTERN = /\{\{(companyEmail|companyName|contactEmail|siteName|siteUrl)\}\}/g;

type LegalToken = keyof typeof LEGAL_TOKENS;

export function resolveLegalText(text: string): string {
  return text.replace(LEGAL_TOKEN_PATTERN, (_match, token: LegalToken) => LEGAL_TOKENS[token]);
}
