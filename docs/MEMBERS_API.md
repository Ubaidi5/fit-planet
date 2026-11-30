# Members app API (`/api/v1`)

JSON API for the members PWA (`KarachiSol/fit-planet-mobile-app`), and later its
Capacitor builds. The website keeps using server actions; both share `src/server/modules`.

Code: route handlers in `src/app/api/v1`, shared pieces in `src/server/api`.

## Conventions

- Every request needs `X-Requested-With: fitplanet-pwa`. Browser requests must come from an
  origin in `MEMBERS_APP_ORIGINS`; anything else gets `403` before any work is done.
- Protected endpoints take `Authorization: Bearer <accessToken>`.
- Responses are JSON with `Cache-Control: no-store` and an `X-Request-Id` (quote it in bug reports).
- Errors: `{ "error": { "code": "bad_credentials", "message": "..." } }`. Apps branch on
  `code`; `message` is English and safe to show.

## Auth

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/api/v1/auth/login` | `{ email, password }` | `{ accessToken, expiresIn }` + refresh cookie |
| POST | `/api/v1/auth/register` | `{ name, email, password, phone? }` | same as login |
| POST | `/api/v1/auth/refresh` | none (cookie) | new `{ accessToken, expiresIn }` + rotated cookie |
| POST | `/api/v1/auth/logout` | none (cookie) | `204`, cookie cleared |
| GET | `/api/v1/me` | none (bearer) | `{ user }` |

Error codes: `bad_request`, `invalid_input`, `bad_credentials`, `account_suspended`,
`email_taken`, `email_uses_other_sign_in`, `too_many_attempts`, `unauthorized`,
`token_invalid`, `session_missing`, `session_invalid`, `session_revoked`,
`origin_not_allowed`, `client_header_missing`, `server_error`.

## How sessions work

- **Access token**: HS256 JWT, 15 minutes, audience `fitplanet-members`. The app keeps it
  in memory only. Signed with `MEMBERS_API_JWT_SECRET`, or a key derived from `AUTH_SECRET`
  with HKDF so it can never be confused with a NextAuth token.
- **Refresh token**: `<sessionId>.<secret>` in an `HttpOnly; SameSite=Strict; Path=/api/v1/auth`
  cookie (`Secure` and `__Secure-` prefix in production). Only a SHA-256 of the secret is stored
  in `api_sessions`.
- **Rotation**: every refresh replaces the secret. The previous one is still accepted for
  30 seconds (two tabs refreshing at once). After that, a replayed old secret revokes the session
  (`session_revoked`): a copied token stops working for both the thief and the owner.
- **Lifetime**: 30 days sliding, 90 days maximum, then sign in again. Mongo's TTL index removes
  expired rows.
- **Kill switches**: suspension and "sign out other devices" (`sessionsValidFrom`) apply on the
  next request, because protected endpoints load the account each time.
- **Rate limits**: login 30 per IP and 10 per email per 10 minutes (same as the website),
  register 10 per IP per hour, refresh 120 per IP per 10 minutes, plus the global proxy limits.
- A wrong email takes as long as a wrong password (dummy bcrypt compare), so timing doesn't
  reveal which emails have accounts.

## Not yet

- Sign-up/login conversion events (`trackAuth`) aren't sent for app sign-ins yet; they rely on
  browser cookies of the website. Add a server-side conversion when the app gets analytics.
- Google / Facebook / email-link sign-in for the app.
- Native (Capacitor) refresh tokens: return the refresh token in the body for native clients only
  and store it in Keychain / Keystore.
