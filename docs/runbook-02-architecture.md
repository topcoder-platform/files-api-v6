# files-api-v6 — Architecture diagram

Issues upload grants and durable attachment links. The browser transfers object bytes directly to S3 after the API authorizes a destination and reserves capacity.

```mermaid
flowchart LR
    inputNode["Uppy clients"] -->|"HTTPS"| serviceNode["files-api-v6 on ECS"]
    serviceNode -->|"reserve quota and persist download handles"| dep0["DynamoDB"]
    serviceNode -->|"allocate multipart uploads and sign object operations"| dep1["S3"]
    inputNode -->|"Presigned upload or download"| dep1
```

CircleCI promotes the scanned image digest to the existing ECS service. The protected deployment configuration resolves the target.

## References and evidence

- [src/uploads.service.ts](../src/uploads.service.ts) · [src/upload-controls.ts](../src/upload-controls.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [Production target selection](https://github.com/topcoder-platform/files-api-v6/blob/5e70aefdaed4693c0edd49f1a62a7ae3da31094a/scripts/release.py)
