import { Request, Response, NextFunction } from 'express';
import { BadRequestError } from '../lib/errors';
import Joi from "joi";
import { normalizePhoneNumber } from '../utils/identity';

type RequestValidationTarget = 'body' | 'params';

type RequestSchema = { target: RequestValidationTarget; schema: Joi.ObjectSchema };

/** The schema of each validating handler, for the API documentation. */
const requestSchemas = new WeakMap<object, RequestSchema>();
export const requestSchemaOf = (handler: object): RequestSchema | undefined => requestSchemas.get(handler);

const validateRequestTarget = (schema: Joi.ObjectSchema, target: RequestValidationTarget) => {
  const handler = (req: Request, _: Response, next: NextFunction) => {
    const source = target === 'body' ? req.body : req.params;
    const { error, value } = schema.validate(source ?? {}, { abortEarly: false });

    if (error) {
      const errorMessage = error.details
        .map(detail => detail.message)
        .join(', ');

      throw new BadRequestError(errorMessage);
    }

    if (target === 'body') {
      req.body = value;
    } else {
      req.params = value;
    }

    next();
  };

  requestSchemas.set(handler, { target, schema });
  return handler;
};

export const validate = (schema: Joi.ObjectSchema) => validateRequestTarget(schema, 'body');
export const validateParams = (schema: Joi.ObjectSchema) => validateRequestTarget(schema, 'params');

const attributionSchema = Joi.object().unknown(true).optional();
// Both answers are required: a choice about one purpose says nothing about the other.
const consentFields = { analytics: Joi.boolean().strict().required(), marketing: Joi.boolean().strict().required() };
const newAccountConsentSchema = Joi.object(consentFields).optional();
const requestIdSchema = Joi.string().trim().min(1).max(255);
const turnstileTokenSchema = Joi.string().trim().min(1).max(4096);
const stripePaymentMethodIdSchema = Joi.string()
  .trim()
  .min(1)
  .max(255)
  .pattern(/^pm_[A-Za-z0-9_]+$/)
  .messages({
    'string.pattern.base': '"paymentMethodId" must be a valid Stripe payment method ID',
  });

export const emailSchema = Joi.string().trim().lowercase().email();
const passwordSchema = Joi.string().min(8).max(72); // bcrypt ignores everything after 72 bytes
const phoneNumberSchema = Joi.string().trim().custom((value: string, helpers) =>
  normalizePhoneNumber(value) ?? helpers.error('phone.format'),
).messages({
  'phone.format': '{{#label}} must be in international format, for example +15551234567',
});
// Catalogue entries use readable IDs (sub.monthly) as well as generated UUIDs.
const catalogIdSchema = Joi.string().trim().max(100).pattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

// Common validation schemas
export const authSchemas = {
  register: Joi.object({
    email: emailSchema.required(),
    name: Joi.string().trim().min(1).max(150).required(),
    password: passwordSchema.required(),
    attribution: attributionSchema,
    consent: newAccountConsentSchema,
  }).unknown(false),

  login: Joi.object({
    email: Joi.alternatives().try(
      emailSchema,
      Joi.string().trim().pattern(/^\+?[0-9][0-9\s().-]{6,}$/).custom((value: string) => normalizePhoneNumber(value) ?? value),
    ).required(),
    password: Joi.string().required(),
    attribution: attributionSchema,
  }),

  phoneLoginRequest: Joi.object({
    phoneNumber: phoneNumberSchema.required(),
    turnstileToken: turnstileTokenSchema,
  }),

  phoneLoginVerify: Joi.object({
    phoneNumber: phoneNumberSchema.required(),
    verificationCode: Joi.string().trim().pattern(/^\d{4,10}$/).required(),
    name: Joi.string().trim().min(1).max(150),
    attribution: attributionSchema,
    consent: newAccountConsentSchema,
  }),

  phoneUpdateVerify: Joi.object({
    phoneNumber: phoneNumberSchema.required(),
    verificationCode: Joi.string().required(),
    password: Joi.string(),
  }),

  socialAuth: Joi.object({
    authToken: Joi.string().required(),
    name: Joi.string().optional(),
    nonce: Joi.string().trim().min(16).max(256).optional(),
    attribution: attributionSchema,
    consent: newAccountConsentSchema,
  }),

  passwordResetRequest: Joi.object({
    email: emailSchema.required(),
  }),

  passwordResetConfirm: Joi.object({
    password: passwordSchema.required(),
    token: Joi.string().optional(),
  }),
};

