import {
  InvalidMediaFileSizeError,
  InvalidUploadPartError,
  InvalidVideoScheduleError,
  MediaUploadPartsIncompleteError,
  UnsupportedMediaContentTypeError,
} from "./media.errors";

export const supportedUploadContentTypes = [
  "video/mp4",
  "video/quicktime",
  "video/x-matroska",
  "video/x-msvideo",
] as const;

const maxUploadSizeBytes = 3n * 1024n * 1024n * 1024n;
// S3 requires every part except the last to be at least 5 MiB.
const minMultipartPartSizeBytes = 5 * 1024 * 1024;
const maxPartAuthorizationsPerRequest = 20;

export function assertUploadPolicy(input: {
  sourceContentType: string;
  sourceSizeBytes: bigint;
}): void {
  if (
    !supportedUploadContentTypes.includes(
      input.sourceContentType as (typeof supportedUploadContentTypes)[number],
    )
  ) {
    throw new UnsupportedMediaContentTypeError(input.sourceContentType);
  }

  if (input.sourceSizeBytes <= 0n || input.sourceSizeBytes > maxUploadSizeBytes) {
    throw new InvalidMediaFileSizeError();
  }
}

export const thumbnailFileExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const maxThumbnailSizeBytes = 8 * 1024 * 1024;

export function assertThumbnailUpload(input: { contentType: string; sizeBytes: number }): void {
  if (!thumbnailFileExtensions[input.contentType]) {
    throw new UnsupportedMediaContentTypeError(input.contentType);
  }

  if (input.sizeBytes <= 0 || input.sizeBytes > maxThumbnailSizeBytes) {
    throw new InvalidMediaFileSizeError();
  }
}

const timeOfDayPattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export function assertVideoScheduleInput(input: { daysOfWeek: number[]; timeOfDay: string }): void {
  if (
    input.daysOfWeek.length === 0 ||
    input.daysOfWeek.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    throw new InvalidVideoScheduleError("daysOfWeek must contain integers between 0 and 6.");
  }

  if (new Set(input.daysOfWeek).size !== input.daysOfWeek.length) {
    throw new InvalidVideoScheduleError("daysOfWeek must not contain duplicates.");
  }

  if (!timeOfDayPattern.test(input.timeOfDay)) {
    throw new InvalidVideoScheduleError("timeOfDay must be in HH:mm 24-hour format.");
  }
}

export function isMultipartUpload(input: {
  sourceSizeBytes: bigint;
  multipartThresholdBytes: bigint;
}): boolean {
  return input.sourceSizeBytes > input.multipartThresholdBytes;
}

export function planMultipartUpload(input: {
  sourceSizeBytes: bigint;
  partSizeBytes: number;
}): { partSizeBytes: number; partCount: number } {
  if (input.partSizeBytes < minMultipartPartSizeBytes) {
    throw new InvalidUploadPartError("Configured multipart part size is below the S3 minimum.");
  }

  const partSize = BigInt(input.partSizeBytes);

  return {
    partSizeBytes: input.partSizeBytes,
    partCount: Number((input.sourceSizeBytes + partSize - 1n) / partSize),
  };
}

export function assertRequestedPartNumbers(partNumbers: number[], partCount: number): void {
  if (partNumbers.length === 0 || partNumbers.length > maxPartAuthorizationsPerRequest) {
    throw new InvalidUploadPartError(
      `Request between 1 and ${maxPartAuthorizationsPerRequest} part authorizations at a time.`,
    );
  }

  if (new Set(partNumbers).size !== partNumbers.length) {
    throw new InvalidUploadPartError("Part numbers must be unique.");
  }

  for (const partNumber of partNumbers) {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount) {
      throw new InvalidUploadPartError();
    }
  }
}

export function assertUploadedPartsMatchDeclaredSource(input: {
  parts: Array<{ partNumber: number; sizeBytes: bigint }>;
  partSizeBytes: number;
  partCount: number;
  sourceSizeBytes: bigint;
}): void {
  if (input.parts.length !== input.partCount) {
    throw new MediaUploadPartsIncompleteError(
      `Upload has ${input.parts.length} of ${input.partCount} expected parts.`,
    );
  }

  let totalSizeBytes = 0n;

  for (const [index, part] of input.parts.entries()) {
    const expectedPartNumber = index + 1;

    if (part.partNumber !== expectedPartNumber) {
      throw new MediaUploadPartsIncompleteError(`Upload part ${expectedPartNumber} is missing.`);
    }

    const isLastPart = expectedPartNumber === input.partCount;

    if (!isLastPart && part.sizeBytes !== BigInt(input.partSizeBytes)) {
      throw new MediaUploadPartsIncompleteError(
        `Upload part ${expectedPartNumber} has an unexpected size.`,
      );
    }

    totalSizeBytes += part.sizeBytes;
  }

  if (totalSizeBytes !== input.sourceSizeBytes) {
    throw new MediaUploadPartsIncompleteError(
      "Uploaded parts do not add up to the declared file size.",
    );
  }
}
