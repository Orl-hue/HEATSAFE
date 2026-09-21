# Security hardening and release gates

This is an engineering hardening pass, not a 10/10 guarantee, penetration-test certificate, or Tagum City CDRRMO approval. No live credentials were rotated, MFA enrolled, public hosting provisioned, or real sensor readings submitted by this work.

## Implemented in this pass

- Login: existing IP limit plus a separate durable limit of 5 attempts per account per 15 minutes. Password changes use a separate durable 5-attempt limit. Success also consumes a slot; this deliberately favors a simple bounded policy. Generic nonexistent/disabled-account responses perform password derivation as well. All limits require operational monitoring; distributed denial of service is not solved by application throttling.
- `DATA_DIR/auth-limits.json` stores SHA-256 identifiers, counts and expiry times, not passwords or raw usernames. It is bounded and atomically replaced. Hashes are pseudonymous, not proof of anonymity. Unreadable/corrupt limit storage blocks affected authentication operations. A host administrator can still alter it. It is deliberately excluded from portable backups (restore is an administrator-controlled event); persist it across routine restarts on the same disk. Single process only.
- Server-enforced 30-minute idle timeout and existing 12-hour absolute lifetime. Random per-login IDs are held in bounded process memory, so a server restart invalidates old sessions. Only the same-origin authenticated activity endpoint renews the idle lease; telemetry/dashboard polling does not. The browser renews at most once per minute while the user interacts and shows sign-in when the lease expires. It does not claim to prove a human is present; an attacker holding a valid cookie can send activity too. Server-side expiry is authoritative.
- Automatic expiry clears the protected UI without relying on logout succeeding or revoking other sessions. Manual logout still confirms and revokes all sessions for the account. Unsaved edits may be lost on timeout. Always-on displays require a separately approved, restricted display design, not fabricated keepalive input.
- Production node credentials are unique, hash-stored and node-bound on both ingestion routes. Shared sensor keys are now development-only. Device credential possession is still the trust boundary: a compromised node can falsify its own readings. Replay protection, hardware key protection and fleet provisioning remain future work.
- Empty installations require an explicit password rather than a documented default. Existing accounts are untouched; inspect/reset any legacy weak accounts before deployment.
- Explicit HTTP header/request timeouts and header-count limits; bounded current-password input; generic password-update failure response; environment variants and limiter files excluded from Git/container uploads.

## Production migration (requires operator action)

1. Revoke any previously exposed SMTP app password in its provider account. Create a replacement privately and update the hosting secret. Do not paste it into chat, screenshots or source control. This repository cannot revoke a Google credential for you.
2. Configure `NODE_ENV=production`, a private persistent `DATA_DIR`, administrator bootstrap credentials, and a separate random `SESSION_SECRET` of at least 32 characters. Existing users are not changed by editing bootstrap variables.
3. Generate an independent random 32-byte key for each actual device using a trusted password/secret manager. Put the original key in that device's `SENSOR_API_KEY` and match its `NODE_ID`. Compute the key's SHA-256 hash locally without pasting the secret into terminal history. Configure the server environment as `SENSOR_KEY_HASHES='{"ACTUAL-NODE-ID":"<64 lowercase hex hash>"}'`. The angle-bracket value is documentation only, not valid configuration. Do not reuse session, backup or legacy shared keys. A hash is not the device credential. Existing firmware uses the same header; it does not need a new protocol.
4. Production now refuses to start with only the old shared `SENSOR_API_KEY`. Register every real node before switching. For rotation, coordinate the device's new key with its new server hash; restart the process after environment changes. Registry mode never falls back to the shared key. No real keys have been provisioned by this pass.
5. Terminate HTTPS at a trusted reverse proxy and keep the application's HTTP port private. Set `TRUST_PROXY=1` only when the proxy replaces attacker-supplied forwarding headers. Validate certificate renewal, firewall behavior, secure cookies and HTTP-to-HTTPS redirects on the actual host.
6. Configure a separate `BACKUP_KEY`, protected backup destination and off-host copies. Test restoration and key recovery. Local file encryption/OS permissions, OneDrive syncing policy and retention require owner review; the app does not encrypt all live JSON records.
7. Restart the backend to activate new server logic (existing sessions will require sign-in), then refresh the browser. Do not start a second writer on the same `DATA_DIR`. The browser build alone does not upgrade a running Node process.

## Still required before public government operation

- Administrator MFA with verified enrollment, recovery and privileged-action reauthentication. An authenticator app or an approved organizational identity provider must be selected; no mandatory MFA is enabled in this pass.
- Secure production secret provisioning, SMTP credential rotation and node enrollment; actual HTTPS/proxy/container deployment testing.
- Protected external audit collection, failed-login/abuse alerting, tested off-server backup restoration, host patching, disk protection and access reviews.
- Per-device replay/freshness defense, hardware/security testing and a safe compromised-node response procedure.
- Independent penetration testing and documented city ICT/CDRRMO acceptance. Passing software tests or a dependency audit is not evidence of resistance to every attack.

## References

Authentication throttling and MFA direction: [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

Idle and absolute expiry must be enforced on the server: [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Exposed-secret revocation and lifecycle management: [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).
