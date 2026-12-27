type Operation = {
  summary: string;
  /** Success status, 200 unless given. */
  status?: number;
  /** What a successful answer contains, in words. */
  returns: string;
  /** Statuses beyond those that follow from the route itself (validation, sign-in, limits). */
  errors?: Record<number, string>;
  /** Query parameters by name. */
  query?: Record<string, string>;
  /** A body that is not checked by a Joi schema. */
  body?: string;
};

const COOKIE_MODE = 'With the header `X-Session-Transport: cookie`, `refresh` comes in an HttpOnly cookie instead';
const SESSION = `\`{ user, access, refresh }\`. ${COOKIE_MODE}`;
const SOCIAL_SESSION = `\`{ user, isNewUser, access, refresh }\`. ${COOKIE_MODE}`;
const PASSWORD_ERRORS = { 400: 'Invalid input, `PASSWORD_REQUIRED` or `INVALID_PASSWORD`' };
const PAYMENT_ERRORS = { 402: 'The card was declined', 409: '`REQUEST_IN_PROGRESS`: repeat with the same requestId. `REQUEST_ENDED`: start again with a new one. `OFFER_CHANGED`: reload the offer and ask the customer to confirm it again', 503: 'Stripe is unreachable. Repeat with the same requestId' };
const CALL = 'The call: `{ id, roomName, status, isVideo, caller, participants, … }`, with `ringExpiresAt` (Unix milliseconds) while ringing';
const WEBHOOK_ERRORS = { 400: 'Refused: wrong signature or unreadable', 503: 'Genuine, but not processed. The provider delivers it again' };