export const adminSchemas = {
  login: Joi.object({
    email: emailSchema.required(),
    password: Joi.string().required(),
    mfaCode: Joi.string().pattern(/^\d{6}$/),
  }),

  verifyAdminMfa: Joi.object({
    password: Joi.string().required(),
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }),

  setupAdminMfa: Joi.object({
    password: Joi.string().required(),
  }),

  updateUser: Joi.object({
    name: Joi.string().trim().min(1).max(150),
    email: emailSchema.allow('', null),
    phoneNumber: phoneNumberSchema.allow('', null),
    bio: Joi.string().max(5000).allow('', null),
    birthdate: Joi.date().max('now').allow('', null),
    profilePhotoUrl: Joi.string().uri().allow('', null),
    credits: Joi.number().integer().min(0).max(2147483647),
    // The value the form was opened with; 409 CREDITS_CHANGED when it is outdated.
    expectedCredits: Joi.number().integer(),
    status: Joi.string().valid('ACTIVE', 'INACTIVE'),
    isActive: Joi.boolean(),
    isStaff: Joi.boolean(),
    adminRole: Joi.string().valid('SUPPORT', 'BILLING', 'SUPER_ADMIN').allow(null),
    emailVerified: Joi.boolean(),
    mfaCode: Joi.string().pattern(/^\d{6}$/),
  }).or(
    'name',
    'email',
    'phoneNumber',
    'bio',
    'birthdate',
    'profilePhotoUrl',
    'credits',
    'status',
    'isActive',
    'isStaff',
    'adminRole',
    'emailVerified',
  ),

  grantSubscription: Joi.object({
    planId: catalogIdSchema.required(),
    hours: Joi.number().integer().min(1).max(24 * 365).required(),
    requestId: Joi.string().uuid(), // makes a retry after a lost answer safe
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }),

  grantPurchase: Joi.object({
    productId: catalogIdSchema.required(),
    quantity: Joi.number().integer().min(1).max(100).default(1),
    requestId: Joi.string().uuid(), // makes a retry after a lost answer safe
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }),

  createSubscriptionPlan: Joi.object({
    requestId: Joi.string().uuid(),
    name: Joi.string().trim().min(1).max(150).required(),
    description: Joi.string().allow('', null),
    priceCents: Joi.number().integer().min(0).required(),
    currency: Joi.string().trim().length(3).default('USD'),
    interval: Joi.string().valid('MONTH', 'YEAR').required(),
    stripePriceId: Joi.string().trim().allow('', null),
    appleProductId: Joi.string().trim().allow('', null),
    googleProductId: Joi.string().trim().allow('', null),
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }),

  updateSubscriptionPlan: Joi.object({
    name: Joi.string().trim().min(1).max(150),
    description: Joi.string().allow('', null),
    priceCents: Joi.number().integer().min(0),
    currency: Joi.string().trim().length(3),
    interval: Joi.string().valid('MONTH', 'YEAR'),
    stripePriceId: Joi.string().trim().allow('', null),
    appleProductId: Joi.string().trim().allow('', null),
    googleProductId: Joi.string().trim().allow('', null),
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }).or(
    'name',
    'description',
    'priceCents',
    'currency',
    'interval',
    'stripePriceId',
    'appleProductId',
    'googleProductId',
  ),

  createProduct: Joi.object({
    requestId: Joi.string().uuid(),
    name: Joi.string().trim().min(1).max(150).required(),
    description: Joi.string().allow('', null),
    priceCents: Joi.number().integer().min(0).required(),
    currency: Joi.string().trim().length(3).default('USD'),
    isConsumable: Joi.boolean().default(true),
    value: Joi.number().integer().min(0).default(0),
    metadata: Joi.object().unknown(true).allow(null),
    purchaseEffect: Joi.object({
      kind: Joi.string().valid('credits', 'premium_pack', 'feature').required(),
      key: Joi.string().pattern(/^[a-z][a-z0-9_-]{0,63}$/),
    }).allow(null),
    stripeProductId: Joi.string().trim().allow('', null),
    appleProductId: Joi.string().trim().allow('', null),
    googleProductId: Joi.string().trim().allow('', null),
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }),

  updateProduct: Joi.object({
    name: Joi.string().trim().min(1).max(150),
    description: Joi.string().allow('', null),
    priceCents: Joi.number().integer().min(0),
    currency: Joi.string().trim().length(3),
    isConsumable: Joi.boolean(),
    value: Joi.number().integer().min(0),
    metadata: Joi.object().unknown(true).allow(null),
    purchaseEffect: Joi.object({
      kind: Joi.string().valid('credits', 'premium_pack', 'feature').required(),
      key: Joi.string().pattern(/^[a-z][a-z0-9_-]{0,63}$/),
    }).allow(null),
    stripeProductId: Joi.string().trim().allow('', null),
    appleProductId: Joi.string().trim().allow('', null),
    googleProductId: Joi.string().trim().allow('', null),
    mfaCode: Joi.string().pattern(/^\d{6}$/).required(),
  }).or(
    'name',
    'description',
    'priceCents',
    'currency',
    'isConsumable',
    'value',
    'metadata',
    'purchaseEffect',
    'stripeProductId',
    'appleProductId',
    'googleProductId',
  ),
};

