# files-api-v6 — Secrets and certificate management

Durable read grants depend on signing-key continuity, including existing links. Review the effect on earlier grants before rotation. The task's S3 permissions and short-lived presigned requests have separate lifetimes.

## Rotation and verification

ECS resolves configured Parameter Store or Secrets Manager references using the execution role at task launch. The task role governs AWS requests made by application code. Review the binding and custodian of each value before rotation. A replacement task resolves launch-time secret bindings. Stage compatible key or CA overlap where the protocol supports it, deploy through the normal workflow, verify the affected dependency and only then retire the old version.

For TLS, identify the termination point for each affected connection. Record the certificate identifier, expiry, issuer or CA version and renewal owner. Validate a fresh handshake after rotation. Keep private keys, parameter values and connection strings in their managed stores.

Attach the approved rotation record, UTC change time and post-change verification to the restricted audit case. The rotation interval and next due date require the custodian’s current record.

## References and evidence

- [scripts/release.py](../scripts/release.py)
- [src/auth.ts](../src/auth.ts)
- [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py)
