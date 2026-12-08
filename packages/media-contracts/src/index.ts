export const mediaProcessingQueueName = "media-processing";
export const mediaProcessingJobName = "inspect-and-transcode-video";
export const uploadCleanupJobName = "cleanup-abandoned-uploads";

export type MediaProcessingJob = {
  videoId: string;
  sourceObjectKey: string;
  sourceChecksumSha256: string;
  sourceSizeBytes: string;
  enqueuedAt: string;
};

export type UploadCleanupJob = {
  requestedAt?: string;
};

export type HlsRenditionProfile = {
  resolution: string;
  width: number;
  height: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
};

export const initialHlsRenditionProfiles: HlsRenditionProfile[] = [
  {
    resolution: "360p",
    width: 640,
    height: 360,
    videoBitrateKbps: 800,
    audioBitrateKbps: 96,
  },
  {
    resolution: "480p",
    width: 854,
    height: 480,
    videoBitrateKbps: 1_200,
    audioBitrateKbps: 128,
  },
  {
    resolution: "720p",
    width: 1_280,
    height: 720,
    videoBitrateKbps: 2_500,
    audioBitrateKbps: 128,
  },
];
