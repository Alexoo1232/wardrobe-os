export const STORAGE_BUCKETS = ["originals", "cutouts", "studio", "previews"] as const;
export type StorageBucket = (typeof STORAGE_BUCKETS)[number];

export function isStorageBucket(value: string): value is StorageBucket {
  return (STORAGE_BUCKETS as readonly string[]).includes(value);
}

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

export function isValidStorageSegment(segment: string): boolean {
  if (!segment || segment.length > 180) return false;
  if (segment.includes("..") || segment.includes("/") || segment.includes("\\")) return false;
  return SAFE_SEGMENT_RE.test(segment);
}

export interface PresignedUploadResult {
  uploadUrl: string;
  mediaUrl: string;
  key: string;
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export interface StorageService {
  readonly driver: "local" | "r2" | "s3";
  readonly supportsPresignedUploads: boolean;
  save(userId: string, bucket: StorageBucket, filename: string, data: Buffer): Promise<string>;
  read(userId: string, bucket: StorageBucket, filename: string): Promise<Buffer | null>;
  delete(userId: string, bucket: StorageBucket, filename: string): Promise<void>;
  deleteByUrl(url: string | null | undefined, expectedUserId: string): Promise<void>;
  readByUrl(url: string | null | undefined, expectedUserId: string): Promise<Buffer | null>;
  exists(userId: string, bucket: StorageBucket, filename: string): Promise<boolean>;
  createPresignedUploadUrl?(params: {
    userId: string;
    bucket: StorageBucket;
    filename: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadResult>;
}

export interface ParsedMediaUrl {
  userId: string;
  bucket: StorageBucket;
  filename: string;
}

export function parseMediaUrl(url: string | null | undefined): ParsedMediaUrl | null {
  if (!url || !url.startsWith("/api/media/")) return null;
  const rest = url.slice("/api/media/".length).split("?")[0];
  const parts = rest.split("/");
  if (parts.length !== 3) return null;
  const [userId, bucket, filename] = parts;
  if (
    !isValidStorageSegment(userId) ||
    !isStorageBucket(bucket) ||
    !isValidStorageSegment(filename)
  ) {
    return null;
  }
  return { userId, bucket, filename };
}

export function buildMediaUrl(userId: string, bucket: StorageBucket, filename: string): string {
  return `/api/media/${userId}/${bucket}/${filename}`;
}

export function getMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".heif")) return "image/heif";
  return "application/octet-stream";
}
