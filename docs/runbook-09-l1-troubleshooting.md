# files-api-v6 — L1 troubleshooting guide

## Initial triage

1. Record the UTC onset, affected operation, observed status and scope of impact. Identify the last successful request or event without collecting its payload.
2. Compare desired and running ECS task counts, deployment events and the latest task probe for `/v6/uploads/files/health`. Determine whether the first failure coincided with a new task revision.
3. Separate HTTP 429 quota rejections, 503 counter-store errors and S3 authorization failures. Record operation and status only. A full attachment URL is a bearer capability.

## Previously working attachment link fails

Lost DynamoDB download records can strand intact S3 objects. Distinguish a quota rejection, a missing handle and an expired S3 URL without recording the capability.

If the affected state remains ambiguous, escalate to the service on-call with the revision, time window, correlation reference and dependency observations. Route suspected disclosure or incorrect authorization to Security through the restricted incident channel. Leave write retries, replay and rollback with the incident owner.

## Read-only ECS triage

With the production account and region selected, obtain the cluster and service from the linked target. This query returns rollout counts without fetching task environment values.

```bash
aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
  --query 'services[].{desired:desiredCount,running:runningCount,pending:pendingCount,deployments:deployments[].[status,rolloutState,runningCount,desiredCount]}'
```

A healthy primary deployment with continuing business failures directs the investigation to the request or consumer path. Repeated task starts or a failed rollout directs it to the service events, stopped reason and application log stream.

## References and evidence

- [src/uploads.controller.ts](../src/uploads.controller.ts)
- [src/uploads.service.ts](../src/uploads.service.ts) · [src/upload-controls.ts](../src/upload-controls.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [Logging and monitoring](runbook-08-logging-monitoring.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py)
