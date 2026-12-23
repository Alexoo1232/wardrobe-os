import { LocalStorageAdapter } from "./local";
import { S3StorageAdapter } from "./s3";
import type { StorageService } from "./types";

declare global {
  var __wardrobeStorage: StorageService | undefined;
}

export function getStorageService(): StorageService {
  if (!globalThis.__wardrobeStorage) {
    const driver = (process.env.STORAGE_DRIVER ?? "local").toLowerCase();
    globalThis.__wardrobeStorage =
      driver === "s3" ? new S3StorageAdapter() : new LocalStorageAdapter();
  }
  return globalThis.__wardrobeStorage;
}

export { getMimeTypeFromFilename, isStorageBucket, isValidStorageFilename, parseMediaUrl } from "./types";
export type { StorageBucket, StorageService } from "./types";
