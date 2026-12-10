# files-api-v6 — Service overview

Issues upload grants and durable attachment links. The browser transfers object bytes directly to S3 after the API authorizes a destination and reserves capacity.

CircleCI promotes the scanned image digest to the existing ECS service. The protected deployment configuration resolves the target.

Reviewed against [`develop@fd950561`](https://github.com/topcoder-platform/files-api-v6/tree/fd9505612f732664f85afe70431788430aa2ca50) and [`master@5e70aefd`](https://github.com/topcoder-platform/files-api-v6/tree/5e70aefdaed4693c0edd49f1a62a7ae3da31094a) on 10 December 2026. The release job identifies the artifact deployed for a particular run.

## Runbook

- [Architecture diagram](runbook-02-architecture.md)
- [Service flow](runbook-03-service-flow.md)
- [Data flow and classification](runbook-04-data-classification.md)
- [API and Swagger reference](runbook-05-api-reference.md)
- [Authentication and authorization](runbook-06-authentication-authorization.md)
- [Secrets and certificate management](runbook-07-secrets-certificates.md)
- [Logging and monitoring](runbook-08-logging-monitoring.md)
- [L1 troubleshooting guide](runbook-09-l1-troubleshooting.md)
- [Deployment and rollback](runbook-10-deployment-rollback.md)
- [Backup, recovery and disaster recovery](runbook-11-backup-recovery-dr.md)
- [Vulnerability and patch management](runbook-12-vulnerability-patch-management.md)
- [Known risks and security exceptions](runbook-13-risks-exceptions.md)

## References and evidence

- [README.md](../README.md) · [Dockerfile](../Dockerfile)
- [Production workflow](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/.circleci/config.yml) · [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py) · [Production deployment job](https://app.circleci.com/workflow/0534762c-07af-4ed8-9689-37e34dc4f17d/job/e65ae175-01d2-4d54-954e-2ae0490b1ec7) · [Merged production PR](https://github.com/topcoder-platform/files-api-v6/pull/15)
