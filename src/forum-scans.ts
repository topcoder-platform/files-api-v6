import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Response } from 'express';
import { createBusApiClient, type BusApiClient } from 'tc-core-library-js';
import { UploadControls } from './upload-controls';

/** Upload metadata needed to locate and scan one attachment (forum, CV, …). */
export interface ForumScanTarget {
  bucket: string;
  key: string;
  filename: string;
  /** Upload purpose reported to the scanner; defaults to `forum`. */
  purpose?: string;
}

export type ForumScanStatus = 'clean' | 'infected' | 'pending';

/** Settings that must be present before forum uploads or downloads proceed. */
export const FORUM_SCAN_SETTINGS = [
  'UPLOAD_FORUM_DMZ_BUCKET',
  'UPLOAD_FORUM_CLEAN_BUCKET',
  'UPLOAD_FORUM_QUARANTINE_BUCKET',
  'BUSAPI_URL',
  'AUTH0_URL',
  'AUTH0_M2M_AUDIENCE',
  'AUTH0_CLIENT_ID',
  'AUTH0_CLIENT_SECRET',
] as const;

/** Seconds a browser should wait before retrying a pending attachment. */
export const FORUM_SCAN_RETRY_SECONDS = 15;

export class ForumScanPendingException extends HttpException {
  constructor() {
    super(
      {
        statusCode: 409,
        message:
          'This file is being scanned for malware. Please try again shortly.',
        retryAfter: FORUM_SCAN_RETRY_SECONDS,
      },
      409,
    );
  }
}

/** Pending attachments are never cached and tell clients when to retry. */
@Catch(ForumScanPendingException)
export class ForumScanPendingFilter implements ExceptionFilter {
  catch(error: ForumScanPendingException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    response.setHeader('Retry-After', String(FORUM_SCAN_RETRY_SECONDS));
    response.setHeader('Cache-Control', 'no-store');
    response.status(409).json(error.getResponse());
  }
}

/**
 * Routes forum attachments, CVs, and other scanned attachment purposes
 * through av-scanner-v6, matching submissions.
 *
 * Uploads land in the forum DMZ bucket. `avscan.action.scan` asks the scanner
 * to move each object to the clean or quarantine bucket under the same key, so
 * the object's location is the scan verdict and no callback consumer is
 * needed. Only clean-bucket objects are ever served. Legacy attachments from
 * the former forum bucket are scanned the same way on first access.
 */
@Injectable()
export class ForumAttachmentScans {
  private readonly logger = new Logger(ForumAttachmentScans.name);
  private bus?: BusApiClient;
  private readonly s3 = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    maxAttempts: 3,
  });

  constructor(private readonly controls: UploadControls) {}

  private setting(name: (typeof FORUM_SCAN_SETTINGS)[number]): string {
    const value = process.env[name];
    if (!value)
      throw new ServiceUnavailableException(
        'Forum attachments are unavailable.',
      );
    return value;
  }

  /** Bucket receiving new, unscanned forum uploads. */
  dmzBucket(): string {
    return this.setting('UPLOAD_FORUM_DMZ_BUCKET');
  }

  /** Bucket containing scanned, servable forum attachments. */
  cleanBucket(): string {
    return this.setting('UPLOAD_FORUM_CLEAN_BUCKET');
  }

  private quarantineBucket(): string {
    return this.setting('UPLOAD_FORUM_QUARANTINE_BUCKET');
  }

  /**
   * HEADs an object. The task role needs s3:ListBucket on each forum bucket so
   * that a missing key is a 404 rather than an indistinguishable 403.
   */
  private async exists(bucket: string, key: string): Promise<boolean> {
    try {
      await this.s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return true;
    } catch (error) {
      const e = error as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };
      if (
        e.name === 'NotFound' ||
        e.name === 'NoSuchKey' ||
        e.$metadata?.httpStatusCode === 404
      )
        return false;
      this.logger.error(
        `Forum attachment lookup failed: ${e.name || 'unknown'}`,
      );
      throw new ServiceUnavailableException(
        'Forum attachments are unavailable. Please try again later.',
      );
    }
  }

  private busClient(): BusApiClient {
    this.bus ??= createBusApiClient({
      BUSAPI_URL: this.setting('BUSAPI_URL'),
      AUTH0_URL: this.setting('AUTH0_URL'),
      AUTH0_AUDIENCE: this.setting('AUTH0_M2M_AUDIENCE'),
      AUTH0_CLIENT_ID: this.setting('AUTH0_CLIENT_ID'),
      AUTH0_CLIENT_SECRET: this.setting('AUTH0_CLIENT_SECRET'),
      AUTH0_PROXY_SERVER_URL: process.env.AUTH0_PROXY_SERVER_URL || undefined,
    });
    return this.bus;
  }

  /** Publishes the av-scanner-v6 request used for submissions. */
  private async publish(target: ForumScanTarget): Promise<void> {
    const callbackTopic = process.env.FORUM_SCAN_CALLBACK_TOPIC;
    const url = `https://s3.amazonaws.com/${target.bucket}/${target.key
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    try {
      await this.busClient().postEvent({
        topic: process.env.AVSCAN_TOPIC || 'avscan.action.scan',
        originator: 'files-api-v6',
        timestamp: new Date().toISOString(),
        // No message key: av-scanner-v6 rejects unknown envelope fields.
        'mime-type': 'application/json',
        payload: {
          purpose: target.purpose ?? 'forum',
          url,
          // The scanner uses fileName as the destination key; keeping the upload
          // key lets every existing download handle find its scanned object.
          fileName: target.key,
          originalFileName: target.filename,
          moveFile: true,
          cleanDestinationBucket: this.cleanBucket(),
          quarantineDestinationBucket: this.quarantineBucket(),
          ...(callbackTopic
            ? { callbackOption: 'kafka', callbackKafkaTopic: callbackTopic }
            : { callbackOption: 'no-callback' }),
        },
      });
    } catch (error) {
      this.logger.error(
        `Forum attachment scan request failed: ${(error as Error).name || 'unknown'}`,
      );
      // Let a later request publish again instead of waiting for the claim to age out.
      await this.controls.releaseScan(target.key).catch(() => undefined);
      throw new ServiceUnavailableException(
        'Could not submit the attachment for malware scanning. Please try again.',
      );
    }
  }

  /**
   * Resolves an attachment's scan verdict, requesting a scan when needed.
   * Scan requests are claimed in DynamoDB so concurrent readers publish once;
   * a stale claim is re-published in case the original request was lost.
   * @throws NotFoundException when the upload never completed.
   */
  async status(target: ForumScanTarget): Promise<ForumScanStatus> {
    const clean = this.cleanBucket();
    if (await this.exists(clean, target.key)) return 'clean';
    if (await this.exists(this.quarantineBucket(), target.key))
      return 'infected';
    if (!(await this.exists(target.bucket, target.key))) {
      // The scanner deletes the source only after its clean copy exists.
      if (await this.exists(clean, target.key)) return 'clean';
      throw new NotFoundException('Attachment is not available.');
    }
    if (await this.controls.claimScan(target.key)) await this.publish(target);
    return 'pending';
  }

  /**
   * Returns the clean bucket holding a servable attachment.
   * @throws ForumScanPendingException while scanning; ForbiddenException when infected.
   */
  async cleanLocation(target: ForumScanTarget): Promise<string> {
    const status = await this.status(target);
    if (status === 'infected')
      throw new ForbiddenException(
        'This file failed the malware scan and is not available.',
      );
    if (status === 'pending') throw new ForumScanPendingException();
    return this.cleanBucket();
  }
}
