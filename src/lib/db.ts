import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

declare global {
  var __wardrobePrisma: PrismaClient | undefined;
  var __wardrobePragmaPromise: Promise<void> | undefined;
}

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma: PrismaClient = globalThis.__wardrobePrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__wardrobePrisma = prisma;
}

function ensureSqliteDirectory(): void {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("file:")) return;

  const rawPath = url.slice("file:".length).split("?")[0];
  if (!rawPath) return;

  const resolved = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(process.cwd(), "prisma", rawPath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });
}

export async function ensureSqlitePragmas(): Promise<void> {
  const url = process.env.DATABASE_URL ?? "";
  if (url && !url.startsWith("file:")) return;

  if (!globalThis.__wardrobePragmaPromise) {
    globalThis.__wardrobePragmaPromise = (async () => {
      ensureSqliteDirectory();
      await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
      await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
    })().catch((err) => {
      globalThis.__wardrobePragmaPromise = undefined;
      throw err;
    });
  }

  return globalThis.__wardrobePragmaPromise;
}
