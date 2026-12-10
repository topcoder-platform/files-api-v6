# files-api-v6 — Authentication and authorization

## Trust decision

Session creation and signing require a member JWT. Multipart allocation uses an expiring upload capability. Possession of a durable read capability authorizes access to its file.

## Verification

For an authorized test identity, compare the requested operation, caller class and target resource with the policy in the linked implementation. Verify an allowed case and the corresponding denial in a controlled environment. Retain the policy revision and outcome. Omit credentials, raw claims and personal identifiers from audit evidence.

## References and evidence

- [src/auth.ts](../src/auth.ts) · [src/uploads.controller.ts](../src/uploads.controller.ts)
- [Data flow and classification](runbook-04-data-classification.md)