/** The words for each route. Everything else in packages/contracts/openapi.json is read from the code. */
export const operations: Record<string, Operation> = {
  'POST /api/auth/register': { summary: 'Create an account with e-mail and password', status: 201, returns: SESSION },
  'POST /api/auth/login': { summary: 'Sign in with e-mail or phone number and password', returns: SESSION, errors: { 401: 'Wrong credentials' } },
  'POST /api/auth/refresh': { summary: 'Exchange a refresh token for new tokens', returns: `\`{ access, refresh }\`. ${COOKIE_MODE}`, body: '`{ refreshToken }`, or `{ userId }` with the cookie', errors: { 401: 'The session has ended' } },
  'POST /api/auth/logout': { summary: 'End all sessions of the user. Always succeeds', status: 204, returns: 'Nothing', body: '`{ refreshToken? }`, or `{ userId }` with the cookie' },
  'GET /api/auth/verify-email': { summary: 'Verify an e-mail address from the link in the mail', returns: 'A page for browsers, otherwise `{ success, message, user }`', query: { token: 'From the mail' }, errors: { 400: 'Unknown, used or expired link' } },
  'POST /api/auth/resend-verification': { summary: 'Send the verification mail again', returns: '`{ message, email }`' },
  'GET /api/auth/email-verification-status': { summary: 'Whether the address is verified', returns: '`{ emailVerified, emailVerifiedAt, email }`' },
  'GET /api/auth/turnstile': { summary: 'Human verification page for the mobile web view', returns: 'An HTML page' },
  'POST /api/auth/phone/request': { summary: 'Send a sign-in code by SMS', returns: '`{ message, expiresAt }`', errors: { 503: 'Human verification is unavailable' } },
  'POST /api/auth/phone/verify': { summary: 'Sign in, or register, with the SMS code', returns: SOCIAL_SESSION },
  'POST /api/auth/phone/update': { summary: 'Send a code to a new phone number', returns: '`{ message, expiresAt }`' },
  'POST /api/auth/phone/update/verify': { summary: 'Change the phone number with the code', returns: '`{ message, user }`', errors: PASSWORD_ERRORS },
  'POST /api/auth/google': { summary: 'Sign in with Google', returns: SOCIAL_SESSION, errors: { 401: 'The token was refused' } },
  'GET /api/auth/apple': { summary: 'Check whether native or web Apple sign-in is configured', returns: '`{ native: boolean, web: boolean }`' },
  'POST /api/auth/apple': { summary: 'Sign in with Apple. Give Apple the SHA-256 of the nonce and this route the nonce itself', returns: SOCIAL_SESSION, errors: { 401: 'The token was refused', 503: 'Sign-in is temporarily unavailable' } },
  'POST /api/auth/apple/callback': { summary: 'Return address for Apple sign-in on Android and the web', returns: '`{ id_token, code }`, or a redirect (302) into the app', body: 'Form post from Apple. Android may include the allowed package and raw nonce as android:package:nonce in state' },
  'POST /api/auth/facebook': { summary: 'Sign in with a Facebook Graph token or a Limited Login token plus the raw nonce', returns: SOCIAL_SESSION, errors: { 401: 'The token was refused' } },
  'POST /api/auth/password-reset': { summary: 'Send a password reset link. The answer never tells whether the account exists', returns: '`{ message }`' },
  'POST /api/auth/password-reset/confirm/{uidb64}/{token}': { summary: 'Set a new password with the link', returns: '`{ message }`' },

  'POST /api/admin/auth/login': { summary: 'Sign in to the admin panel. Sets the refresh cookie', returns: '`{ accessToken, user }`', errors: { 401: 'Wrong credentials', 403: '`ADMIN_MFA_INVALID_CODE`' } },
  'POST /api/admin/auth/refresh': { summary: 'New access token from the refresh cookie', returns: '`{ accessToken, user }`', errors: { 401: 'The session has ended' } },
  'GET /api/admin/auth/me': { summary: 'The signed-in admin', returns: '`{ user }`' },
  'POST /api/admin/auth/mfa/setup': { summary: 'Start setting up an authenticator app', status: 201, returns: '`{ secret, otpauthUrl }`' },
  'POST /api/admin/auth/mfa/verify': { summary: 'Finish the setup with a first code', returns: '`{ accessToken, user }`' },
  'POST /api/admin/auth/logout': { summary: 'End the session and remove the cookie', status: 204, returns: 'Nothing' },
  'GET /api/admin/users': { summary: 'Search users', returns: '`{ items, total, page, pageSize }`', query: { search: 'Part of a name, address or number', page: 'From 1', pageSize: 'Up to 100, otherwise 20' } },
  'GET /api/admin/users/{userId}': { summary: 'One user with subscriptions, purchases and history', returns: 'The user' },
  'PATCH /api/admin/users/{userId}': { summary: 'Change a user. E-mail, phone, status and roles need a super admin and an MFA code', returns: 'The user', errors: { 409: '`CREDITS_CHANGED`, or the address is in use' } },
  'POST /api/admin/users/{userId}/subscriptions': { summary: 'Give access to a plan for some hours', status: 201, returns: 'The subscription' },
  'POST /api/admin/users/{userId}/purchases': { summary: 'Give a product', status: 201, returns: '`{ purchases }`' },
  'GET /api/admin/subscription-plans': { summary: 'All plans', returns: 'Array of plans' },
  'POST /api/admin/subscription-plans': { summary: 'Create a plan', status: 201, returns: 'The plan' },
  'PATCH /api/admin/subscription-plans/{planId}': { summary: 'Change a plan', returns: 'The plan' },
  'GET /api/admin/products': { summary: 'All products', returns: 'Array of products' },
  'POST /api/admin/products': { summary: 'Create a product', status: 201, returns: 'The product' },
  'PATCH /api/admin/products/{productId}': { summary: 'Change a product', returns: 'The product' },

  'GET /api/users/me': { summary: 'The signed-in user', returns: 'The user' },
  'PUT /api/users/profile': { summary: 'Change name or set an external photo address', returns: 'The user', errors: { 409: 'The profile photo changed during the request' } },
  'POST /api/users/profile/photo': { summary: 'Upload a profile photo', returns: '`{ profilePhotoUrl }`', body: '`{ imageBase64 }`: JPEG or PNG, at most 2 MB', errors: { 400: 'Not a usable image', 409: 'The profile photo changed during the request', 503: 'Photo storage is unavailable' } },
  'PUT /api/users/consent': { summary: 'Save the privacy choice. A withdrawal deletes what it no longer allows', returns: '`{ consent }`' },
  'POST /api/users/attribution': { summary: 'Save where the user came from, as far as the stored consent allows', returns: '`{ attribution }`' },
  'GET /api/users/push-tokens': { summary: 'Devices that receive notifications', returns: 'Array of push tokens' },
  'POST /api/users/push-tokens': { summary: 'Register a device. iOS VoIP clients can opt into authenticated terminal polling with pollsCallStatus. Repeating the request updates the entry and answers 200', status: 201, returns: 'The push token' },
  'DELETE /api/users/push-tokens/{tokenId}': { summary: 'Remove a device', status: 204, returns: 'Nothing' },
  'GET /api/users/credits': { summary: 'Credit balance', returns: '`{ credits }`' },
  'GET /api/users/premium-pack': { summary: 'Whether the premium pack is owned', returns: '`{ hasPremiumPack }`' },
  'GET /api/users/purchases': { summary: 'Purchases of the user', returns: 'Array of purchases, newest first', query: { limit: 'Optional recent purchase count, from 1 to 100' } },

  'GET /api/subscriptions/plans': { summary: 'Plans on sale', returns: 'Array of plans' },
  'GET /api/subscriptions/user-subscriptions': { summary: 'Subscriptions that currently give access', query: { includeManageable: 'Set to true to include outstanding subscriptions even after access ends' }, returns: 'Array of subscriptions, each with `isEntitled`' },
  'GET /api/subscriptions/{subscriptionId}': { summary: 'One own subscription', returns: 'The subscription with `isEntitled`' },
  'POST /api/subscriptions/create-stripe-subscription': { summary: 'Subscribe, change the plan or take back a cancellation', status: 201, returns: '`{ subscription, subscriptionAction, … }`', errors: PAYMENT_ERRORS },
  'POST /api/subscriptions/cancel-subscription': { summary: 'Cancel at the end of the paid period', returns: 'The subscription with `isEntitled`' },
  'POST /api/subscriptions/accept-iap-offer': { summary: 'Accept the displayed native offer before opening the store dialog', status: 201, returns: '`{ attemptId }`. Pass this as the Apple app account token or the Play obfuscated profile identifier', errors: { 409: '`OFFER_CHANGED`. Refresh the offer and ask the customer to confirm again.', 503: 'New checkout is paused or single-quantity checkout could not be verified for the Google Play product' } },
  'POST /api/subscriptions/sync-iap-subscriptions': { summary: 'Check App Store and Google Play purchases. Each succeeds or fails alone', returns: '`{ subscriptions, iapSync: { appleTransactionIds, googlePurchaseTokens, failures } }`. Finish only the listed purchases in the store' },
  'GET /api/products': { summary: 'Products on sale', returns: 'Array of products' },
  'POST /api/products/purchase-with-stripe': { summary: 'Buy a product', status: 201, returns: '`{ purchase, paymentIntentClientSecret, paymentIntentStatus }`', errors: PAYMENT_ERRORS },
  'POST /api/products/finalize-stripe-purchase': { summary: 'Finish a purchase after 3-D Secure', returns: '`{ purchase, paymentIntentStatus }`', errors: PAYMENT_ERRORS },
  'GET /api/payments/payment-methods': { summary: 'Saved cards', returns: 'Array of cards' },
  'GET /api/payments/invoices': { summary: 'Stripe invoices', returns: 'Array of invoices' },
  'POST /api/payments/create-setup-intent': { summary: 'Start saving a card with Stripe.js', returns: '`{ clientSecret, setupIntentId }`' },
  'POST /api/payments/add-payment-method': { summary: 'Save a card', status: 201, returns: 'The card' },
  'POST /api/payments/payment-methods/{paymentMethodId}/set-default': { summary: 'Use a card for future payments', returns: 'The card' },
  'DELETE /api/payments/payment-methods/{paymentMethodId}': { summary: 'Remove a card', status: 204, returns: 'Nothing' },

  'POST /api/webhooks/stripe': { summary: 'Stripe events', returns: '`{ received: true }`', body: 'Signed Stripe event', errors: WEBHOOK_ERRORS },
  'POST /api/webhooks/apple': { summary: 'App Store Server Notifications V2', returns: '`{ received: true }`', body: '`{ signedPayload }`', errors: WEBHOOK_ERRORS },
  'POST /api/webhooks/livekit': { summary: 'LiveKit room events', returns: '`{ received: true }`', body: 'Signed LiveKit event', errors: WEBHOOK_ERRORS },

  'PUT /api/settings/profile': { summary: 'Change name, bio or birthdate', returns: 'The user' },
  'POST /api/settings/email/request-update': { summary: 'Ask to change the e-mail address', returns: '`{ message, expiresAt }`', errors: PASSWORD_ERRORS },
  'POST /api/settings/email/verify-update': { summary: 'Confirm the new address in the app', returns: '`{ message, user }`' },
  'GET /api/settings/email/verify-update': { summary: 'Confirm the new address from the link in the mail', returns: 'A page for browsers, otherwise `{ success, message, email }`', query: { token: 'From the mail' }, errors: { 400: 'Unknown, used or expired link' } },
  'POST /api/settings/social/connect': { summary: 'Connect a Google, Apple or Facebook account', returns: '`{ message, user }`', errors: PASSWORD_ERRORS },
  'DELETE /api/settings/social/{provider}': { summary: 'Disconnect a social account', returns: '`{ message, user }`' },
  'DELETE /api/settings/account': { summary: 'Delete the account and stop Stripe billing', returns: '`{ message, activeStoreSubscriptions }`: only the customer can cancel store subscriptions', errors: PASSWORD_ERRORS },
  'GET /api/settings/privacy-policy': { summary: 'Privacy policy page', returns: 'An HTML page' },
  'GET /api/settings/terms-of-service': { summary: 'Terms of service page', returns: 'An HTML page' },
  'POST /api/settings/support': { summary: 'Send a support request', status: 201, returns: '`{ message, requestId }`' },
  'GET /api/settings/faqs': { summary: 'Frequently asked questions', returns: 'Array of questions' },

  'GET /api/chat/config': { summary: 'Chat provider, and the token for it', returns: 'The chat settings' },
  'GET /api/chat/rooms': { summary: 'Rooms of the user', returns: 'Array of rooms' },
  'GET /api/chat/rooms/default': { summary: 'The room with the default contact, or the default contact’s most recently updated direct room', returns: 'The room' },
  'POST /api/chat/rooms': { summary: 'Open the direct room with a user', status: 201, returns: 'The room' },
  'GET /api/chat/rooms/{roomId}/messages': { summary: 'Messages of a room', returns: 'Array of messages', query: { after: 'Only messages after this time (ISO 8601)', afterId: 'ID of the last message at the after timestamp, for paging through ties', limit: 'How many at most', readIds: 'Fetch read status for up to 100 comma-separated IDs from your sent messages, without pagination parameters' } },
  'POST /api/chat/rooms/{roomId}/messages': { summary: 'Send a message', status: 201, returns: 'The message' },
  'POST /api/chat/rooms/{roomId}/read': { summary: 'Mark a room as read', returns: 'The result' },

  'GET /api/calls/config': { summary: 'Whether calls are available', returns: '`{ enabled, provider, pollIntervalMs, supportsAudio, supportsVideo, livekit }`' },
  'GET /api/calls/busy-status': { summary: 'Whether a user is in a call', returns: '`{ userId, busy }`', query: { participantId: 'Another user. The caller when left out' } },
  'GET /api/calls/incoming': { summary: 'Calls that are ringing', returns: 'Array of calls' },
  'GET /api/calls/{callId}': { summary: 'One own call', returns: CALL },
  'POST /api/calls': { summary: 'Call somebody', status: 201, returns: `${CALL}, with the token to join` },
  'POST /api/calls/{callId}/accept': { summary: 'Accept a call', returns: `${CALL}, with the token to join` },
  'POST /api/calls/{callId}/decline': { summary: 'Decline a call', returns: CALL },
  'POST /api/calls/{callId}/miss': { summary: 'Report a call as missed', returns: CALL },
  'POST /api/calls/{callId}/end': { summary: 'End a call', returns: CALL },
};
