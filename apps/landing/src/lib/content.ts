import { z } from "astro/zod";

import aboutJson from "../content/about.json";
import blogJson from "../content/blog.json";
import contactJson from "../content/contact.json";
import faqJson from "../content/faq.json";
import homeJson from "../content/home.json";
import legalJson from "../content/legal.json";
import pricingJson from "../content/pricing.json";
import siteJson from "../content/site.json";
import uiJson from "../content/ui.json";
import navigationJson from "../data/navigation.json";
import { CATALOG_ID_PATTERN, getSignupUrl, resolveHref } from "./links";

const nonEmptyString = z.string().trim().min(1);
const hrefString = nonEmptyString.transform((value, context): string => {
  const href = resolveHref(value);

  if (!href) {
    context.addIssue({ code: "custom", message: "Expected a path, an http(s), mailto or tel address, or an app: or legal: link." });
    return z.NEVER;
  }

  return href;
});
const catalogId = z.string().regex(CATALOG_ID_PATTERN, "Expected the id of a plan or product in the backend catalogue.");
const internalPath = z.string().trim().regex(/^\/(?!\/).*/, "Expected a root-relative path.");

const formMessagesSchema = z.object({
  success: nonEmptyString,
  invalidEmail: nonEmptyString,
  failure: nonEmptyString,
});

const seoSchema = z.object({
  title: nonEmptyString,
  description: nonEmptyString,
  canonicalPath: internalPath,
});

const linkSchema = z.object({
  label: nonEmptyString,
  href: hrefString,
});

const imageSchema = z.object({
  /** File name in src/assets/images. */
  image: nonEmptyString,
  imageAlt: z.string(),
});

