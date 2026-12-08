import {
  S3CompatibleObjectStorage,
  contentTypeFromPath,
  type MultipartUploadPart,
  type S3ObjectStorageConfig,
} from "@mediagrid/storage";
import type { MediaAsset, UploadAuthorization, UploadPartAuthorization } from "./media.types";

export interface UploadAuthorizer {
  createUploadAuthorization(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): UploadAuthorization;
}

export interface MultipartUploadStorage {
  createMultipartUpload(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): Promise<string>;
  createUploadPartAuthorization(input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
  }): UploadPartAuthorization;
  listUploadedParts(input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<MultipartUploadPart[]>;
  completeMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<Pick<MultipartUploadPart, "partNumber" | "etag">>;
  }): Promise<void>;
  abortMultipartUpload(input: { objectKey: string; multipartUploadId: string }): Promise<void>;
}

export interface MediaAssetReader {
  readAsset(objectKey: string): Promise<MediaAsset>;
}

export interface MediaAssetStorage extends MediaAssetReader {
  writeAsset(input: { objectKey: string; body: Uint8Array; contentType: string }): Promise<void>;
  deleteAsset(objectKey: string): Promise<void>;
}

export class LocalUploadAuthorizer implements UploadAuthorizer {
  constructor(private readonly bucketName = "mediagrid-originals") {}

  createUploadAuthorization(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): UploadAuthorization {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    return {
      method: "PUT",
      url: `mediagrid-private-upload://${this.bucketName}/${input.objectKey}`,
      expiresAt: expiresAt.toISOString(),
      headers: {
        "content-type": input.contentType,
        "x-mediagrid-checksum-sha256": input.checksumSha256,
        "x-mediagrid-size-bytes": input.sizeBytes.toString(),
      },
    };
  }
}

export class S3PresignedUploadAuthorizer implements UploadAuthorizer {
  private readonly storage: S3CompatibleObjectStorage;

  constructor(private readonly config: S3ObjectStorageConfig) {
    this.storage = new S3CompatibleObjectStorage(config);
  }

  createUploadAuthorization(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): UploadAuthorization {
    const authorization = this.storage.createPresignedPutUrl({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      contentType: input.contentType,
      expiresInSeconds: 15 * 60,
      metadata: {
        "mediagrid-sha256": input.checksumSha256,
        "mediagrid-size-bytes": input.sizeBytes.toString(),
      },
    });

    return {
      method: "PUT",
      url: authorization.url,
      expiresAt: authorization.expiresAt,
      headers: authorization.headers,
    };
  }
}

export class S3MultipartUploadStorage implements MultipartUploadStorage {
  private readonly storage: S3CompatibleObjectStorage;

  constructor(private readonly config: S3ObjectStorageConfig) {
    this.storage = new S3CompatibleObjectStorage(config);
  }

  async createMultipartUpload(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): Promise<string> {
    return this.storage.createMultipartUpload({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      contentType: input.contentType,
      metadata: {
        "mediagrid-sha256": input.checksumSha256,
        "mediagrid-size-bytes": input.sizeBytes.toString(),
      },
    });
  }

  createUploadPartAuthorization(input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
  }): UploadPartAuthorization {
    const authorization = this.storage.createPresignedUploadPartUrl({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      uploadId: input.multipartUploadId,
      partNumber: input.partNumber,
      expiresInSeconds: 15 * 60,
    });

    return {
      partNumber: input.partNumber,
      method: "PUT",
      url: authorization.url,
      expiresAt: authorization.expiresAt,
    };
  }

  async listUploadedParts(input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<MultipartUploadPart[]> {
    return this.storage.listMultipartUploadParts({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      uploadId: input.multipartUploadId,
    });
  }

  async completeMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<Pick<MultipartUploadPart, "partNumber" | "etag">>;
  }): Promise<void> {
    await this.storage.completeMultipartUpload({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      uploadId: input.multipartUploadId,
      parts: input.parts,
    });
  }

  async abortMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {
    await this.storage.abortMultipartUpload({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      uploadId: input.multipartUploadId,
    });
  }
}

export class S3MediaAssetReader implements MediaAssetStorage {
  private readonly storage: S3CompatibleObjectStorage;

  constructor(private readonly config: S3ObjectStorageConfig) {
    this.storage = new S3CompatibleObjectStorage(config);
  }

  async readAsset(objectKey: string): Promise<MediaAsset> {
    const object = await this.storage.getObject({
      bucket: this.config.bucketHls,
      key: objectKey,
    });

    return {
      body: object.body,
      contentType: object.contentType ?? contentTypeFromPath(objectKey),
    };
  }

  async writeAsset(input: {
    objectKey: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void> {
    await this.storage.putObject({
      bucket: this.config.bucketHls,
      key: input.objectKey,
      body: input.body,
      contentType: input.contentType,
    });
  }

  async deleteAsset(objectKey: string): Promise<void> {
    await this.storage.deleteObject({
      bucket: this.config.bucketHls,
      key: objectKey,
    });
  }
}
