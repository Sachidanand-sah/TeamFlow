# 0010. Password reset by email, and password-manager support

- Status: accepted
- Date: 2026-12-20

## Context

Users who forget their password had no way back into their account. We also want
browsers' password managers to save TeamFlow credentials reliably, which reduces
forgotten passwords in the first place.

A reset flow is a classic account-takeover target. Requirements:

- It must not reveal whether an email address has an account (user enumeration).
- A link must be single-use, short-lived, and useless if the database leaks.
- It must not become a way to flood someone's inbox.
- After a reset, anyone else who was signed in (possibly the reason for the reset)
  must be signed out.

## Decision

**Two endpoints, both public and rate limited (5/min per IP):**

- `POST /auth/forgot-password { email }` always answers `202` with no body. It only
  enqueues a job on the `auth-email` BullMQ queue, without looking the account up,
  so the request does the same work, in the same time, for every address.
- `POST /auth/reset-password { token, password }` answers `204`, or `400` with one
  generic message for unknown, used and expired tokens.

**The worker** looks the user up, creates the token and sends the email. Unknown
addresses are dropped silently. At most one email per account per minute (retries
after an SMTP failure bypass this, otherwise the retry would be blocked by its own
first attempt). Jobs are removed from Redis on completion because they hold an
email address.

**Tokens** are 32 random bytes (base64url). Only the SHA-256 hash is stored in
`password_reset_tokens`, same reasoning as refresh tokens (ADR 0002): a 256-bit
random value can't be brute-forced, so a fast hash is enough to make a leaked table
useless. A token is valid for 30 minutes (`PASSWORD_RESET_TTL_MINUTES`) and creating
a new one retires all older unused ones.

**The link** is `APP_URL/reset-password#token=…`. The token is in the URL fragment,
which browsers never send to servers, so it stays out of access logs and `Referer`
headers. The page reads it, then removes it from the address bar.

**Redeeming** happens in one transaction: compare-and-set `usedAt` (so two parallel
requests can't both succeed), store the new argon2id hash, retire other reset
tokens, and revoke every refresh token of the user. No session is started; the user
signs in with the new password.

**Password managers:** login and register forms use `autocomplete="username"` on the
email and `current-password` / `new-password` on the password, plus `name`
attributes. After a successful sign-in or registration the app calls
`navigator.credentials.store(new PasswordCredential(...))` where available
(Chromium), because single-page apps don't do the full-page navigation that browsers
use to detect a login. The browser still shows its own prompt; the password goes to
the browser's vault, never to `localStorage` or our API.

## Consequences

- Password reset depends on email delivery (Mailpit locally, Brevo in production).
  If Redis is down, `forgot-password` answers 503 after 3 seconds instead of hanging
  or silently dropping the request.
- The per-account cooldown means a second click within a minute sends nothing; the
  UI says "try again in a minute".
- Resetting signs the user out everywhere. Access tokens already issued stay valid
  until they expire (15 minutes), as with logout.
- Expired reset tokens are deleted by the existing maintenance job.
