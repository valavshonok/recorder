import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export const directories = {
  data: config.dataDir,
  files: path.join(config.dataDir, "files"),
  recordings: path.join(config.dataDir, "recordings"),
  temp: path.join(config.dataDir, "temp")
};

export const metadataPaths = {
  files: path.join(config.dataDir, "files.json"),
  recordings: path.join(config.dataDir, "recordings.json")
};

export async function initializeStorage() {
  for (const directory of Object.values(directories)) {
    await fs.mkdir(directory, { recursive: true });
  }

  for (const metadataPath of Object.values(metadataPaths)) {
    try {
      await fs.access(metadataPath);
    } catch {
      await fs.writeFile(metadataPath, "[]", "utf8");
    }
  }
}

export async function readJson(filePath, fallback = []) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function writeJsonAtomic(filePath, value) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(tempPath, filePath);
}

export async function getFilesMetadata() {
  return readJson(metadataPaths.files, []);
}

export async function saveFilesMetadata(items) {
  return writeJsonAtomic(metadataPaths.files, items);
}

export async function getRecordingsMetadata() {
  return readJson(metadataPaths.recordings, []);
}

export async function saveRecordingsMetadata(items) {
  return writeJsonAtomic(metadataPaths.recordings, items);
}

export function safeStoredPath(directory, storedName) {
  if (!storedName || path.basename(storedName) !== storedName || storedName.includes("..")) {
    const error = new Error("Invalid file path");
    error.status = 400;
    throw error;
  }
  return path.join(directory, storedName);
}
