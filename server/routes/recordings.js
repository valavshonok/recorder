import { Router } from "express";
import multer from "multer";
import fs from "node:fs/promises";
import { randomId } from "../state.js";
import { config } from "../config.js";

import {
  directories,
  metadataPaths,
  readJson,
  saveRecordingsMetadata,
  safeStoredPath,
} from "../storage.js";

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxRecordingChunkBytes,
    files: 1,
  },
});

const activeRecordings = new Map();

function safeName(value) {
  return (
    String(value || "user")
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}._ -]/gu, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80) || "user"
  );
}

async function findRecording(id) {
  const items = await readJson(metadataPaths.recordings, []);
  return items.find((item) => item.id === id);
}

export function createRecordingsRouter() {
  const router = Router();

  // START RECORDING
  router.post("/recordings/start", async (req, res, next) => {
    try {
      const id = randomId("rec");

      const createdAt = new Date().toISOString();

      const filename = `${safeName(req.user.name)}_${Date.now()}_${id}.webm`;

      const storedName = `${id}.webm`;

      const fullPath = safeStoredPath(directories.recordings, storedName);

      await fs.writeFile(fullPath, Buffer.alloc(0), {
        flag: "wx",
      });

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
        chunkCount: 0,
      };

      const items = await readJson(metadataPaths.recordings, []);

      items.push(metadata);

      await saveRecordingsMetadata(items);

      activeRecordings.set(id, {
        userId: req.user.id,
        storedName,
        nextChunk: 0,
        queue: Promise.resolve(),
        status: "recording",
      });

      res.status(201).json({
        recordingId: id,
      });
    } catch (error) {
      next(error);
    }
  });

  // UPLOAD CHUNK
  router.post(
    "/recordings/:recordingId/chunks",
    chunkUpload.single("chunk"),
    async (req, res, next) => {
      try {
        const id = req.params.recordingId;

        const active = activeRecordings.get(id);

        const metadata = await findRecording(id);

        if (
          !metadata ||
          metadata.userId !== req.user.id ||
          !active ||
          active.userId !== req.user.id
        ) {
          return res.status(404).json({
            error: "Активная запись не найдена",
          });
        }

        if (active.status !== "recording") {
          return res.status(409).json({
            error: "Запись уже завершается",
          });
        }

        if (!req.file) {
          return res.status(400).json({
            error: "Не передан фрагмент записи",
          });
        }

        const index = Number(req.body?.index);

        if (!Number.isInteger(index) || index < 0) {
          return res.status(400).json({
            error: "Некорректный индекс фрагмента",
          });
        }

        // Проверяем порядок и сериализуем операции записи.
        const operation = active.queue.then(async () => {
          if (active.status !== "recording") {
            const error = new Error("Запись уже завершается");

            error.status = 409;
            throw error;
          }

          if (index !== active.nextChunk) {
            const error = new Error(
              `Ожидался фрагмент ${active.nextChunk}, получен ${index}`,
            );

            error.status = 409;
            throw error;
          }

          const fullPath = safeStoredPath(
            directories.recordings,
            active.storedName,
          );

          await fs.appendFile(fullPath, req.file.buffer);

          active.nextChunk++;

          const items = await readJson(metadataPaths.recordings, []);

          const item = items.find((recording) => recording.id === id);

          if (item) {
            item.size += req.file.size;
            item.chunkCount++;

            await saveRecordingsMetadata(items);
          }
        });

        active.queue = operation.catch(() => {});

        await operation;

        res.json({
          success: true,
          index,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // FINALIZE RECORDING
  router.post("/recordings/:recordingId/finalize", async (req, res, next) => {
    try {
      const id = req.params.recordingId;

      const metadata = await findRecording(id);

      if (!metadata || metadata.userId !== req.user.id) {
        return res.status(404).json({
          error: "Запись не найдена",
        });
      }

      // Повторный finalize уже завершённой записи.
      if (metadata.status === "completed") {
        return res.json({
          success: true,
          recordingId: id,
          chunkCount: metadata.chunkCount,
          size: metadata.size,
        });
      }

      const active = activeRecordings.get(id);

      if (!active || active.userId !== req.user.id) {
        return res.status(404).json({
          error: "Активная запись не найдена",
        });
      }

      // Блокируем новые чанки.
      if (active.status === "recording") {
        active.status = "finalizing";
      }

      // Дожидаемся всех принятых чанков.
      await active.queue;

      const items = await readJson(metadataPaths.recordings, []);

      const item = items.find((recording) => recording.id === id);

      if (!item) {
        throw new Error("Метаданные записи не найдены");
      }

      item.status = "completed";
      item.completedAt = new Date().toISOString();

      await saveRecordingsMetadata(items);

      active.status = "completed";

      activeRecordings.delete(id);

      res.json({
        success: true,
        recordingId: id,
        chunkCount: item.chunkCount,
        size: item.size,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export { activeRecordings };
