# files-api-v6 — Known risks and security exceptions

## Operational risk

Lost DynamoDB download records can strand intact S3 objects. Distinguish a quota rejection, a missing handle and an expired S3 URL without recording the capability.

## Exception status

The source documents a temporary verified-email claim compatibility pin. The verifier still applies signature, issuer, audience, expiry and member identity checks. Closure requires the issuer rollout, handling of existing sessions and restoration of the enforcing verifier and regression tests.

The expected public documentation route was unavailable to an unauthenticated reader at review time. See the [API reference](runbook-05-api-reference.md) for the observed status and source contract.

## WAF IP allowlist exceptions

On 10 December 2026, a read-only review confirmed that a production regional AWS WAF web ACL contained an explicit IP-set Allow rule and had associations with load balancers and an API Gateway stage. The public API edge and regional web ACLs are distinct controls. To attribute an allowance to this service, trace the hostname, stage or listener to the associated ACL and review the effective rule conditions. Application authentication and authorization still apply.

For each approved allowance, record the business purpose, environment, restricted IP-set reference, service owner, approving authority, review or expiry date and removal criteria in the restricted change record. Review the rule association and sampled metrics when closing it. Keep address entries in the WAF configuration.

## Accountability

The service owner tracks mitigation and closure evidence. Security maintains any formal acceptance, affected environment and artifact, compensating control, review date and expiry. Confirm current status in that register for the audit period.

## References and evidence

- [src/uploads.service.ts](../src/uploads.service.ts) · [src/upload-controls.ts](../src/upload-controls.ts)
- [README.md](../README.md)
- [Vulnerability and patch management](runbook-12-vulnerability-patch-management.md)
- [Restricted WAF configuration and associations](https://us-east-1.console.aws.amazon.com/wafv2/homev2/web-acls?region=us-east-1)
