# Sessions

How each application stays signed in, what that protects against, and what it does not.

| Client | Access token (1 hour) | Refresh token (14 days, renewed on use) |
|---|---|---|
| Web app | In memory of the tab | `HttpOnly` cookie `web_refresh_token`, path `/api/auth` |
| Admin panel | In memory of the tab | `HttpOnly` cookie `admin_refresh_token`, path `/api/admin/auth` |
| Flutter and React Native on iOS and Android | Platform secure storage | Platform secure storage |

Both cookies are `Secure` and `SameSite=Strict` in production. The web app also keeps the user's profile and a random session
number in `localStorage`, to show who is signed in and to tell other tabs. Neither gives access to anything.

## How the web app does it

- It sends `X-Session-Transport: cookie` when it signs in, refreshes and logs out. The API then puts the refresh token in the
  cookie and leaves it out of the answer. For mobile requests the API returns the refresh token in the response for secure storage.
- All tabs share the cookie, so refresh and logout name the user they mean. If the cookie belongs to somebody else, a refresh is
  refused and a logout leaves it alone.
- A logout that cannot reach the API is repeated when there is a connection again.

**The web app and the API must be on the same site**, such as `app.example.com` and `api.example.com`. On unrelated domains the
browser does not send the cookie, and every reload signs the user out. If you cannot change the domains, let the host of the web
app forward `/api` to the API.

## Staff reauthentication

Set `ADMIN_SESSION_MAX_AGE_SECONDS` to a positive integer to require staff to sign in again after that many seconds.
For example, `43200` applies a 12-hour limit. The age starts at successful admin MFA verification and survives refresh.
The API enforces the limit for both staff access tokens and staff refresh cookies. Existing MFA sessions that predate
the timestamp require one sign-in when the policy is enabled. Deploy the same setting to every API instance before
enabling it. Leaving the setting unset preserves the existing rolling session lifetime. Role and account changes still
take effect on the next authenticated request.

## Threats

| Threat | Answer |
|---|---|
| A script injected into the page (XSS) reads the tokens and uses them elsewhere for weeks | It can no longer read the refresh token. It **can** still act as the user while the page is open, and read an access token that is valid for up to an hour. The Content-Security-Policy in the [web README](../apps/web/README.md#deploy-it) is the defence against the script itself |
| Another website makes the browser use the cookie (CSRF) | `SameSite=Strict`, a header that needs CORS permission, and a CORS list with your two addresses. Everything outside `/api/auth` needs the access token, which no browser sends by itself |
| Another subdomain of yours is taken over | It counts as the same site and can set cookies, but it does not get the CORS permission. A session it plants belongs to another user than the web app expects, and is refused |
| Somebody copies the refresh token from the device | It works until the user logs out or changes the password. Reuse is not detected |
| Two people use one browser | Logout ends the session on the server and removes the cookie; a second account never gets the tokens of the first |

## Why not something else

- **Tokens in `localStorage`**: any injected script could take a session away for good.
- **Cookies for all requests, no access token:** every changing route would need CSRF protection, and the API two ways to
  authenticate. Little is gained, because an injected script can send requests either way.
- **A backend for the frontend:** the web app is static files today. It would need a server, only to hold the same cookie.
- **Sessions in the database, with rotation and reuse detection:** the next useful step. It allows a list of devices and logging out one
  of them. It needs a table and care with parallel tabs and lost answers, and all authenticated clients would use it. Price today: logging
  out ends all sessions of the user.
- **`SameSite=None` for unrelated domains:** browsers block such cookies more and more, and CSRF protection would rest on CORS alone.

The mobile app in a browser (Flutter web) has no secure storage: its tokens are encrypted, but the key lies next to them. Use the
web app for browsers.
