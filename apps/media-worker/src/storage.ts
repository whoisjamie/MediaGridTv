import {
  S3CompatibleObjectStorage,
  contentTypeFromPath,
  normalizeObjectKey,
  type S3ObjectStorageConfig,
} from "@mediagrid/storage";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

export type MediaWorkspace = {
  rootPath: string;
  hlsPath: string;
  thumbnailPath: string;
};

export type CommittedMediaAssets = {
  masterPlaylistObjectKey: string;
  renditions: Array<{
    resolution: string;
    width: number;
    height: number;
    bitrate: number;
    playlistObjectKey: string;
    sizeBytes: bigint;
  }>;
  thumbnail: {
    type: "POSTER";
    objectKey: string;
    width: number;
    height: number;
  };
};

export interface MediaStorage {
  prepareSource(input: { objectKey: string; workspace: MediaWorkspace }): Promise<string>;
  createWorkspace(videoId: string): Promise<MediaWorkspace>;
  commitWorkspace(input: {
    videoId: string;
    workspace: MediaWorkspace;
    renditions: Array<{
      resolution: string;
      width: number;
      height: number;
      bitrate: number;
    }>;
  }): Promise<CommittedMediaAssets>;
  cleanupWorkspace(workspace: MediaWorkspace): Promise<void>;
}

export class LocalMediaStorage implements MediaStorage {
  constructor(
    private readonly storageRoot: string,
    private readonly workRoot: string,
  ) {}

  async prepareSource(input: { objectKey: string }): Promise<string> {
    return this.resolveSourceObjectPath(input.objectKey);
  }

  private resolveSourceObjectPath(objectKey: string): string {
    return path.join(this.storageRoot, normalizeObjectKey(objectKey));
  }

  async createWorkspace(videoId: string): Promise<MediaWorkspace> {
    const rootPath = path.join(this.workRoot, `${videoId}-${randomUUID()}`);
    const hlsPath = path.join(rootPath, "hls");
    const thumbnailPath = path.join(rootPath, "thumbnail.jpg");

    await mkdir(hlsPath, { recursive: true });

    return { rootPath, hlsPath, thumbnailPath };
  }

  async commitWorkspace(input: {
    videoId: string;
    workspace: MediaWorkspace;
    renditions: Array<{
      resolution: string;
      width: number;
      height: number;
      bitrate: number;
    }>;
  }): Promise<CommittedMediaAssets> {
    const hlsObjectPrefix = `hls/${input.videoId}`;
    const thumbnailObjectKey = `thumbnails/${input.videoId}/poster.jpg`;
    const finalHlsPath = path.join(this.storageRoot, hlsObjectPrefix);
    const finalThumbnailPath = path.join(this.storageRoot, thumbnailObjectKey);

    await rm(finalHlsPath, { force: true, recursive: true });
    await rm(path.dirname(finalThumbnailPath), { force: true, recursive: true });
    await mkdir(path.dirname(finalHlsPath), { recursive: true });
    await mkdir(path.dirname(finalThumbnailPath), { recursive: true });
    await cp(input.workspace.hlsPath, finalHlsPath, { recursive: true });
    await cp(input.workspace.thumbnailPath, finalThumbnailPath);

    return {
      masterPlaylistObjectKey: `${hlsObjectPrefix}/master.m3u8`,
      renditions: await Promise.all(
        input.renditions.map(async (rendition) => ({
          ...rendition,
          playlistObjectKey: `${hlsObjectPrefix}/${rendition.resolution}/index.m3u8`,
          sizeBytes: await directorySizeBytes(path.join(finalHlsPath, rendition.resolution)),
        })),
      ),
      thumbnail: {
        type: "POSTER",
        objectKey: thumbnailObjectKey,
        width: 640,
        height: 360,
      },
    };
  }

  async cleanupWorkspace(workspace: MediaWorkspace): Promise<void> {
    await rm(workspace.rootPath, { force: true, recursive: true });
  }
}

export class S3MediaStorage implements MediaStorage {
  private readonly storage: S3CompatibleObjectStorage;

  constructor(
    private readonly config: S3ObjectStorageConfig,
    private readonly workRoot: string,
  ) {
    this.storage = new S3CompatibleObjectStorage(config);
  }

  async prepareSource(input: { objectKey: string; workspace: MediaWorkspace }): Promise<string> {
    const sourcePath = path.join(
      input.workspace.rootPath,
      "source",
      path.basename(input.objectKey),
    );

    await this.storage.downloadObjectToFile({
      bucket: this.config.bucketOriginals,
      key: input.objectKey,
      destinationPath: sourcePath,
    });

    return sourcePath;
  }

  async createWorkspace(videoId: string): Promise<MediaWorkspace> {
    const rootPath = path.join(this.workRoot, `${videoId}-${randomUUID()}`);
    const hlsPath = path.join(rootPath, "hls");
    const thumbnailPath = path.join(rootPath, "thumbnail.jpg");

    await mkdir(hlsPath, { recursive: true });

    return { rootPath, hlsPath, thumbnailPath };
  }

  async commitWorkspace(input: {
    videoId: string;
    workspace: MediaWorkspace;
    renditions: Array<{
      resolution: string;
      width: number;
      height: number;
      bitrate: number;
    }>;
  }): Promise<CommittedMediaAssets> {
    const hlsObjectPrefix = `hls/${input.videoId}`;
    const thumbnailObjectKey = `thumbnails/${input.videoId}/poster.jpg`;

    await this.storage.uploadDirectory({
      bucket: this.config.bucketHls,
      sourceDirectory: input.workspace.hlsPath,
      keyPrefix: hlsObjectPrefix,
      contentTypeForPath: contentTypeFromPath,
    });
    await this.storage.uploadFile({
      bucket: this.config.bucketHls,
      key: thumbnailObjectKey,
      filePath: input.workspace.thumbnailPath,
      contentType: "image/jpeg",
    });

    return {
      masterPlaylistObjectKey: `${hlsObjectPrefix}/master.m3u8`,
      renditions: await Promise.all(
        input.renditions.map(async (rendition) => ({
          ...rendition,
          playlistObjectKey: `${hlsObjectPrefix}/${rendition.resolution}/index.m3u8`,
          sizeBytes: await directorySizeBytes(
            path.join(input.workspace.hlsPath, rendition.resolution),
          ),
        })),
      ),
      thumbnail: {
        type: "POSTER",
        objectKey: thumbnailObjectKey,
        width: 640,
        height: 360,
      },
    };
  }

  async cleanupWorkspace(workspace: MediaWorkspace): Promise<void> {
    await rm(workspace.rootPath, { force: true, recursive: true });
  }
}

async function directorySizeBytes(directoryPath: string): Promise<bigint> {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  let total = 0n;

  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);

    if (entry.isDirectory()) {
      total += await directorySizeBytes(entryPath);
      continue;
    }

    if (entry.isFile()) {
      total += BigInt((await stat(entryPath)).size);
    }
  }

  return total;
}
