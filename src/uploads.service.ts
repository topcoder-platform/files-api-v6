import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { JwtUser } from './auth';
import { UploadControls } from './upload-controls';
import { ForumAttachmentScans, ForumScanStatus } from './forum-scans';
import {
  INLINE_FORUM_IMAGE_TYPES,
  MAX_SUPPORT_ATTACHMENT_BYTES,
  validateForumFile,
  validateSupportFile,
} from './support-files';
import { CreateUploadDto, SignUploadDto, UploadPurpose } from './uploads.dto';

export const UPLOAD_PART_SIZE = 10 * 1024 * 1024;
interface UploadGrant {
  purpose: UploadPurpose;
  bucket: string;
  key: string;
  filename: string;
  contentType: string;
  size: number;
  userId: string;
  expires: number;
}

/**
 * Purposes whose files are served through download handles only after an
 * av-scanner-v6 verdict. New uploads land in the scan DMZ bucket and are moved
 * to its clean or quarantine bucket under the same key (VAPT 7.5, PM-6899).
 * Files uploaded before scanning (in the shared attachment bucket) are scanned
 * on first access. Submissions use their own scan pipeline; project and
 * showcase files are not served through download handles.
 */
export const SCANNED_PURPOSES: ReadonlySet<UploadPurpose> =
  new Set<UploadPurpose>(['forum', 'cv', 'engagement', 'review', 'support']);

/** Server-owned destinations; the browser never chooses a bucket or an arbitrary key. */
const bucketVariables: Record<UploadPurpose, string> = {
  submission: 'SUBMISSION_DMZ_S3_BUCKET',
  // Unscanned uploads; av-scanner-v6 moves them to clean or quarantine. The
  // forum bucket trio is shared by every scanned purpose (see SCANNED_PURPOSES).
  cv: 'UPLOAD_FORUM_DMZ_BUCKET',
  engagement: 'UPLOAD_FORUM_DMZ_BUCKET',
  review: 'UPLOAD_FORUM_DMZ_BUCKET',
  support: 'UPLOAD_FORUM_DMZ_BUCKET',
  forum: 'UPLOAD_FORUM_DMZ_BUCKET',
  project: 'UPLOAD_PROJECT_BUCKET',
  showcase: 'UPLOAD_SHOWCASE_BUCKET',
};

