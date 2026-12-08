import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type ObjectStorageLocation = {
  bucket: string;
  key: string;
};

export type TemporaryPlaybackAuthorization = {
  url: string;
  expiresAt: string;
};

export type S3ObjectStorageConfig = {
  endpoint: string;
  publicEndpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketOriginals: string;
  bucketHls: string;
};

export type PresignedObjectUrl = {
  method: "GET" | "PUT";
  url: string;
  expiresAt: string;
  headers: Record<string, string>;
};

export type StoredObject = {
  body: Uint8Array;
  contentType: string | null;
};

export type MultipartUploadPart = {
  partNumber: number;
  etag: string;
  sizeBytes: bigint;
};

type PresignableMethod = "GET" | "PUT" | "POST" | "DELETE";

export class S3CompatibleObjectStorage {
  private readonly endpoint: URL;
  private readonly presignEndpoint: URL;

  constructor(private readonly config: S3ObjectStorageConfig) {
    this.endpoint = new URL(config.endpoint);
    this.presignEndpoint = config.publicEndpoint
      ? new URL(config.publicEndpoint)
      : this.endpoint;
  }

  createPresignedPutUrl(input: {
    bucket: string;
    key: string;
    contentType: string;
    expiresInSeconds: number;
    metadata?: Record<string, string>;
    now?: Date;
  }): PresignedObjectUrl {
    const normalizedKey = normalizeObjectKey(input.key);
    const expiresAt = new Date(
      (input.now?.getTime() ?? Date.now()) + input.expiresInSeconds * 1000,
    );
    const headers = normalizeHeaders({
      "content-type": input.contentType,
      ...metadataHeaders(input.metadata),
    });

    return {
      method: "PUT",
      url: this.presign({
        method: "PUT",
        bucket: input.bucket,
        key: normalizedKey,
        headers,
        expiresInSeconds: input.expiresInSeconds,
        now: input.now,
      }),
      expiresAt: expiresAt.toISOString(),
      headers,
    };
  }

  createPresignedGetUrl(input: {
    bucket: string;
    key: string;
    expiresInSeconds: number;
    now?: Date;
  }): PresignedObjectUrl {
    const expiresAt = new Date(
      (input.now?.getTime() ?? Date.now()) + input.expiresInSeconds * 1000,
    );

    return {
      method: "GET",
      url: this.presign({
        method: "GET",
        bucket: input.bucket,
        key: normalizeObjectKey(input.key),
        headers: {},
        expiresInSeconds: input.expiresInSeconds,
        now: input.now,
      }),
      expiresAt: expiresAt.toISOString(),
      headers: {},
    };
  }

  async downloadObjectToFile(input: {
    bucket: string;
    key: string;
    destinationPath: string;
  }): Promise<void> {
    const object = await this.getObject({
      bucket: input.bucket,
      key: input.key,
    });

    await mkdir(path.dirname(input.destinationPath), { recursive: true });
    await writeFile(input.destinationPath, Buffer.from(object.body));
  }

