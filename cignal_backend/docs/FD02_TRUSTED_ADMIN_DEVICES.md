# FD-02 — Optional admin trusted device (14 days)

## What is changed

- Only an admin may opt in after a **successful password + OTP** login.
- A random browser cookie is HttpOnly, Secure on production, SameSite=None in production, and never exposed to frontend JavaScript.
- The backend database stores only a SHA-256 hash of that random token and an absolute expiry (14 days).
- Subsequent logins always require the correct **admin password**; an active trusted cookie may replace OTP during the approved lifetime.
- The cookie rotates on successful trusted sign-in and does not extend the original 14-day expiry.
- The admin account must be active, unlocked, and retain an enabled authenticator method.
- Changing the admin password, recovering the account, or revoking sessions increments `admin_security.session_version`, invalidating existing trusted records immediately, even if still stored.
- Missing/invalid/expired/replayed cookie or missing table: **standard OTP remains required**.
- No new SMS provider or change to subscriber login.

## Explicit activation order

1. Back up the target database; verify the backup is readable, and document a restore drill on a non-production instance.
2. Install the source files. This **does not** migrate a database or enable trusted login.
3. Review the MySQL/PostgreSQL additive migration, test it on a staging/local database first.
4. For approved local MySQL dev only, from `cignal_backend` run:
   - `node scripts/fd02TrustedDevicesMigration.cjs --check` (read-only; reports NOT INSTALLED before migration)
   - `node scripts/fd02TrustedDevicesMigration.cjs --apply --target=development --backup-confirmed --approve-ddl` **ONLY AFTER THE BACKUP EXISTS**
   - `node scripts/fd02TrustedDevicesMigration.cjs --check`
5. Set `ADMIN_TRUSTED_DEVICES_ENABLED=true` **in the appropriate environment** after migration and testing; restart the backend.
6. Verify: login with password+OTP, select optional trust, logout, login with password (no OTP), wrong password rejected, different browser requires OTP, revoke sessions/password change invalidates trust, delete/expire record requires OTP, and invalid/absent cookie requires OTP. Never test using actual production secrets in logs.
7. Review audit logs, retention and operational readiness before production enablement.

## Cross-site cookie limitation

The frontend and backend can be deployed to different sites (e.g. Vercel and Render). Browsers blocking third-party cookies may refuse the trusted-device cookie. The login will **safely continue with OTP**. For reliable trust across browsers, use a reviewed same-site domain arrangement and HTTPS. CORS must explicitly permit credentials for only configured origins. Never use localStorage for this secret.

## Risk and limitation

A trusted cookie is effectively an alternate second factor on that browser. A stolen cookie combined with the password would permit a login; do not trust shared devices. Cookie theft, server compromises, browser policies and secure backups remain operational considerations. Regression/unit tests alone do not establish live authentication acceptance.