export const userSchemas = {
  updateProfile: Joi.object({
    name: Joi.string().min(1).max(150),
    profilePhotoUrl: Joi.string().uri().allow('', null),
  }),

  attribution: Joi.object({
    attribution: Joi.object().unknown(true).required(),
  }),

  consent: Joi.object(consentFields),

  pushToken: Joi.object({
    token: Joi.string().required(),
    deviceIdentifier: Joi.string(),
    deviceType: Joi.string().valid('IOS', 'ANDROID', 'WEB').required(),
    deviceName: Joi.string().optional(),
    pushType: Joi.string().valid('FCM', 'APNS_VOIP').optional(),
    pollsCallStatus: Joi.boolean().optional(),
  }),
};

export const subscriptionSchemas = {
  acceptIapOffer: Joi.object({
    provider: Joi.string().valid('APPLE', 'GOOGLE').required(),
    kind: Joi.string().valid('PRODUCT', 'SUBSCRIPTION').required(),
    catalogId: Joi.string().trim().max(100).required(),
    storeSku: Joi.string().trim().max(200).required(),
    offerRevision: Joi.number().integer().min(1).required(),
    displayedPrice: Joi.object({
      label: Joi.string().max(100).required(),
      currency: Joi.string().pattern(/^[A-Z]{3}$/).required(),
    }),
  }).unknown(false),

  createStripeSubscription: Joi.object({
    offerRevision: Joi.number().integer().min(1),
    planId: Joi.string().trim().min(1).max(100).required(),
    paymentMethodId: stripePaymentMethodIdSchema.required(),
    requestId: requestIdSchema.required(),
    attribution: Joi.object().unknown(true).optional(),
  }).unknown(false),

  cancelSubscription: Joi.object({
    subscriptionId: Joi.string().uuid().required(),
  }),

  syncIAP: Joi.object({
    appleSubscriptions: Joi.array().items(
      Joi.object({
        transactionId: Joi.string().trim().required(),
        originalTransactionId: Joi.string().allow('').optional(),
        productId: Joi.string(),
        appAccountToken: Joi.string().allow('').optional(),
      })
    ),
    googleSubscriptions: Joi.array().items(
      Joi.object({
        purchaseToken: Joi.string().required(),
        productId: Joi.string().required(),
        packageName: Joi.string().required(),
      })
    ),
    appleProducts: Joi.array().items(
      Joi.object({
        transactionId: Joi.string().trim().required(),
        originalTransactionId: Joi.string().allow('').optional(),
        productId: Joi.string(),
        appAccountToken: Joi.string().allow('').optional(),
      })
    ),
    googleProducts: Joi.array().items(
      Joi.object({
        purchaseToken: Joi.string().required(),
        productId: Joi.string().required(),
        packageName: Joi.string().required(),
        transactionId: Joi.string(),
      })
    ),
    isFullSync: Joi.boolean().default(false),
    attribution: Joi.object().unknown(true).optional(),
  }),
};

export const productSchemas = {
  purchaseWithStripe: Joi.object({
    offerRevision: Joi.number().integer().min(1),
    productId: requestIdSchema.required(),
    stripeProductId: requestIdSchema,
    paymentMethodId: stripePaymentMethodIdSchema,
    requestId: requestIdSchema.required(),
    attribution: attributionSchema,
  }).unknown(false),

  finalizeStripePurchase: Joi.object({
    purchaseId: requestIdSchema.required(),
  }).unknown(false),
};

export const paymentSchemas = {
  emptyBody: Joi.object({}).unknown(false),

  addPaymentMethod: Joi.object({
    paymentMethodId: stripePaymentMethodIdSchema.required(),
    makeDefault: Joi.boolean().strict(),
    isDefault: Joi.boolean().strict(),
  }).unknown(false),

  paymentMethodParams: Joi.object({
    paymentMethodId: requestIdSchema.required(),
  }).unknown(false),
};


export const settingsSchemas = {
  updateProfile: Joi.object({
    name: Joi.string().min(1).max(100).optional(),
    bio: Joi.string().max(500).allow('', null).optional(),
    birthdate: Joi.date().max('now').allow('', null).optional(),
  }),

  requestEmailUpdate: Joi.object({
    newEmail: emailSchema.required(),
    password: Joi.string(), // required when the account has one
  }),

  verifyEmailUpdate: Joi.object({
    token: Joi.string().uuid().required(),
  }),

  connectSocial: Joi.object({
    provider: Joi.string().valid('google', 'apple', 'facebook').required(),
    authToken: Joi.string().required(),
    nonce: Joi.string().trim().min(16).max(256).optional(),
    password: Joi.string(), // required when the account has one
  }),

  deleteAccount: Joi.object({
    password: Joi.string().optional(), // Required only if user has password
  }),


};

export const chatSchemas = {
  createRoom: Joi.object({
    participantId: Joi.string().uuid().required(),
  }),
  sendMessage: Joi.object({
    content: Joi.string().trim().min(1).max(5000).required(),
    requestId: requestIdSchema,
  }),
};

export const callsSchemas = {
  createCall: Joi.object({
    participantId: Joi.string().uuid().required(),
    isVideo: Joi.boolean().optional(),
  }),
};
