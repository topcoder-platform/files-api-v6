# Files API v6

Standalone authenticated S3 upload signing for Uppy 6.0, plus durable attachment downloads. DynamoDB provides shared upload reservations and request counters. The service never sends AWS credentials to browsers.

## HTTP contract

The base URL is `https://api.topcoder-dev.com/v6/uploads/files` in dev and `https://api.topcoder.com/v6/uploads/files` in production.

| Method | Path relative to base | Purpose |
| --- | --- | --- |
| GET | `/health` | Container and load-balancer health |
| POST | `/sessions` | Create a member-owned upload grant and server-selected S3 destination |
| POST | `/sign` | Sign Uppy's single-part or multipart S3 operation |
| POST | `/scans` | Submit a completed forum, CV, engagement, review, or Support upload for malware scanning and report its verdict |
| POST | `/multipart/:token` | Idempotently allocate a multipart upload using an upload capability |
| GET | `/:token` | Resolve a durable read capability to a short-lived S3 download URL |
| GET | `/:token/status` | Report a link's scan state (`clean`, `pending`, `infected`, `unavailable`) so UIs can show progress |

Forum attachments accept the Support filename-extension/MIME allowlist (documents, archives, text, and raster images); HTML, SVG, executables, extensionless names, and mismatched pairs are rejected. Session inputs are `purpose`, `filename`, `contentType`, `size`, and optional `contextId`. Supported purposes are `submission`, `cv`, `engagement`, `review`, `forum`, `project`, `showcase`, and `support`. ZIP submissions are limited to 500 MiB, PDF/DOCX CVs to 8 MiB, forum attachments to 25 MiB, Support attachments to 2 MiB, and other attachments to 500 MiB. Support preserves its filename-extension/MIME allowlist (documents, archives, text, and supported images); HTML, SVG, and mismatched extension/MIME pairs are rejected before quota is reserved. Support files use the scan DMZ bucket under `uppy/support/` and durable Files API links. Existing Filestack links are unaffected. Multipart uploads use 10 MiB parts. Upload grants expire after 24 hours and presigned S3 operations after 5 minutes.

Session creation and signing require an authenticated member JWT using the shared Topcoder verifier. Multipart allocation uses the signed, expiring upload capability returned to that member and returns the S3 XML expected by Uppy. Machine tokens cannot create or sign uploads. The API chooses bucket/key destinations; a caller cannot request arbitrary reads, writes, or deletes. Submission URLs remain canonical S3 URLs for the existing submission scan pipeline. Showcase files retain their signed-CDN flow. Other download capabilities allow anyone holding the link to read that file, matching the previous attachment-link behavior; keep these links private when the containing resource is private.

New attachment URLs contain a fixed 32-character random handle instead of encoded upload metadata, keeping links compact in Markdown editors and forum emails. The existing DynamoDB table stores the signed read grant under a hash of that handle, atomically with the upload reservation. These `download:` records have no TTL and must be retained for the lifetime of the attachments; do not clear the table as a disposable quota cache. Previously saved long download URLs continue to resolve without a handle lookup.

## Forum attachment malware scanning

Forum, CV, engagement, review, and Support uploads follow the submission AV pipeline (VAPT 7.5, PM-6899). They land in the unscanned `UPLOAD_FORUM_DMZ_BUCKET` under `uppy/<purpose>/`; the forum bucket trio is shared by every scanned purpose. After an upload completes, the uploader calls `POST /scans` with its upload `token` (owner only). The service HEADs the object and publishes one `avscan.action.scan` event through Bus API:

```json
{
  "topic": "avscan.action.scan",
  "originator": "files-api-v6",
  "mime-type": "application/json",
  "payload": {
    "purpose": "forum",
    "url": "https://s3.amazonaws.com/<forum-dmz>/uppy/forum/<context>/<uuid>/<file>",
    "fileName": "uppy/forum/<context>/<uuid>/<file>",
    "originalFileName": "<file>",
    "moveFile": true,
    "cleanDestinationBucket": "<forum-clean>",
    "quarantineDestinationBucket": "<forum-quarantine>",
    "callbackOption": "no-callback"
  }
}
```

av-scanner-v6 moves the object to the clean or quarantine bucket under the same key, so the object's location is the verdict and no callback consumer is required. When `FORUM_SCAN_CALLBACK_TOPIC` is set (recommended: `forum.attachment.scan.complete`), the scanner also publishes its standard result envelope to that topic for auditing or alerting.

