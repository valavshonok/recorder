import { Router } from "express";
import multer from "multer";
import fs from "node:fs/promises";
import path from "node:path";
import { randomId } from "../state.js";
import { config } from "../config.js";
import {
  directories, metadataPaths, readJson, saveRecordingsMetadata, safeStoredPath
} from "../storage.js";

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxRecordingChunkBytes, files: 1 }
});

const activeRecordings = new Map();

function safeName(value) {
  return String(value || "user")
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .replace(/\s+/g, "_")
    .slice(0, 80) || "user";
}

async function findRecording(id) {
  const items = await readJson(metadataPaths.recordings, []);
  return items.find(item => item.id === id);
}

export function createRecordingsRouter() {
  const router = Router();

  router.post("/recordings/start", async (req, res, next) => {
    try {
      const id = randomId("rec");
      const createdAt = new Date().toISOString();
      const filename = `${safeName(req.user.name)}_${Date.now()}_${id}.webm`;
      const storedName = `${id}.webm`;
      const fullPath = safeStoredPath(directories.recordings, storedName);

      await fs.writeFile(fullPath, Buffer.alloc(0), { flag: "wx" });

      const metadata = {
        id,
        userId: req.user.id,
        userName: req.user.name,
        filename,
        storedName,
        mimeType: String(req.body?.mimeType || "video/webm").slice(0, 100),
        size: 0,
        createdAt,
        completedAt: null,
        status: "recording",
        chunkCount: 0
      };

      const items = await readJson(metadataPaths.recordings, []);
      items.push(metadata);
      await saveRecordingsMetadata(items);

      activeRecordings.set(id, {
        userId: req.user.id,
        storedName,
        nextChunk: 0,
        queue: Promise.resolve()
      });

      res.status(201).json({ recordingId: id });
    } catch (error) { next(error); }
  });

  router.post("/recordings/:recordingId/chunks", chunkUpload.single("chunk"), async (req, res, next) => {
    try {
      const id = req.params.recordingId;
      const active = activeRecordings.get(id);
      const metadata = await findRecording(id);

      if (!metadata || metadata.userId !== req.user.id || !active || active.userId !== req.user.id) {
        return res.status(404).json({ error: "Активная запись не найдена" });
      }
      if (!req.file) return res.status(400).json({ error: "Не передан фрагмент записи" });

      const index = Number(req.body?.index);
      if (!Number.isInteger(index) || index < 0) {
        return res.status(400).json({ error: "Некорректный индекс фрагмента" });
      }

      // Serialize writes per recording and enforce strict chunk order.
      const operation = active.queue.then(async () => {
        if (index !== active.nextChunk) {
          const error = new Error(`Ожидался фрагмент ${active.nextChunk}, получен ${index}`);
          error.status = 409;
          throw error;
        }

        const fullPath = safeStoredPath(directories.recordings, active.storedName);
        await fs.appendFile(fullPath, req.file.buffer);
        active.nextChunk++;

        const items = await readJson(metadataPaths.recordings, []);
        const item = items.find(recording => recording.id === id);
        if (item) {
          item.size += req.file.size;
          item.chunkCount++;
          await saveRecordingsMetadata(items);
        }
      });

      active.queue = operation.catch(() => {});
      await operation;

      res.json({ success: true, index });
    } catch (error) { next(error); }
  });

  router.post("/recordings/:recordingId/finalize", async (req, res, next) => {
    try {
      const id = req.params.recordingId;
      const active = activeRecordings.get(id);
      const metadata = await findRecording(id);

      if (!metadata || metadata.userId !== req.user.id || !active || active.userId !== req.user.id) {
        return res.status(404).json({ error: "Запись не найдена" });
      }

      await active.queue;

      const items = await readJson(metadataPaths.recordings, []);
      const item = items.find(recording => recording.id === id);
      if (item) {
        item.status = "completed";
        item.completedAt = new Date().toISOString();
        await saveRecordingsMetadata(items);
      }

      activeRecordings.delete(id);
      res.json({ success: true, recordingId: id });
    } catch (error) { next(error); }
  });

  // Admin router uses these metadata paths and checks ownership at the user API boundary.
  return router;
}

export { activeRecordings };
