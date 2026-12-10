# files-api-v6 — Backup, recovery and disaster recovery

## Recovery unit

Restore persistent download records, S3 objects and the signing-key versions required by existing links. Preserve the distinction between TTL counters and durable mappings. Resolve a designated test attachment end to end.

## Recovery-point selection and exercise

1. Check the DynamoDB recovery window and the S3 object backup or version inventory independently. Determine the latest point for which a retained download mapping, compatible signing material and object are all available.
2. Recover into an isolated target under the incident owner. Suppress production side effects and preserve the original resources during validation.
3. Record the newest reconciled transaction or event, elapsed recovery time and validation result. The incident owner authorizes cutover after data owners reconcile outstanding changes.

## Read-only recovery evidence

Confirm the earliest and latest restorable table times and the object version available at the selected point. Check each service bucket with its owner.

```bash
aws dynamodb describe-continuous-backups --table-name "$UPLOAD_TABLE" \
  --query 'ContinuousBackupsDescription.PointInTimeRecoveryDescription'
aws s3api get-bucket-versioning --bucket "$ATTACHMENT_BUCKET"
```

For a regional outage, the incident commander and data owners must verify recoverable copies, keys, identity settings and dependencies in the proposed recovery region before directing traffic there. Regional failover capability and achieved recovery times require a recorded exercise.

## Proposed recovery objectives

**RTO 4 hours. RPO 24 hours for durable file-to-handle mappings.** Measure the recovered mapping against the newest acknowledged handle that can resolve its matching object. Reconcile newer uploads separately. Object-storage recovery and signing-key availability are dependencies of this target.

These are engineering targets for owner review. A timed exercise is required to establish achieved recovery.

## Evidence reviewed

Read-only production inventory at 05:43 UTC on 10 December 2026. The production upload table had 28 completed regional AWS Backup recovery points. DynamoDB native point-in-time recovery was disabled. The newest completed copy was **created** on 09 December 2026 at 05:00 UTC. Its recovery point was older than the proposed 24-hour objective at the observation time. The table backup alone cannot restore S3 objects or the signing material. Test them together.

## Restore exercise and acceptance

Record the exercise date, cutoff, selected recovery point, elapsed recovery time, measured data loss, validation result and service-owner decision. The reviewed records did not establish a completed service-level restore exercise or an approved RTO or RPO. Retain the restore transcript and approval in the restricted audit case.

## References and evidence

- [src/upload-controls.ts](../src/upload-controls.ts) · [src/uploads.service.ts](../src/uploads.service.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Restricted AWS Backup recovery points and restore jobs](https://us-east-1.console.aws.amazon.com/backup/home?region=us-east-1)
- [Restricted DynamoDB backup configuration](https://us-east-1.console.aws.amazon.com/dynamodbv2/home?region=us-east-1)