`GET /:token/status` returns the verdict without signing a read; it also requests a scan when none is outstanding, and it is throttled on its own per-file counter (`UPLOAD_MAX_DOWNLOADS_PER_MINUTE`). Project links are not scanned and always report `clean`. `GET /:token` serves files of scanned purposes only from the clean bucket. While scanning it returns HTTP 409 with `Retry-After`. A quarantined file returns HTTP 403. Raster images (PNG, JPEG, GIF, WebP) render inline; every other forum file, PDFs included, downloads as `application/octet-stream` with `Content-Disposition: attachment`. Non-forum files keep their existing inline rules (raster images and PDFs inline, DOCX with its MIME type, everything else as an attachment). Reads also request a scan when none is outstanding, so files that predate scanning (forum attachments, CVs, and other attachments in the shared attachment bucket) are scanned on first access and served from the clean bucket afterwards. A DynamoDB `scan:` claim ensures one request is published per object, and it is re-published after 15 minutes if no verdict appears.

Provision these resources before deploying; startup fails closed without them:

- Three private buckets per environment, for example `topcoder-<env>-forum-attachments-dmz`, `-clean`, and `-quarantine`, with the existing browser-upload CORS rule on the DMZ bucket and a lifecycle rule expiring unscanned DMZ objects.
- av-scanner-v6: add the clean and quarantine buckets to `WHITELISTED_CLEAN_BUCKETS` / `WHITELISTED_QUARANTINE_BUCKETS`. If a callback topic is used, add it to `WHITELISTED_KAFKA_TOPICS` and create the topic. The scanner task role needs `s3:GetObject`/`s3:DeleteObject` on the DMZ bucket, `s3:GetObject` on the shared attachment bucket's `uppy/forum/*`, `uppy/cv/*`, `uppy/engagement/*`, `uppy/review/*`, and `uppy/support/*` prefixes (deleting legacy sources is best-effort), and `s3:PutObject` on the clean and quarantine buckets.
- files-api task role: `s3:PutObject` (signed uploads) on the DMZ bucket for every scanned purpose's `uppy/<purpose>/*` prefix; `s3:GetObject` and `s3:ListBucket` on the DMZ, clean, quarantine, and shared attachment buckets. ListBucket makes a missing key return 404 rather than 403.
- An M2M client allowed to publish `avscan.action.scan` through Bus API.

## Upload controls

Each environment reserves upload capacity atomically before issuing a grant. Defaults are 100 files and 5 GiB per member per UTC day, and 100 GiB plus 10,000 files across the service per UTC day. Reservations count failed or canceled uploads too; they are not refunded. The declared full file size is reserved, and signed content lengths and part numbers bound bytes written. Counters are shared across ECS tasks; an unavailable counter store fails closed with HTTP 503. Limits return HTTP 429 with `Retry-After`.

Each member can create 20 sessions per minute and make 300 signing requests per minute. Multipart allocation has a separate 300-per-minute member counter; each attachment download capability allows 300 resolutions per minute. An upload grant is bound to either single-part mode or one multipart upload ID. Replaying multipart creation returns the same ID; ambiguous allocation failures cannot create additional uploads. Grants issued before shared reservations were introduced must be recreated; existing attachment read links still work.

API Gateway route throttles and a bounded process request budget protect application work before body parsing and authentication. Infrastructure also removes abandoned multipart uploads after one day, restricted to upload prefixes. These controls bound new upload reservations, not total historical storage or all request costs. Already issued S3 URLs remain reusable until they expire; S3 traffic bypasses the API's request counters. Gateway throttling is best effort, and these limits do not guarantee availability during every denial-of-service attack.

## Runtime configuration

ECS injects runtime values from Parameter Store. The service's parameters live under `/config/files-api-v6/appvar/`. AWS secrets, environment deployment manifests, IAM policies, ECS/network definitions, and provisioning scripts must stay outside Git and Docker build contexts.

