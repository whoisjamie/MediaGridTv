import type { MediaWorkerRepository } from "./repository";

export type MultipartUploadAborter = {
  abortMultipartUpload(input: { bucket: string; key: string; uploadId: string }): Promise<void>;
};

export type UploadCleanupResult = {
  scanned: number;
  cleaned: number;
};

const cleanupBatchSize = 50;

export class AbandonedUploadCleaner {
  constructor(
    private readonly repository: MediaWorkerRepository,
    private readonly multipartAborter: MultipartUploadAborter | null,
    private readonly bucketOriginals: string,
  ) {}

  async clean(now = new Date()): Promise<UploadCleanupResult> {
    const uploads = await this.repository.findAbandonedUploads(now, cleanupBatchSize);
    const failures: string[] = [];
    let cleaned = 0;

    for (const upload of uploads) {
      try {
        if (upload.uploadMultipartId && upload.sourceObjectKey && this.multipartAborter) {
          await this.multipartAborter.abortMultipartUpload({
            bucket: this.bucketOriginals,
            key: upload.sourceObjectKey,
            uploadId: upload.uploadMultipartId,
          });
        }

        await this.repository.markUploadAbandoned(upload.id, now);
        await this.repository.createSystemAuditLog({
          action: "VIDEO_UPLOAD_ABANDONED",
          entityType: "Video",
          entityId: upload.id,
          afterData: {
            multipart: Boolean(upload.uploadMultipartId),
          },
        });
        cleaned += 1;
      } catch (error) {
        // Leave the record in UPLOADING so the next sweep retries it.
        failures.push(`${upload.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(`Abandoned-upload cleanup failed for ${failures.length} uploads: ${failures.join("; ")}`);
    }

    return {
      scanned: uploads.length,
      cleaned,
    };
  }
}
