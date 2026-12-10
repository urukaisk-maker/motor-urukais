# Security notes and MVP limits

This project is an educational MVP, not a hardened multi-tenant automation service. Do not expose it to untrusted users or the public internet without additional review.

## Outbound HTTP / SSRF

The runtime accepts only credential-free HTTP(S) URLs, blocks localhost and common private/reserved address ranges after DNS resolution, disallows redirects, applies a 10-second timeout, and returns bounded error text. This is a defense-in-depth baseline, not a complete SSRF guarantee: DNS can change between validation and connection (DNS rebinding), and the current URL editor has no host allowlist. Production deployments should pin resolved addresses in the connection layer, enforce network egress policy outside the process, and preferably allowlist destinations. Do not run this service where workers can reach cloud metadata, control planes, or internal admin services.

## Secrets and authentication

The MVP has no user authentication, tenant isolation, credential vault, or encrypted secret storage. Do not put secrets in flow JSON, node output, request bodies, logs, or examples. Add authenticated authorization before exposing webhook management or execution history. If stored credentials are added, encrypt them with a key managed outside PostgreSQL (for example a cloud KMS or injected secret), redact them from logs/results, and define key rotation.

## Duplicate side effects and retries

The queue is configured for one attempt. HTTP nodes may still be delivered more than once if a client repeats a webhook call or a worker loses its acknowledgement after the external side effect. Flux cannot guarantee exactly-once effects. Use an idempotency key supported by the destination, and treat each run ID as an audit identifier. Manual retry is available only for failed runs and creates a new execution from the original saved flow/payload; it may repeat external side effects. Use this operation deliberately.

## Other operational safeguards

- Restrict `CORS_ORIGIN` in shared deployments; host development intentionally permits local preview origins.
- Add webhook authentication/signatures, request-size and per-flow rate limits, tenant quotas, audit logs and retention limits before production use.
- Treat Redis and PostgreSQL as trusted private services; use TLS/authentication and managed secrets in hosted deployments.
- Code execution, branching, subflows, arbitrary headers, and credential management are out of MVP scope.
