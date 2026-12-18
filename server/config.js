import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const adminSecretPath =
  process.env.ADMIN_SECRET_PATH || "7fK29xQm8Lp4Vn2Za6RtYw3Hs9Ec";

if (!/^[A-Za-z0-9_-]{20,128}$/.test(adminSecretPath)) {
  throw new Error(
    "ADMIN_SECRET_PATH must be 20-128 characters: letters, numbers, _ or -",
  );
}

export const config = {
  host: process.env.HOST || "0.0.0.0",
  port: positiveNumber(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || "development",
  adminSecretPath,
  externalSystemUrl: "https://official.contest.yandex.ru/contest/105743/",
  dataDir: path.resolve(projectRoot, process.env.DATA_DIR || "./data"),
  publicDir: path.resolve(projectRoot, process.env.PUBLIC_DIR || "./public"),
  maxAdminFileBytes:
    positiveNumber(process.env.MAX_ADMIN_FILE_MB, 100) * 1024 * 1024,
  maxRecordingChunkBytes:
    positiveNumber(process.env.MAX_RECORDING_CHUNK_MB, 20) * 1024 * 1024,
  pairingTtlMs: positiveNumber(process.env.PAIRING_TTL_SECONDS, 300) * 1000,
};
