export const STORAGE_BUCKETS = ["originals", "processed", "previews"] as const;
export type StorageBucket = (typeof STORAGE_BUCKETS)[number];

export function isStorageBucket(value: string): value is StorageBucket {
  return (STORAGE_BUCKETS as readonly string[]).includes(value);
}

export interface StorageService {
  /** Save bytes under `{bucket}/{filename}` and return the public/API media URL */
  save(bucket: StorageBucket, filename: string, data: Buffer): Promise<string>;
  /** Read bytes from `{bucket}/{filename}` or null if missing */
  read(bucket: StorageBucket, filename: string): Promise<Buffer | null>;
  /** Delete `{bucket}/{filename}` if it exists */
  delete(bucket: StorageBucket, filename: string): Promise<void>;
  /** Delete from a stored media URL like `/api/media/originals/foo.jpg` */
  deleteByUrl(url: string | null | undefined): Promise<void>;
  /** Read from a stored media URL like `/api/media/processed/foo.png` */
  readByUrl(url: string | null | undefined): Promise<Buffer | null>;
  /** Check existence */
  exists(bucket: StorageBucket, filename: string): Promise<boolean>;
}

export function parseMediaUrl(url: string | null | undefined): { bucket: StorageBucket; filename: string } | null {
  if (!url || !url.startsWith("/api/media/")) return null;
  const rest = url.slice("/api/media/".length).split("?")[0];
  const parts = rest.split("/");
  if (parts.length !== 2) return null;
  const [bucket, filename] = parts;
  if (!isStorageBucket(bucket) || !isValidStorageFilename(filename)) return null;
  return { bucket, filename };
}

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export function isValidStorageFilename(filename: string): boolean {
  if (!filename || filename.length > 180) return false;
  if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) return false;
  return SAFE_FILENAME_RE.test(filename);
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
