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

## Audit evidence outstanding

An approved recovery time objective (RTO), recovery point objective (RPO), retention settings and a dated restore exercise are needed to assess this procedure. Link the service owner’s approved objectives and the latest recovery receipt in the restricted audit record. An image deployment or passing health check alone cannot establish data recoverability.

## References and evidence

- [src/upload-controls.ts](../src/upload-controls.ts) · [src/uploads.service.ts](../src/uploads.service.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
