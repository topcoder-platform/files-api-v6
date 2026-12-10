# files-api-v6 — Logging and monitoring

The application exposes `/v6/uploads/files/health`. The handler returns process health. Verify DynamoDB and S3 outcomes separately.

Separate HTTP 429 quota rejections, 503 counter-store errors and S3 authorization failures. Record operation and status only. A full attachment URL is a bearer capability.

## Locating and preserving evidence

In ECS, select the running revision and its application container. Resolve the log driver and destination from that revision. For awslogs, use the configured CloudWatch log group and the affected task’s stream. Compare UTC events with task replacement and the start of the release.

Capture a narrow UTC interval, revision, status trend and redacted event reference. Confirm alarm routing, thresholds and log retention against the active production configuration when supplying audit evidence.

## References and evidence

- [src/uploads.controller.ts](../src/uploads.controller.ts)
- [src/uploads.service.ts](../src/uploads.service.ts) · [src/upload-controls.ts](../src/upload-controls.ts)
- [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py)
