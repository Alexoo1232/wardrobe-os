import { LocalStorageAdapter } from "./local";
import { S3R2StorageAdapter } from "./s3";
import type { StorageService } from "./types";

declare global {
  var __wardrobeStorage: StorageService | undefined;
}

export function getStorageService(): StorageService {
  const driver = (process.env.STORAGE_DRIVER ?? "local").toLowerCase();
  const desired = driver === "r2" || driver === "s3" ? driver : "local";

  if (!globalThis.__wardrobeStorage || globalThis.__wardrobeStorage.driver !== desired) {
    globalThis.__wardrobeStorage =
      desired === "r2" || desired === "s3"
        ? new S3R2StorageAdapter(desired)
        : new LocalStorageAdapter();
  }
  return globalThis.__wardrobeStorage;
}

export {
  buildMediaUrl,
  getMimeTypeFromFilename,
  isStorageBucket,
  isValidStorageSegment,
  parseMediaUrl,
} from "./types";
export type { PresignedUploadResult, StorageBucket, StorageService } from "./types";