  async getObject(input: { bucket: string; key: string }): Promise<StoredObject> {
    const authorization = this.createPresignedGetUrl({
      bucket: input.bucket,
      key: input.key,
      expiresInSeconds: 900,
    });

    // SeaweedFS briefly returns 502/503/504 while its own process is restarting
    // (e.g. during a coordinated service redeploy); a couple of short retries
    // ride out that window instead of surfacing a hard failure to the caller.
    const maxAttempts = 3;
    let lastStatus = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const response = await fetch(authorization.url, {
        method: authorization.method,
        headers: authorization.headers,
      });

      if (response.ok) {
        return {
          body: new Uint8Array(await response.arrayBuffer()),
          contentType: response.headers.get("content-type"),
        };
      }

      lastStatus = response.status;

      if (![502, 503, 504].includes(response.status) || attempt === maxAttempts) {
        throw new Error(
          `Object download failed for ${input.bucket}/${input.key}: ${response.status}`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }

    throw new Error(`Object download failed for ${input.bucket}/${input.key}: ${lastStatus}`);
  }

  async uploadFile(input: {
    bucket: string;
    key: string;
    filePath: string;
    contentType: string;
  }): Promise<void> {
    const authorization = this.createPresignedPutUrl({
      bucket: input.bucket,
      key: input.key,
      contentType: input.contentType,
      expiresInSeconds: 900,
    });
    const response = await fetch(authorization.url, {
      method: authorization.method,
      headers: authorization.headers,
      body: await readFile(input.filePath),
    });

    if (!response.ok) {
      throw new Error(`Object upload failed for ${input.bucket}/${input.key}: ${response.status}`);
    }
  }

  async putObject(input: {
    bucket: string;
    key: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void> {
    const authorization = this.createPresignedPutUrl({
      bucket: input.bucket,
      key: input.key,
      contentType: input.contentType,
      expiresInSeconds: 900,
    });
    const response = await fetch(authorization.url, {
      method: authorization.method,
      headers: authorization.headers,
      body: Buffer.from(input.body),
    });

    if (!response.ok) {
      throw new Error(`Object upload failed for ${input.bucket}/${input.key}: ${response.status}`);
    }
  }

  async deleteObject(input: { bucket: string; key: string }): Promise<void> {
    const url = this.presign({
      method: "DELETE",
      bucket: input.bucket,
      key: normalizeObjectKey(input.key),
      headers: {},
      expiresInSeconds: 900,
    });
    const response = await fetch(url, { method: "DELETE" });

    // 404 means the object is already gone, which is the desired end state.
    if (!response.ok && response.status !== 404) {
      throw new Error(
        `Object deletion failed for ${input.bucket}/${input.key}: ${response.status}`,
      );
    }
  }

  async uploadDirectory(input: {
    bucket: string;
    sourceDirectory: string;
    keyPrefix: string;
    contentTypeForPath?: (filePath: string) => string;
  }): Promise<void> {
    const files = await listFiles(input.sourceDirectory);

    for (const filePath of files) {
      const relativePath = path.relative(input.sourceDirectory, filePath).split(path.sep).join("/");
      await this.uploadFile({
        bucket: input.bucket,
        key: `${normalizeObjectKey(input.keyPrefix)}/${relativePath}`,
        filePath,
        contentType: input.contentTypeForPath?.(filePath) ?? contentTypeFromPath(filePath),
      });
    }
  }

  async createMultipartUpload(input: {
    bucket: string;
    key: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<string> {
    const normalizedKey = normalizeObjectKey(input.key);
    const headers = {
      "content-type": input.contentType,
      ...metadataHeaders(input.metadata),
    };
    const { url, requestHeaders } = this.signRequest({
      method: "POST",
      bucket: input.bucket,
      key: normalizedKey,
      headers,
      query: { uploads: "" },
    });
    const response = await fetch(url, { method: "POST", headers: requestHeaders });
    const body = await response.text();

    if (!response.ok) {
      throw new Error(
        `Multipart upload initiation failed for ${input.bucket}/${input.key}: ${response.status}`,
      );
    }

    const uploadId = extractXmlValue(body, "UploadId");

    if (!uploadId) {
      throw new Error(
        `Multipart upload initiation returned no upload ID for ${input.bucket}/${input.key}.`,
      );
    }

    return uploadId;
  }

  createPresignedUploadPartUrl(input: {
    bucket: string;
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
    now?: Date;
  }): PresignedObjectUrl {
    const expiresAt = new Date(
      (input.now?.getTime() ?? Date.now()) + input.expiresInSeconds * 1000,
    );

    return {
      method: "PUT",
      url: this.presign({
        method: "PUT",
        bucket: input.bucket,
        key: normalizeObjectKey(input.key),
        headers: {},
        query: {
          partNumber: String(input.partNumber),
          uploadId: input.uploadId,
        },
        expiresInSeconds: input.expiresInSeconds,
        now: input.now,
      }),
      expiresAt: expiresAt.toISOString(),
      headers: {},
    };
  }

  async listMultipartUploadParts(input: {
    bucket: string;
    key: string;
    uploadId: string;
  }): Promise<MultipartUploadPart[]> {
    const parts: MultipartUploadPart[] = [];
    let partNumberMarker: string | undefined;

    for (;;) {
      const { url, requestHeaders } = this.signRequest({
        method: "GET",
        bucket: input.bucket,
        key: normalizeObjectKey(input.key),
        headers: {},
        query: {
          uploadId: input.uploadId,
          "max-parts": "1000",
          ...(partNumberMarker ? { "part-number-marker": partNumberMarker } : {}),
        },
      });
      const response = await fetch(url, { method: "GET", headers: requestHeaders });
      const body = await response.text();

      if (!response.ok) {
        throw new Error(
          `Multipart part listing failed for ${input.bucket}/${input.key}: ${response.status}`,
        );
      }

      for (const partXml of body.match(/<Part>[\s\S]*?<\/Part>/g) ?? []) {
        const partNumber = extractXmlValue(partXml, "PartNumber");
        const etag = extractXmlValue(partXml, "ETag");
        const size = extractXmlValue(partXml, "Size");

        if (partNumber && etag && size) {
          parts.push({
            partNumber: Number(partNumber),
            etag: etag.replace(/&#(?:34|x22);|&quot;/g, '').replace(/^"|"$/g, ''),
            sizeBytes: BigInt(size),
          });
        }
      }

      if (extractXmlValue(body, "IsTruncated") !== "true") {
        break;
      }

      partNumberMarker = extractXmlValue(body, "NextPartNumberMarker") ?? undefined;

      if (!partNumberMarker) {
        break;
      }
    }

    return parts.sort((left, right) => left.partNumber - right.partNumber);
  }

  async completeMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
    parts: Array<Pick<MultipartUploadPart, "partNumber" | "etag">>;
  }): Promise<void> {
    const partsXml = [...input.parts]
      .sort((left, right) => left.partNumber - right.partNumber)
      .map(
        (part) =>
          `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${escapeXml(part.etag)}</ETag></Part>`,
      )
      .join("");
    const completionBody = `<CompleteMultipartUpload>${partsXml}</CompleteMultipartUpload>`;
    const { url, requestHeaders } = this.signRequest({
      method: "POST",
      bucket: input.bucket,
      key: normalizeObjectKey(input.key),
      headers: {},
      query: { uploadId: input.uploadId },
      body: completionBody,
    });
    const response = await fetch(url, {
      method: "POST",
      headers: { ...requestHeaders, "content-type": "application/xml" },
      body: completionBody,
    });
    const body = await response.text();

    // S3 can return HTTP 200 with an <Error> body for failed completions.
    if (!response.ok || body.includes("<Error>")) {
      throw new Error(
        `Multipart upload completion failed for ${input.bucket}/${input.key}: ${response.status} ${extractXmlValue(body, "Code") ?? ""}`.trim(),
      );
    }
  }

  async abortMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
  }): Promise<void> {
    const { url, requestHeaders } = this.signRequest({
      method: "DELETE",
      bucket: input.bucket,
      key: normalizeObjectKey(input.key),
      headers: {},
      query: { uploadId: input.uploadId },
    });
    const response = await fetch(url, { method: "DELETE", headers: requestHeaders });

    // Aborting an already-aborted or completed upload is treated as success.
    if (!response.ok && response.status !== 404) {
      throw new Error(
        `Multipart upload abort failed for ${input.bucket}/${input.key}: ${response.status}`,
      );
    }
  }

  private presign(input: {
    method: PresignableMethod;
    bucket: string;
    key: string;
    headers: Record<string, string>;
    query?: Record<string, string>;
    expiresInSeconds: number;
    now?: Date;
  }): string {
    const now = input.now ?? new Date();
    const amzDate = toAmzDate(now);
    const dateStamp = amzDate.slice(0, 8);
    const host = this.presignEndpoint.host;
    const headers = normalizeHeaders({
      ...input.headers,
      host,
    });
    const signedHeaders = Object.keys(headers).sort().join(";");
    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const query = new URLSearchParams({
      ...input.query,
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${this.config.accessKeyId}/${credentialScope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": String(input.expiresInSeconds),
      "X-Amz-SignedHeaders": signedHeaders,
    });
    const canonicalUri = `/${encodePathSegment(input.bucket)}/${encodeObjectKey(input.key)}`;
    const canonicalRequest = [
      input.method,
      canonicalUri,
      canonicalQueryString(query),
      canonicalHeaders(headers),
      signedHeaders,
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");
    query.set(
      "X-Amz-Signature",
      hmacHex(
        getSigningKey(this.config.secretAccessKey, dateStamp, this.config.region),
        stringToSign,
      ),
    );

    return `${this.presignEndpoint.origin}${canonicalUri}?${canonicalQueryString(query)}`;
  }

  private signRequest(input: {
    method: PresignableMethod;
    bucket: string;
    key: string;
    headers: Record<string, string>;
    query?: Record<string, string>;
    body?: string;
    now?: Date;
  }): { url: string; requestHeaders: Record<string, string> } {
    const now = input.now ?? new Date();
    const amzDate = toAmzDate(now);
    const dateStamp = amzDate.slice(0, 8);
    const host = this.endpoint.host;
    const bodyHash = sha256Hex(input.body ?? "");

    const headers = normalizeHeaders({
      host,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": bodyHash,
      ...input.headers,
    });
    const signedHeaders = Object.keys(headers).sort().join(";");
    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const canonicalUri = `/${encodePathSegment(input.bucket)}/${encodeObjectKey(input.key)}`;
    const canonicalRequest = [
      input.method,
      canonicalUri,
      canonicalQueryString(new URLSearchParams(input.query ?? {})),
      canonicalHeaders(headers),
      signedHeaders,
      bodyHash,
    ].join("\n");
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");
    const signature = hmacHex(
      getSigningKey(this.config.secretAccessKey, dateStamp, this.config.region),
      stringToSign,
    );
    const authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const queryString = canonicalQueryString(new URLSearchParams(input.query ?? {}));
    const url = queryString
      ? `${this.endpoint.origin}${canonicalUri}?${queryString}`
      : `${this.endpoint.origin}${canonicalUri}`;

    return { url, requestHeaders: { ...headers, authorization } };
  }
}

export function normalizeObjectKey(key: string): string {
  const normalizedSeparators = key.replaceAll("\\", "/");

  if (normalizedSeparators.split("/").some((segment) => segment === "..")) {
    throw new Error("Object key must be a relative private storage key.");
  }

  const normalized = path.posix.normalize(normalizedSeparators);

  if (
    normalized === "." ||
    normalized.startsWith("../") ||
    normalized.includes("/../") ||
    path.posix.isAbsolute(normalized)
  ) {
    throw new Error("Object key must be a relative private storage key.");
  }

  return normalized;
}

export function contentTypeFromPath(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case ".m3u8":
      return "application/vnd.apple.mpegurl";
    case ".ts":
      return "video/mp2t";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".mp4":
      return "video/mp4";
    default:
      return "application/octet-stream";
  }
}

async function listFiles(directoryPath: string): Promise<string[]> {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await listFiles(entryPath)));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }

  return files;
}

function extractXmlValue(xml: string, tagName: string): string | null {
  return xml.match(new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`))?.[1]?.trim() ?? null;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function metadataHeaders(metadata: Record<string, string> | undefined): Record<string, string> {
  if (!metadata) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [`x-amz-meta-${key.toLowerCase()}`, value]),
  );
}

function normalizeHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .map(([key, value]) => [key.toLowerCase(), value.trim()])
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}

function canonicalHeaders(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([key, value]) => `${key}:${value.replace(/\s+/g, " ")}`)
    .join("\n")
    .concat("\n");
}

function canonicalQueryString(query: URLSearchParams): string {
  return [...query.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
    .join("&");
}

function encodeObjectKey(key: string): string {
  return key.split("/").map(encodePathSegment).join("/");
}

function encodePathSegment(segment: string): string {
  return encodeRfc3986(segment);
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function toAmzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function getSigningKey(secretAccessKey: string, dateStamp: string, region: string): Buffer {
  const dateKey = hmacBuffer(`AWS4${secretAccessKey}`, dateStamp);
  const regionKey = hmacBuffer(dateKey, region);
  const serviceKey = hmacBuffer(regionKey, "s3");

  return hmacBuffer(serviceKey, "aws4_request");
}

function hmacBuffer(key: string | Buffer, value: string): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

function hmacHex(key: string | Buffer, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}
