# files-api-v6 — Service flow

## Processing sequence

1. Validate the member, purpose, media type and size. Reserve capacity atomically and bind the grant to a server-selected destination.
2. The client uses short-lived signed S3 requests. A durable attachment handle later resolves through DynamoDB to a short-lived read URL.

## Failure at the boundary

Lost DynamoDB download records can strand intact S3 objects. Distinguish a quota rejection, a missing handle and an expired S3 URL without recording the capability.

Separate HTTP 429 quota rejections, 503 counter-store errors and S3 authorization failures. Record operation and status only. A full attachment URL is a bearer capability.

## References and evidence

- [src/uploads.service.ts](../src/uploads.service.ts) · [src/upload-controls.ts](../src/upload-controls.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [L1 troubleshooting guide](runbook-09-l1-troubleshooting.md)
