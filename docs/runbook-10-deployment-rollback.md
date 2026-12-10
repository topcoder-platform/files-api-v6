# files-api-v6 — Deployment and rollback

## Production promotion

1. Review the code and configuration promoted to master. Record the currently healthy task revision and image digest before promotion. Release approval in CircleCI occurs at approve-prod before deploy-prod.
2. The production workflow builds the candidate and the deployment identity uses repository-bound OIDC. The deployer evaluates the candidate image and promotes the approved digest to ECS.
3. Follow service events to steady state. Compare the running image digest with the approved candidate, verify the task probe and exercise a representative read or worker outcome.

## Rollback decision and verification

If the rollout fails, inspect ECS deployment events and circuit-breaker status. Confirm which revision is actually serving. If operator action is required, the release owner can restore the last healthy compatible task revision through the approved ECS release process. Recheck task health, digest and the affected business operation.

A task rollback changes executable code. Evaluate schema compatibility, secret versions and external side effects before rolling back a release that has already processed writes or events.

## References and evidence

- [Production workflow](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/.circleci/config.yml) · [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py) · [Production deployment job](https://app.circleci.com/workflow/0534762c-07af-4ed8-9689-37e34dc4f17d/job/e65ae175-01d2-4d54-954e-2ae0490b1ec7) · [Merged production PR](https://github.com/topcoder-platform/files-api-v6/pull/15)
- [scripts/release.py](../scripts/release.py)
- [src/uploads.controller.ts](../src/uploads.controller.ts)