@Injectable()
export class UploadsService {
  constructor(
    private readonly controls: UploadControls,
    private readonly scans: ForumAttachmentScans,
  ) {}
  private readonly s3 = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    // Multipart allocation must not be retried after an ambiguous response.
    maxAttempts: 1,
    // Uppy 6.0 supplies the request body in the browser. Do not sign the SDK's
    // automatically generated checksum for an empty server-side body.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  private configuration(name: string): string {
    const value = process.env[name];
    if (!value)
      throw new ServiceUnavailableException(`Uploads require ${name}.`);
    return value;
  }

  private member(user?: JwtUser): string {
    if (!user?.userId || user.isMachine)
      throw new UnauthorizedException('A member login is required.');
    return String(user.userId);
  }

  private mac(scope: string, payload: string): Buffer {
    return createHmac('sha256', this.configuration('UPLOAD_SIGNING_SECRET'))
      .update(`${scope}:${payload}`)
      .digest();
  }

  private encode(scope: string, grant: UploadGrant): string {
    const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
    return `${payload}.${this.mac(scope, payload).toString('base64url')}`;
  }

  private decode(scope: string, token: string): UploadGrant {
    try {
      if (token.length > 4096) throw new Error();
      const [payload, signature, extra] = token.split('.');
      if (!payload || !signature || extra) throw new Error();
      const expected = this.mac(scope, payload);
      const received = Buffer.from(signature, 'base64url');
      if (
        received.length !== expected.length ||
        !timingSafeEqual(received, expected)
      )
        throw new Error();
      return JSON.parse(
        Buffer.from(payload, 'base64url').toString(),
      ) as UploadGrant;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ForbiddenException('Invalid upload grant.');
    }
  }

  async create(input: CreateUploadDto, user: JwtUser) {
    const userId = this.member(user);
    const maxSize =
      (
        {
          cv: 8 * 1024 * 1024,
          forum: 25 * 1024 * 1024,
          support: MAX_SUPPORT_ATTACHMENT_BYTES,
        } as Partial<Record<UploadPurpose, number>>
      )[input.purpose] ?? 500 * 1024 * 1024;
    if (
      !Number.isInteger(input.size) ||
      input.size < 1 ||
      input.size > maxSize
    ) {
      throw new BadRequestException(
        `File must be between 1 and ${maxSize} bytes.`,
      );
    }
    if (input.purpose === 'submission' && !/\.zip$/i.test(input.filename)) {
      throw new BadRequestException('Submissions must be ZIP files.');
    }
    if (input.purpose === 'cv' && !/\.(pdf|docx)$/i.test(input.filename)) {
      throw new BadRequestException('CVs must be PDF or DOCX files.');
    }
    if (input.purpose === 'support') {
      validateSupportFile(input.filename, input.contentType);
    }
    if (input.purpose === 'forum') {
      validateForumFile(input.filename, input.contentType);
    }
    const variable = bucketVariables[input.purpose];
    if (!variable) throw new BadRequestException('Unsupported upload purpose.');
    const bucket = this.configuration(variable);
    const filename = input.filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    const context = input.contextId ? `${input.contextId}/` : '';
    const prefix =
      input.purpose === 'project'
        ? 'PROJECT_ATTACHMENTS'
        : input.purpose === 'showcase'
          ? 'project-showcase'
          : `uppy/${input.purpose}`;
    const key = `${prefix}/${context}${randomUUID()}/${filename}`;
    const grant: UploadGrant = {
      ...input,
      bucket,
      key,
      userId,
      expires: Date.now() + 24 * 60 * 60 * 1000,
    };
    const download =
      input.purpose === 'submission' || input.purpose === 'showcase'
        ? undefined
        : {
            token: randomBytes(24).toString('base64url'),
            grant: this.encode('download', grant),
          };
    await this.controls.reserve(
      userId,
      key,
      input.size,
      grant.expires,
      download,
    );
    const storageUrl = `https://s3.amazonaws.com/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
    // Submission URLs must remain S3 URLs for the existing virus-scan pipeline.
    // Other files use an unguessable, durable read capability like the former
    // CDN handles. Buckets remain private; each read gets a short-lived S3 URL.
    const url =
      input.purpose === 'submission'
        ? storageUrl
        : input.purpose === 'showcase'
          ? `${this.configuration('UPLOAD_SHOWCASE_CDN_URL').replace(/\/$/, '')}/${key}`
          : `${this.configuration('UPLOAD_PUBLIC_API_URL').replace(/\/$/, '')}/${download!.token}`;
    return {
      token: this.encode('upload', grant),
      key,
      bucket,
      url,
      storageUrl,
      partSize: UPLOAD_PART_SIZE,
    };
  }

  async sign(input: SignUploadDto, user: JwtUser): Promise<{ url: string }> {
    const userId = this.member(user);
    const grant = this.decode('upload', input.token);
    if (
      grant.userId !== userId ||
      grant.expires < Date.now() ||
      grant.key !== input.key
    ) {
      throw new ForbiddenException(
        'Upload grant does not authorize this request.',
      );
    }
    await this.controls.throttle(userId, 'sign');
    const state = await this.controls.state(grant.key);
    const base = { Bucket: grant.bucket, Key: grant.key };
    let command;
    if (!input.uploadId) {
      if (input.partNumber !== undefined)
        throw new BadRequestException('Unexpected part number.');
      if (input.method === 'PUT') {
        await this.controls.selectSingle(grant.key);
        command = new PutObjectCommand({
          ...base,
          ContentLength: grant.size,
          ContentType: grant.contentType,
        });
      } else if (input.method === 'POST') {
        if (state.mode && state.mode !== 'multipart')
          throw new ForbiddenException(
            'Upload session cannot change upload mode.',
          );
        // Uppy accepts a signed operation URL. Serve its expected S3 XML here
        // so replaying creation returns the same allocation, without client changes.
        return {
          url: `${this.configuration('UPLOAD_PUBLIC_API_URL').replace(/\/$/, '')}/multipart/${input.token}`,
        };
      } else throw new BadRequestException('Unsupported upload operation.');
    } else {
      if (state.mode !== 'multipart' || state.uploadId !== input.uploadId)
        throw new ForbiddenException(
          'Multipart upload does not belong to this session.',
        );
      const multipart = { ...base, UploadId: input.uploadId };
      if (input.method === 'PUT') {
        const part = input.partNumber;
        if (
          !part ||
          !Number.isInteger(part) ||
          part < 1 ||
          part > Math.ceil(grant.size / UPLOAD_PART_SIZE)
        ) {
          throw new BadRequestException('Invalid upload part.');
        }
        command = new UploadPartCommand({
          ...multipart,
          PartNumber: part,
          ContentLength: Math.min(
            UPLOAD_PART_SIZE,
            grant.size - (part - 1) * UPLOAD_PART_SIZE,
          ),
        });
      } else {
        if (input.partNumber !== undefined)
          throw new BadRequestException('Unexpected part number.');
        if (input.method === 'GET') command = new ListPartsCommand(multipart);
        else if (input.method === 'POST')
          command = new CompleteMultipartUploadCommand(multipart);
        else if (input.method === 'DELETE')
          command = new AbortMultipartUploadCommand(multipart);
        else throw new BadRequestException('Unsupported upload operation.');
      }
    }
    // Narrow the S3 command before signing: each SDK command has a distinct
    // middleware input/output type under strict TypeScript checking.
    const options = { expiresIn: 5 * 60 };
    if (command instanceof PutObjectCommand) {
      return { url: await getSignedUrl(this.s3, command, options) };
    }
    if (command instanceof UploadPartCommand) {
      return { url: await getSignedUrl(this.s3, command, options) };
    }
    if (command instanceof ListPartsCommand) {
      return { url: await getSignedUrl(this.s3, command, options) };
    }
    if (command instanceof CompleteMultipartUploadCommand) {
      return { url: await getSignedUrl(this.s3, command, options) };
    }
    return { url: await getSignedUrl(this.s3, command, options) };
  }

  async createMultipart(token: string): Promise<string> {
    const grant = this.decode('upload', token);
    if (grant.expires < Date.now())
      throw new ForbiddenException('Upload session expired.');
    await this.controls.throttle(grant.userId, 'multipart');
    let state = await this.controls.state(grant.key);
    if (state.mode && state.mode !== 'multipart')
      throw new ForbiddenException('Upload session cannot change upload mode.');
    if (!state.uploadId && (await this.controls.claimMultipart(grant.key))) {
      // Only the winning claimant can call S3. Never clear this claim on error:
      // a lost response cannot be allowed to allocate unbounded orphan uploads.
      const result = await this.s3.send(
        new CreateMultipartUploadCommand({
          Bucket: grant.bucket,
          Key: grant.key,
          ContentType: grant.contentType,
        }),
      );
      if (!result.UploadId)
        throw new ServiceUnavailableException(
          'Could not start multipart upload.',
        );
      try {
        await this.controls.saveMultipart(grant.key, result.UploadId);
      } catch (error) {
        await this.s3
          .send(
            new AbortMultipartUploadCommand({
              Bucket: grant.bucket,
              Key: grant.key,
              UploadId: result.UploadId,
            }),
          )
          .catch(() => undefined);
        throw error;
      }
      state = { mode: 'multipart', uploadId: result.UploadId };
    } else if (!state.uploadId) {
      state = await this.controls.state(grant.key);
    }
    if (!state.uploadId)
      throw new ServiceUnavailableException(
        'Multipart initialization is pending. Retry shortly or create a new session.',
      );
    const escape = (value: string) =>
      value.replace(
        /[&<>"']/g,
        (c) =>
          ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&apos;',
          })[c]!,
      );
    return `<InitiateMultipartUploadResult><Bucket>${escape(grant.bucket)}</Bucket><Key>${escape(grant.key)}</Key><UploadId>${escape(state.uploadId)}</UploadId></InitiateMultipartUploadResult>`;
  }

  /**
   * Submits a completed upload of a scanned purpose for malware scanning.
   * @param token upload grant returned by session creation.
   * @returns current verdict; `pending` until av-scanner-v6 moves the object.
   * @throws ConflictException when the S3 upload has not completed.
   */
  async scan(
    token: string,
    user: JwtUser,
  ): Promise<{ status: ForumScanStatus }> {
    const userId = this.member(user);
    const grant = this.decode('upload', token);
    if (grant.userId !== userId || !SCANNED_PURPOSES.has(grant.purpose))
      throw new ForbiddenException(
        'Upload grant does not authorize this request.',
      );
    await this.controls.throttle(userId, 'sign');
    try {
      return { status: await this.scans.status(grant) };
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new ConflictException('The upload has not completed.');
      throw error;
    }
  }

  private async readGrant(token: string): Promise<UploadGrant> {
    // Keep resolving previously saved, self-contained download grants.
    const grant = this.decode(
      'download',
      /^[A-Za-z0-9_-]{32}$/.test(token)
        ? await this.controls.resolveDownload(token)
        : token,
    );
    // No capability can expose a competition submission, including a DMZ ZIP.
    if (grant.purpose === 'submission')
      throw new ForbiddenException('Use submission download authorization.');
    return grant;
  }

  /**
   * Reports whether a download link is servable, so UIs can show scan progress.
   * Scanned purposes request their AV scan when none is outstanding; other
   * purposes are not scanned and are always `clean`.
   * @param token durable download handle or legacy self-contained grant.
   * @returns `unavailable` when the upload never completed.
   */
  async downloadStatus(
    token: string,
  ): Promise<{ status: ForumScanStatus | 'unavailable' }> {
    const grant = await this.readGrant(token);
    await this.controls.throttle(grant.key, 'status');
    if (!SCANNED_PURPOSES.has(grant.purpose)) return { status: 'clean' };
    try {
      return { status: await this.scans.status(grant) };
    } catch (error) {
      if (error instanceof NotFoundException) return { status: 'unavailable' };
      throw error;
    }
  }

  async download(token: string): Promise<string> {
    const grant = await this.readGrant(token);
    await this.controls.throttle(grant.key, 'download');
    if (grant.purpose === 'forum') {
      // Only scanned objects are served. Images render inline; everything else,
      // including PDFs that can carry script, downloads as an opaque attachment.
      const inline = INLINE_FORUM_IMAGE_TYPES.test(grant.contentType);
      return getSignedUrl(
        this.s3,
        new GetObjectCommand({
          Bucket: await this.scans.cleanLocation(grant),
          Key: grant.key,
          ResponseContentType: inline
            ? grant.contentType
            : 'application/octet-stream',
          ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(grant.filename)}`,
        }),
        { expiresIn: 300 },
      );
    }
    // Scanned purposes are served only from the clean bucket (409 while
    // scanning, 403 when quarantined); other purposes from their own bucket.
    const bucket = SCANNED_PURPOSES.has(grant.purpose)
      ? await this.scans.cleanLocation(grant)
      : grant.bucket;
    const inline = /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf)$/.test(
      grant.contentType,
    );
    const officeDocument =
      grant.contentType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: bucket,
        Key: grant.key,
        ResponseContentType:
          inline || officeDocument
            ? grant.contentType
            : 'application/octet-stream',
        ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(grant.filename)}`,
      }),
      { expiresIn: 300 },
    );
  }
}
