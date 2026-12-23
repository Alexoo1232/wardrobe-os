import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import {
  getMimeTypeFromFilename,
  getStorageService,
  isStorageBucket,
  isValidStorageFilename,
} from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;

  const { path: segments } = await context.params;
  if (!Array.isArray(segments) || segments.length !== 2) {
    return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
  }

  const [bucket, filename] = segments;
  if (!isStorageBucket(bucket) || !isValidStorageFilename(filename)) {
    return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
  }

  const storage = getStorageService();
  let bytes: Buffer | null = null;
  try {
    bytes = await storage.read(bucket, filename);
  } catch {
    return NextResponse.json({ error: "Forbidden path." }, { status: 400 });
  }

  if (!bytes) {
    return NextResponse.json({ error: "Media not found." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": getMimeTypeFromFilename(filename),
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
