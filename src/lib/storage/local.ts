import fs from "node:fs/promises";
import path from "node:path";
import {
  isStorageBucket,
  isValidStorageFilename,
  parseMediaUrl,
  type StorageBucket,
  type StorageService,
} from "./types";

export class LocalStorageAdapter implements StorageService {
  private readonly rootDir: string;

  constructor(dataDir?: string) {
    const base = dataDir ?? process.env.DATA_DIR ?? "./data";
    this.rootDir = path.resolve(process.cwd(), base, "uploads");
  }

  private resolveSafePath(bucket: StorageBucket, filename: string): string {
    if (!isStorageBucket(bucket)) {
      throw new Error(`Invalid storage bucket: ${bucket}`);
    }
    if (!isValidStorageFilename(filename)) {
      throw new Error(`Invalid storage filename: ${filename}`);
    }
    const bucketDir = path.resolve(this.rootDir, bucket);
    const target = path.resolve(bucketDir, filename);
    if (!target.startsWith(bucketDir + path.sep)) {
      throw new Error("Path traversal attempt rejected");
    }
    return target;
  }

  async save(bucket: StorageBucket, filename: string, data: Buffer): Promise<string> {
    const target = this.resolveSafePath(bucket, filename);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    return `/api/media/${bucket}/${filename}`;
  }

  async read(bucket: StorageBucket, filename: string): Promise<Buffer | null> {
    const target = this.resolveSafePath(bucket, filename);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(bucket: StorageBucket, filename: string): Promise<void> {
    const target = this.resolveSafePath(bucket, filename);
    try {
      await fs.unlink(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  async deleteByUrl(url: string | null | undefined): Promise<void> {
    const parsed = parseMediaUrl(url);
    if (!parsed) return;
    await this.delete(parsed.bucket, parsed.filename);
  }

  async readByUrl(url: string | null | undefined): Promise<Buffer | null> {
    const parsed = parseMediaUrl(url);
    if (!parsed) return null;
    return this.read(parsed.bucket, parsed.filename);
  }

  async exists(bucket: StorageBucket, filename: string): Promise<boolean> {
    const target = this.resolveSafePath(bucket, filename);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }
}
