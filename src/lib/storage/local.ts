import fs from "node:fs/promises";
import path from "node:path";
import {
  buildMediaUrl,
  isStorageBucket,
  isValidStorageSegment,
  parseMediaUrl,
  type StorageBucket,
  type StorageService,
} from "./types";

export class LocalStorageAdapter implements StorageService {
  readonly driver = "local" as const;
  readonly supportsPresignedUploads = false;
  private readonly rootDir: string;

  constructor(dataDir?: string) {
    const base = dataDir ?? process.env.DATA_DIR ?? "./data";
    this.rootDir = path.resolve(process.cwd(), base, "uploads");
  }

  private resolveSafePath(userId: string, bucket: StorageBucket, filename: string): string {
    if (!isValidStorageSegment(userId)) {
      throw new Error("Invalid userId segment");
    }
    if (!isStorageBucket(bucket)) {
      throw new Error(`Invalid storage bucket: ${bucket}`);
    }
    if (!isValidStorageSegment(filename)) {
      throw new Error(`Invalid storage filename: ${filename}`);
    }
    const bucketDir = path.resolve(this.rootDir, userId, bucket);
    const target = path.resolve(bucketDir, filename);
    if (!bucketDir.startsWith(this.rootDir + path.sep) || !target.startsWith(bucketDir + path.sep)) {
      throw new Error("Path traversal attempt rejected");
    }
    return target;
  }

  async save(userId: string, bucket: StorageBucket, filename: string, data: Buffer): Promise<string> {
    const target = this.resolveSafePath(userId, bucket, filename);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    return buildMediaUrl(userId, bucket, filename);
  }

  async read(userId: string, bucket: StorageBucket, filename: string): Promise<Buffer | null> {
    const target = this.resolveSafePath(userId, bucket, filename);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(userId: string, bucket: StorageBucket, filename: string): Promise<void> {
    const target = this.resolveSafePath(userId, bucket, filename);
    try {
      await fs.unlink(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  async deleteByUrl(url: string | null | undefined, expectedUserId: string): Promise<void> {
    const parsed = parseMediaUrl(url);
    if (!parsed || parsed.userId !== expectedUserId) return;
    await this.delete(parsed.userId, parsed.bucket, parsed.filename);
  }

  async readByUrl(url: string | null | undefined, expectedUserId: string): Promise<Buffer | null> {
    const parsed = parseMediaUrl(url);
    if (!parsed || parsed.userId !== expectedUserId) return null;
    return this.read(parsed.userId, parsed.bucket, parsed.filename);
  }

  async exists(userId: string, bucket: StorageBucket, filename: string): Promise<boolean> {
    const target = this.resolveSafePath(userId, bucket, filename);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }
}
