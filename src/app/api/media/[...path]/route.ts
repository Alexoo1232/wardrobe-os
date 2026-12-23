import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import {
  getMimeTypeFromFilename,
  getStorageService,
  isStorageBucket,
  isValidStorageSegment,
} from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;

  const { path: segments } = await context.params;
  if (!Array.isArray(segments) || segments.length !== 3) {
    return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
  }

  const [ownerId, bucket, filename] = segments;
  if (
    !isValidStorageSegment(ownerId) ||
    !isStorageBucket(bucket) ||
    !isValidStorageSegment(filename)
  ) {
    return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
  }

  if (ownerId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const storage = getStorageService();
  let bytes: Buffer | null = null;
  try {
    bytes = await storage.read(ownerId, bucket, filename);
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