- `AUTH_SECRET`, `VALID_ISSUERS`, `JWT_AUDIENCE`, `AUTH0_AUDIENCE`: shared JWT settings. Runtime identity denylist settings are honored by the shared verifier.
- `SUBMISSION_DMZ_S3_BUCKET`: existing submission destination.
- `UPLOAD_ATTACHMENT_BUCKET`, `UPLOAD_PROJECT_BUCKET`, `UPLOAD_SHOWCASE_BUCKET`: existing attachment destinations. `UPLOAD_FORUM_BUCKET` is no longer read. Existing forum links still resolve, because each grant records its bucket.
- `UPLOAD_FORUM_DMZ_BUCKET`, `UPLOAD_FORUM_CLEAN_BUCKET`, `UPLOAD_FORUM_QUARANTINE_BUCKET`: upload, scanned, and infected destinations for every scanned purpose (forum, CV, engagement, review, Support). `UPLOAD_ATTACHMENT_BUCKET` is still read for files uploaded before scanning.
- `BUSAPI_URL`, `AUTH0_URL`, `AUTH0_M2M_AUDIENCE`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, optional `AUTH0_PROXY_SERVER_URL`: M2M Bus API publishing of scan requests.
- `AVSCAN_TOPIC` (`avscan.action.scan`), optional `FORUM_SCAN_CALLBACK_TOPIC`: scan request and result topics.
- `UPLOAD_SHOWCASE_CDN_URL`: canonical showcase media base.
- `UPLOAD_PUBLIC_API_URL`: this service's public base URL above.
- `UPLOAD_SIGNING_SECRET`: persistent random signing secret, at least 32 bytes. Preserve the previous upload service's secret when migrating; rotating it invalidates existing file links.
- `CORS_ORIGINS`: comma-separated browser origins.
- `UPLOAD_QUOTA_TABLE`: required shared DynamoDB table, partition key `pk` (string), TTL attribute `ttl`.
- `UPLOAD_MAX_FILES_PER_DAY` (100), `UPLOAD_MAX_BYTES_PER_DAY` (5368709120): member daily limits.
- `UPLOAD_MAX_GLOBAL_FILES_PER_DAY` (10000), `UPLOAD_MAX_GLOBAL_BYTES_PER_DAY` (107374182400): environment daily limits.
- `UPLOAD_MAX_SESSIONS_PER_MINUTE` (20), `UPLOAD_MAX_SIGN_REQUESTS_PER_MINUTE` (300), `UPLOAD_MAX_DOWNLOADS_PER_MINUTE` (300): shared request limits.
- `UPLOAD_REQUESTS_PER_SECOND` (50), `UPLOAD_REQUEST_BURST` (100): process request budget; health probes are exempt.
- `AWS_REGION` and optional `PORT` (default 3000).

Limits can be changed in Parameter Store without a code change; restart ECS tasks to load the new values.

The infrastructure migration rewrites legacy attachment URLs to this service and preserves their signing secret. Application routes contain only the new `/v6/uploads/files` contract. S3 buckets remain private, and browser upload origins require the existing S3 CORS rules.

## Development and deployment

Use Node 26.13.1, `npm ci`, `npm run lint`, `npm test`, and `npm run build`. Supply runtime settings through your local environment or a private Docker env file. Never commit real values.

The Nest runtime and test libraries use 12.6.3. Production builds run the TypeScript 7.0.2 compiler via the `@typescript/native` npm alias. Nest CLI, schematics and ESLint use the TypeScript 6 compatibility API. Local watch mode runs through the Nest CLI.

CircleCI builds/tests the image without AWS credentials. `develop` deploys to dev; `master` deploys to production after the standard approval job. Both use the pinned `tc-deploy-scripts` suite and repository/project/branch-bound OIDC. The ECS cluster, service, task family, container, and image repository are named `files-api-v6`.

Protected deployment contexts supply `FILES_DEPLOY_MANIFEST`; it is written only to a temporary file during deployment. No AWS-specific manifests are committed. Deploy roles can publish scanned images and update this service, but cannot provision infrastructure, read runtime secrets, or assume other roles. Runtime task/execution roles and infrastructure must be provisioned separately before enabling deployment.

### Temporary email-claim compatibility

The shared verifier is pinned to `v4.0.0-rc.2` (commit `58de37670180e183e8378c3d203df0112a0414f6`) until production token issuance includes the verified-email claim. Email verification claims are temporarily not enforced. Signature, issuer, audience, expiry, member identity, and configured identity denylists remain enforced. After token issuance is deployed and existing sessions are handled, restore the enforcing verifier revision (`c2df92b2227089909ab6e229df0ec6b658bb431a` or its reviewed successor), update the lockfile, and restore missing/false-claim rejection tests before deploying.

## Production technical and security runbook

[Service overview and runbook contents](docs/runbook-01-service-overview.md)
