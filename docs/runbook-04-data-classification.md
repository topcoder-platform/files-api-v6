# files-api-v6 — Data flow and classification

## Personally identifiable information (PII)

**Upload metadata.** The signing API processes the authenticated member ID, original filename, purpose, size and media type. A filename can disclose the applicant’s name. DynamoDB holds reservations and durable attachment-handle mappings. [uploads.service.ts](../src/uploads.service.ts) · [upload-controls.ts](../src/upload-controls.ts)

**Document contents.** CVs, submissions and support attachments can contain names, postal addresses, phone numbers, email addresses and employment history. The browser transfers the bytes directly to private S3 storage. Protect both the object and any durable link or signed URL that permits its retrieval. Redact filenames and links when sharing diagnostics. [README.md](../README.md)

## Data in motion

Validate the member, purpose, media type and size. Reserve capacity atomically and bind the grant to a server-selected destination. The client uses short-lived signed S3 requests. A durable attachment handle later resolves through DynamoDB to a short-lived read URL.

| Boundary | Data or operation | Handling |
| --- | --- | --- |
| Business data | Submission and CV bytes, user identifiers, durable read handles and presigned URLs | Restricted files and bearer capabilities. |
| DynamoDB mappings and counters | Handle hashes, signed read grants and expiring reservations | Keep durable download records for the attachment lifetime. Apply quota TTL only to the appropriate records. |
| Browser and private S3 storage | Object bytes travel directly between browser and S3 | Treat durable links and presigned operations as bearer capabilities, including in incident attachments. |
| Diagnostic record | Time, operation, status and redacted correlation reference | Internal operational data. Restrict access to any identifier that can be joined back to a person. |
| Authentication boundary | Credentials, tokens and signed capabilities used by this workload | Restricted. Keep values out of URLs shared for support, exports and scan evidence. |

## Persistence and disclosure

Session creation and signing require a member JWT. Multipart allocation uses an expiring upload capability. Possession of a durable read capability authorizes access to its file.

Use the classifications above as engineering handling guidance. The data owner supplies the applicable retention period and deletion schedule for each production store and export.

## References and evidence

- [src/upload-controls.ts](../src/upload-controls.ts) · [src/uploads.service.ts](../src/uploads.service.ts) · [src/request-controls.ts](../src/request-controls.ts)
- [Architecture diagram](runbook-02-architecture.md)
- [Backup, recovery and disaster recovery](runbook-11-backup-recovery-dr.md)
