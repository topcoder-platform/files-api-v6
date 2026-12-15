import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createBusApiClient } from 'tc-core-library-js';
import { ForumAttachmentScans, ForumScanPendingException } from './forum-scans';
import { UploadControls } from './upload-controls';

jest.mock('tc-core-library-js', () => ({ createBusApiClient: jest.fn() }));

const target = {
  bucket: 'forum-dmz',
  key: 'uppy/forum/ctx/0f0e/xss test.pdf',
  filename: 'xss test.pdf',
};

describe('Forum attachment AV scanning', () => {
  let objects: Set<string>;
  let postEvent: jest.Mock;
  let controls: { claimScan: jest.Mock; releaseScan: jest.Mock };
  let scans: ForumAttachmentScans;

  beforeEach(() => {
    Object.assign(process.env, {
      UPLOAD_FORUM_DMZ_BUCKET: 'forum-dmz',
      UPLOAD_FORUM_CLEAN_BUCKET: 'forum-clean',
      UPLOAD_FORUM_QUARANTINE_BUCKET: 'forum-quarantine',
      BUSAPI_URL: 'https://api.example/v5',
      AUTH0_URL: 'https://auth.example/oauth/token',
      AUTH0_M2M_AUDIENCE: 'https://m2m.example/',
      AUTH0_CLIENT_ID: 'client',
      AUTH0_CLIENT_SECRET: 'secret',
    });
    delete process.env.FORUM_SCAN_CALLBACK_TOPIC;
    objects = new Set();
    jest.spyOn(S3Client.prototype, 'send').mockImplementation((async (
      command: HeadObjectCommand,
    ) => {
      const { Bucket, Key } = command.input;
      if (objects.has(`${Bucket}/${Key}`)) return {};
      throw Object.assign(new Error('missing'), { name: 'NotFound' });
    }) as never);
    postEvent = jest.fn().mockResolvedValue({ status: 204 });
    jest.mocked(createBusApiClient).mockReturnValue({ postEvent });
    controls = {
      claimScan: jest.fn().mockResolvedValue(true),
      releaseScan: jest.fn().mockResolvedValue(undefined),
    };
    scans = new ForumAttachmentScans(controls as unknown as UploadControls);
  });
  afterEach(() => jest.restoreAllMocks());

  it('publishes the submission-style avscan.action.scan request for an unscanned upload', async () => {
    objects.add(`forum-dmz/${target.key}`);
    await expect(scans.status(target)).resolves.toBe('pending');
    expect(postEvent).toHaveBeenCalledTimes(1);
    const event = postEvent.mock.calls[0][0];
    expect(event).toMatchObject({
      topic: 'avscan.action.scan',
      originator: 'files-api-v6',
      'mime-type': 'application/json',
      payload: {
        url: 'https://s3.amazonaws.com/forum-dmz/uppy/forum/ctx/0f0e/xss%20test.pdf',
        fileName: target.key,
        moveFile: true,
        cleanDestinationBucket: 'forum-clean',
        quarantineDestinationBucket: 'forum-quarantine',
        callbackOption: 'no-callback',
      },
    });
    // av-scanner-v6 validates a strict envelope.
    expect(Object.keys(event).sort()).toEqual(
      ['mime-type', 'originator', 'payload', 'timestamp', 'topic'].sort(),
    );
    await expect(scans.cleanLocation(target)).rejects.toThrow(
      ForumScanPendingException,
    );
  });

  it('uses a Kafka result callback when a callback topic is configured', async () => {
    process.env.FORUM_SCAN_CALLBACK_TOPIC = 'forum.attachment.scan.complete';
    objects.add(`forum-dmz/${target.key}`);
    await scans.status(target);
    expect(postEvent.mock.calls[0][0].payload).toMatchObject({
      callbackOption: 'kafka',
      callbackKafkaTopic: 'forum.attachment.scan.complete',
    });
  });

  it('publishes once while another request holds the scan claim', async () => {
    objects.add(`forum-dmz/${target.key}`);
    controls.claimScan.mockResolvedValue(false);
    await expect(scans.status(target)).resolves.toBe('pending');
    expect(postEvent).not.toHaveBeenCalled();
  });

  it('serves only clean copies and blocks quarantined files', async () => {
    objects.add(`forum-clean/${target.key}`);
    await expect(scans.cleanLocation(target)).resolves.toBe('forum-clean');
    objects.clear();
    objects.add(`forum-quarantine/${target.key}`);
    await expect(scans.cleanLocation(target)).rejects.toThrow(
      ForbiddenException,
    );
    expect(postEvent).not.toHaveBeenCalled();
  });

  it('scans legacy attachments from their original bucket on first access', async () => {
    const legacy = { ...target, bucket: 'tc-challenge-v5-dev' };
    objects.add(`tc-challenge-v5-dev/${target.key}`);
    await expect(scans.status(legacy)).resolves.toBe('pending');
    expect(postEvent.mock.calls[0][0].payload.url).toMatch(
      /^https:\/\/s3\.amazonaws\.com\/tc-challenge-v5-dev\//,
    );
  });

  it('reports incomplete uploads as missing without publishing', async () => {
    await expect(scans.status(target)).rejects.toThrow(NotFoundException);
    expect(postEvent).not.toHaveBeenCalled();
  });

  it('releases the claim and fails closed when Bus API rejects the request', async () => {
    objects.add(`forum-dmz/${target.key}`);
    postEvent.mockRejectedValue(new Error('bus down'));
    await expect(scans.status(target)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(controls.releaseScan).toHaveBeenCalledWith(target.key);
  });

  it('fails closed on S3 permission errors instead of reporting a verdict', async () => {
    jest
      .mocked(S3Client.prototype.send)
      .mockRejectedValue(
        Object.assign(new Error('denied'), { name: 'AccessDenied' }) as never,
      );
    await expect(scans.status(target)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
