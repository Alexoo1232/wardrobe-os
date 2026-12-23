import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  buildMediaUrl,
  getMimeTypeFromFilename,
  isStorageBucket,
  isValidStorageSegment,
  parseMediaUrl,
  type PresignedUploadResult,
  type StorageBucket,
  type StorageService,
} from "./types";

export class S3R2StorageAdapter implements StorageService {
  readonly driver: "r2" | "s3";
  readonly supportsPresignedUploads = true;
  private readonly bucketName: string;
  private readonly client: S3Client;

  constructor(driver: "r2" | "s3" = "s3") {
    this.driver = driver;
    const bucket = process.env.S3_BUCKET?.trim();
    const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
    const endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
    const region = process.env.S3_REGION?.trim() || "auto";

    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error(
        "S3R2StorageAdapter requires S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY."
      );
    }

    this.bucketName = bucket;
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle: Boolean(endpoint),
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  private buildKey(userId: string, bucket: StorageBucket, filename: string): string {
    if (!isValidStorageSegment(userId) || !isStorageBucket(bucket) || !isValidStorageSegment(filename)) {
      throw new Error("Invalid S3 object key segments");
    }
    return `${userId}/${bucket}/${filename}`;
  }

  async save(userId: string, bucket: StorageBucket, filename: string, data: Buffer): Promise<string> {
    const key = this.buildKey(userId, bucket, filename);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: data,
        ContentType: getMimeTypeFromFilename(filename),
      })
    );
    return buildMediaUrl(userId, bucket, filename);
  }

  async read(userId: string, bucket: StorageBucket, filename: string): Promise<Buffer | null> {
    const key = this.buildKey(userId, bucket, filename);
    try {
      const resp = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucketName, Key: key })
      );
      if (!resp.Body) return null;
      const bytes = await resp.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === "NoSuchKey" || name === "NotFound") return null;
      throw err;
    }
  }

  async delete(userId: string, bucket: StorageBucket, filename: string): Promise<void> {
    const key = this.buildKey(userId, bucket, filename);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: key }));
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
    const key = this.buildKey(userId, bucket, filename);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucketName, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  async createPresignedUploadUrl(params: {
    userId: string;
    bucket: StorageBucket;
    filename: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedUploadResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const key = this.buildKey(params.userId, params.bucket, params.filename);
    const cmd = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      ContentType: params.contentType,
    });
    const uploadUrl = await getSignedUrl(this.client, cmd, { expiresIn: expiresInSeconds });
    return {
      uploadUrl,
      mediaUrl: buildMediaUrl(params.userId, params.bucket, params.filename),
      key,
      headers: { "Content-Type": params.contentType },
      expiresInSeconds,
    };
  }
}
