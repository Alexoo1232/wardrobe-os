import type { StorageBucket, StorageService } from "./types";

/**
 * S3 / Cloudflare R2 compatible adapter stub implementing StorageService.
 * To enable in production, install `@aws-sdk/client-s3`, implement the methods
 * using PutObject/GetObject/DeleteObject/HeadObject, and set STORAGE_DRIVER="s3".
 */
export class S3StorageAdapter implements StorageService {
  private readonly bucketName: string;

  constructor() {
    this.bucketName = process.env.S3_BUCKET ?? "";
    if (!this.bucketName) {
      throw new Error("S3StorageAdapter requires S3_BUCKET, S3_ENDPOINT/S3_REGION, and credentials.");
    }
  }

  async save(_bucket: StorageBucket, _filename: string, _data: Buffer): Promise<string> {
    throw new Error("S3StorageAdapter.save is not wired up yet. Install @aws-sdk/client-s3 or use STORAGE_DRIVER=local.");
  }

  async read(_bucket: StorageBucket, _filename: string): Promise<Buffer | null> {
    throw new Error("S3StorageAdapter.read is not wired up yet.");
  }

  async delete(_bucket: StorageBucket, _filename: string): Promise<void> {
    throw new Error("S3StorageAdapter.delete is not wired up yet.");
  }

  async deleteByUrl(_url: string | null | undefined): Promise<void> {
    throw new Error("S3StorageAdapter.deleteByUrl is not wired up yet.");
  }

  async readByUrl(_url: string | null | undefined): Promise<Buffer | null> {
    throw new Error("S3StorageAdapter.readByUrl is not wired up yet.");
  }

  async exists(_bucket: StorageBucket, _filename: string): Promise<boolean> {
    throw new Error("S3StorageAdapter.exists is not wired up yet.");
  }
}
