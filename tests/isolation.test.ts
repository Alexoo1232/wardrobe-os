import crypto from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DELETE as deleteGarment,
  GET as getGarment,
  PATCH as patchGarment,
} from "@/app/api/garments/[id]/route";
import { POST as studioRemakePost } from "@/app/api/garments/[id]/studio-remake/route";
import { GET as getMedia } from "@/app/api/media/[...path]/route";
import { GET as getOutfit } from "@/app/api/outfits/[id]/route";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getStorageService } from "@/lib/storage";

describe("Strict Multi-User Data & Media Isolation", () => {
  const createdUserIds: string[] = [];
  let userAId = "";
  let userACookie = "";
  let userBCookie = "";
  let userAGarmentId = "";
  let userAOutfitId = "";
  let userAMediaFilename = "";

  beforeAll(async () => {
    await ensureSqlitePragmas();
    process.env.DEV_AUTH_BYPASS = "false";
    process.env.NEXT_PUBLIC_STUDIO_REMAKE_MODE = "credits";

    const userA = await prisma.user.create({
      data: {
        email: `iso-a-${crypto.randomUUID()}@test.local`,
        name: "User A",
        creditBalance: 5,
      },
    });
    const userB = await prisma.user.create({
      data: {
        email: `iso-b-${crypto.randomUUID()}@test.local`,
        name: "User B",
        creditBalance: 5,
      },
    });
    userAId = userA.id;
    createdUserIds.push(userA.id, userB.id);

    userACookie = `${SESSION_COOKIE_NAME}=${await createSessionToken(userA.id)}`;
    userBCookie = `${SESSION_COOKIE_NAME}=${await createSessionToken(userB.id)}`;

    const png = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 1 } },
    })
      .png()
      .toBuffer();

    userAMediaFilename = `iso-${crypto.randomUUID().slice(0, 8)}.png`;
    const storage = getStorageService();
    const mediaUrl = await storage.save(userA.id, "originals", userAMediaFilename, png);

    const garment = await prisma.garment.create({
      data: {
        userId: userA.id,
        name: "User A Private Jacket",
        category: "OUTERWEAR",
        primaryColor: "BLACK",
        colorHex: "#111111",
        secondaryColors: "[]",
        seasons: '["AUTUMN"]',
        formality: "CASUAL",
        tags: "[]",
        originalImageUrl: mediaUrl,
        activeImageUrl: mediaUrl,
        assetTier: "FREE_CUTOUT",
        processingStatus: "READY",
      },
    });
    userAGarmentId = garment.id;

    const outfit = await prisma.outfit.create({
      data: {
        userId: userA.id,
        name: "User A Private Outfit",
        seasons: '["AUTUMN"]',
        items: {
          create: [{ garmentId: garment.id, slot: "OUTERWEAR", posX: 50, posY: 50, scale: 1, zIndex: 1 }],
        },
      },
    });
    userAOutfitId = outfit.id;
  });

  afterAll(async () => {
    const storage = getStorageService();
    await storage.delete(userAId, "originals", userAMediaFilename).catch(() => {});
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it("allows User A to read their own garment and private media", async () => {
    const gRes = await getGarment(
      new Request(`http://localhost/api/garments/${userAGarmentId}`, {
        headers: { Cookie: userACookie },
      }),
      { params: Promise.resolve({ id: userAGarmentId }) }
    );
    expect(gRes.status).toBe(200);

    const mRes = await getMedia(
      new Request(`http://localhost/api/media/${userAId}/originals/${userAMediaFilename}`, {
        headers: { Cookie: userACookie },
      }),
      { params: Promise.resolve({ path: [userAId, "originals", userAMediaFilename] }) }
    );
    expect(mRes.status).toBe(200);
    expect(mRes.headers.get("cache-control")).toBe("private, max-age=86400");
  });

  it("blocks User B from viewing, modifying, remaking, or deleting User A's garment, outfit, and media", async () => {
    const viewGarment = await getGarment(
      new Request(`http://localhost/api/garments/${userAGarmentId}`, {
        headers: { Cookie: userBCookie },
      }),
      { params: Promise.resolve({ id: userAGarmentId }) }
    );
    expect(viewGarment.status).toBe(404);

    const editGarment = await patchGarment(
      new Request(`http://localhost/api/garments/${userAGarmentId}`, {
        method: "PATCH",
        headers: { Cookie: userBCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      { params: Promise.resolve({ id: userAGarmentId }) }
    );
    expect(editGarment.status).toBe(404);

    const remakeGarment = await studioRemakePost(
      new Request(`http://localhost/api/garments/${userAGarmentId}/studio-remake`, {
        method: "POST",
        headers: { Cookie: userBCookie, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: userAGarmentId }) }
    );
    expect(remakeGarment.status).toBe(404);

    const delGarment = await deleteGarment(
      new Request(`http://localhost/api/garments/${userAGarmentId}`, {
        method: "DELETE",
        headers: { Cookie: userBCookie },
      }),
      { params: Promise.resolve({ id: userAGarmentId }) }
    );
    expect(delGarment.status).toBe(404);

    const viewOutfit = await getOutfit(
      new Request(`http://localhost/api/outfits/${userAOutfitId}`, {
        headers: { Cookie: userBCookie },
      }),
      { params: Promise.resolve({ id: userAOutfitId }) }
    );
    expect(viewOutfit.status).toBe(404);

    const stealMedia = await getMedia(
      new Request(`http://localhost/api/media/${userAId}/originals/${userAMediaFilename}`, {
        headers: { Cookie: userBCookie },
      }),
      { params: Promise.resolve({ path: [userAId, "originals", userAMediaFilename] }) }
    );
    expect(stealMedia.status).toBe(403);
  });
});