const parseContent = <Schema extends z.ZodType>(label: string, schema: Schema, value: unknown): z.output<Schema> => {
  const result = schema.safeParse(value);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid ${label} content: ${details}`);
  }

  return result.data;
};

const pricingPlanSchema = z
  .object({
    name: nonEmptyString,
    price: nonEmptyString,
    priceNote: nonEmptyString,
    description: nonEmptyString,
    features: z.array(nonEmptyString).min(1),
    ctaLabel: nonEmptyString,
    planId: catalogId.optional(),
    productId: catalogId.optional(),
    href: hrefString.optional(),
    isFeatured: z.boolean().default(false),
  })
  .refine(
    ({ planId, productId, href }) => [planId, productId, href].filter(Boolean).length === 1,
    "Set exactly one of planId, productId or href.",
  )
  .transform(({ planId, productId, href, ...plan }) => ({ ...plan, href: href ?? getSignupUrl({ planId, productId }) }));

const siteSchema = z.object({
  name: nonEmptyString,
  /** Language of the pages and format of the dates, such as en-US. */
  locale: nonEmptyString,
  tagline: nonEmptyString,
  description: nonEmptyString,
  url: z.url(),
  logo: internalPath,
  defaultOgImage: nonEmptyString,
  defaultOgImageAlt: nonEmptyString,
  company: z.object({
    name: nonEmptyString,
    email: z.email(),
  }),
  app: z.object({
    url: z.url(),
    loginPath: internalPath,
    signupPath: internalPath,
  }),
  legal: z.object({
    privacy: hrefString,
    terms: hrefString,
    dataDeletion: hrefString,
  }),
  social: z.array(linkSchema),
  cta: z.object({
    primaryLabel: nonEmptyString,
    primaryHref: hrefString,
    loginLabel: nonEmptyString,
    loginHref: hrefString,
  }),
  navigation: z.object({
    menuLabel: nonEmptyString,
    mainAriaLabel: nonEmptyString,
    mobileAriaLabel: nonEmptyString,
    footerAriaLabel: nonEmptyString,
  }),
  accessibility: z.object({
    skipToContent: nonEmptyString,
  }),
  footer: z.object({
    disclaimer: nonEmptyString,
    copyrightSuffix: nonEmptyString,
    contactPrompt: nonEmptyString,
  }),
});

const homeSchema = z.object({
  seo: seoSchema,
  hero: z.object({
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    primaryCta: linkSchema,
    secondaryCta: linkSchema,
    mainCard: z.object({
      title: nonEmptyString,
      subtitle: nonEmptyString,
      ...imageSchema.shape,
    }),
    sideCards: z
      .array(
        z.object({
          title: nonEmptyString,
          subtitle: nonEmptyString,
          ...imageSchema.shape,
          stat: nonEmptyString.optional(),
        }),
      )
      .min(1)
      .max(2),
  }),
  socialProof: z.object({
    badgeLabel: nonEmptyString,
    title: nonEmptyString,
    logos: z.array(nonEmptyString),
  }),
  problem: z.object({
    eyebrow: nonEmptyString,
    badgeLabel: nonEmptyString,
    cardTitle: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    points: z.array(nonEmptyString).min(1),
  }),
  solution: z.object({
    kickerLabel: nonEmptyString,
    kickerValueSuffix: nonEmptyString,
    title: nonEmptyString,
    steps: z
      .array(
        z.object({
          title: nonEmptyString,
          description: nonEmptyString,
        }),
      )
      .min(1),
  }),
  features: z.object({
    title: nonEmptyString,
    description: nonEmptyString,
    badgeLabel: nonEmptyString,
    items: z
      .array(
        z.object({
          title: nonEmptyString,
          description: nonEmptyString,
          icon: z.enum(["spark", "search", "card"]),
          ...imageSchema.shape,
        }),
      )
      .min(1),
  }),
  useCases: z.object({
    eyebrow: nonEmptyString,
    badgeLabel: nonEmptyString,
    metaLabel: nonEmptyString,
    title: nonEmptyString,
    items: z
      .array(
        z.object({
          title: nonEmptyString,
          description: nonEmptyString,
        }),
      )
      .min(1),
  }),
  testimonials: z.object({
    eyebrow: nonEmptyString,
    badgeLabel: nonEmptyString,
    title: nonEmptyString,
    items: z.array(
      z.object({
        name: nonEmptyString,
        role: nonEmptyString,
        quote: nonEmptyString,
        ...imageSchema.shape,
      }),
    ),
  }),
  pricingPreview: z.object({
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
  }),
  faqPreview: z.object({
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    ctaLabel: nonEmptyString,
    ctaHref: hrefString,
  }),
  launchEssentials: z.object({
    kickerLabel: nonEmptyString,
    kickerValueSuffix: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    items: z.array(nonEmptyString).min(1),
  }),
  emailCapture: z.object({
    enabled: z.boolean(),
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    subtitle: nonEmptyString,
    placeholder: nonEmptyString,
    buttonLabel: nonEmptyString,
    successTitle: nonEmptyString,
    messages: formMessagesSchema,
  }),
  finalCta: z.object({
    badgeLabel: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    primaryLabel: nonEmptyString,
    primaryHref: hrefString,
    secondaryLabel: nonEmptyString,
    secondaryHref: hrefString,
  }),
});

const pricingSchema = z.object({
  seo: seoSchema,
  eyebrow: nonEmptyString,
  title: nonEmptyString,
  description: nonEmptyString,
  featuredLabel: nonEmptyString,
  plans: z.array(pricingPlanSchema).min(1),
  note: nonEmptyString,
});

const faqSchema = z.object({
  seo: seoSchema,
  title: nonEmptyString,
  description: nonEmptyString,
  accordionOpenLabel: nonEmptyString,
  accordionCloseLabel: nonEmptyString,
  items: z
    .array(
      z.object({
        question: nonEmptyString,
        answer: nonEmptyString,
      }),
    )
    .min(1),
  cta: z.object({
    badgeLabel: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    label: nonEmptyString,
    href: hrefString,
    secondaryLabel: nonEmptyString,
    secondaryHref: hrefString,
  }),
});

const aboutSchema = z.object({
  seo: seoSchema,
  title: nonEmptyString,
  intro: nonEmptyString,
  mission: z.object({
    title: nonEmptyString,
    text: nonEmptyString,
  }),
  values: z
    .array(
      z.object({
        title: nonEmptyString,
        description: nonEmptyString,
      }),
    )
    .min(1),
  teamImage: imageSchema,
});

const contactSchema = z.object({
  seo: seoSchema,
  title: nonEmptyString,
  description: nonEmptyString,
  form: z.object({
    enabled: z.boolean(),
    nameLabel: nonEmptyString,
    emailLabel: nonEmptyString,
    messageLabel: nonEmptyString,
    submitText: nonEmptyString,
    successRedirect: internalPath,
    disabledText: nonEmptyString,
    sendingLabel: nonEmptyString,
    messages: formMessagesSchema,
  }),
  details: z
    .array(
      z.object({
        label: nonEmptyString,
        value: nonEmptyString,
      }),
    )
    .min(1),
});

const legalSectionSchema = z.object({
  heading: nonEmptyString,
  paragraphs: z.array(nonEmptyString).min(1),
  items: z.array(nonEmptyString).optional(),
});

const legalDocumentSchema = z.object({
  lastUpdatedLabel: nonEmptyString,
  seo: seoSchema,
  title: nonEmptyString,
  lastUpdated: nonEmptyString,
  sections: z.array(legalSectionSchema).min(1),
});

const legalSchema = z.object({
  privacy: legalDocumentSchema,
  terms: legalDocumentSchema,
  dataDeletion: legalDocumentSchema.extend({ requestText: nonEmptyString }),
});

const blogSchema = z.object({
  seo: seoSchema,
  index: z.object({
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
  }),
  homepage: z.object({
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
  }),
  card: z.object({
    readLabel: nonEmptyString,
  }),
  post: z.object({
    backLabel: nonEmptyString,
  }),
});

const uiSchema = z.object({
  emailCaptureSuccessBadge: nonEmptyString,
  consent: z.object({
    eyebrow: nonEmptyString,
    closeLabel: nonEmptyString,
    essentialTitle: nonEmptyString,
    essentialDescription: nonEmptyString,
    essentialStatus: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    manageLabel: nonEmptyString,
    acceptLabel: nonEmptyString,
    declineLabel: nonEmptyString,
    saveLabel: nonEmptyString,
    analyticsTitle: nonEmptyString,
    analyticsDescription: nonEmptyString,
    marketingTitle: nonEmptyString,
    marketingDescription: nonEmptyString,
    privacyLabel: nonEmptyString,
    preferencesLabel: nonEmptyString,
  }),
  emailCapture: z.object({
    emailLabel: nonEmptyString,
    sendingLabel: nonEmptyString,
  }),
  forms: z.object({
    errorTitle: nonEmptyString,
    backLabel: nonEmptyString,
    unavailable: nonEmptyString,
    refused: nonEmptyString,
    invalidBody: nonEmptyString,
    invalidName: nonEmptyString,
    invalidMessage: nonEmptyString,
    tooManyAttempts: nonEmptyString,
  }),
  notFound: z.object({
    seo: seoSchema,
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    primaryCta: linkSchema,
    secondaryCta: linkSchema,
  }),
  thankYou: z.object({
    seo: seoSchema,
    eyebrow: nonEmptyString,
    title: nonEmptyString,
    description: nonEmptyString,
    primaryCta: linkSchema,
    secondaryCta: linkSchema,
  }),
});

const navigationGroupSchema = z.object({
  title: nonEmptyString,
  items: z
    .array(
      z.object({
        label: nonEmptyString,
        href: hrefString,
      }),
    )
    .min(1),
});

const navigationSchema = z.object({
  main: z
    .array(
      z.object({
        label: nonEmptyString,
        href: hrefString,
      }),
    )
    .min(1),
  footer: z.object({
    product: navigationGroupSchema,
    company: navigationGroupSchema,
    legal: navigationGroupSchema,
  }),
});

export const site = parseContent("site.json", siteSchema, siteJson);
export const home = parseContent("home.json", homeSchema, homeJson);
export const pricing = parseContent("pricing.json", pricingSchema, pricingJson);
export const faq = parseContent("faq.json", faqSchema, faqJson);
export const about = parseContent("about.json", aboutSchema, aboutJson);
export const contact = parseContent("contact.json", contactSchema, contactJson);
export const legal = parseContent("legal.json", legalSchema, legalJson);
export const blog = parseContent("blog.json", blogSchema, blogJson);
export const ui = parseContent("ui.json", uiSchema, uiJson);
export const navigation = parseContent("navigation.json", navigationSchema, navigationJson);

export type PricingPlan = z.infer<typeof pricingPlanSchema>;
export type LegalDocument = z.infer<typeof legalDocumentSchema>;
