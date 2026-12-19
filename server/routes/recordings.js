import { Router } from "express";
import express from "express";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";

import { randomId } from "../state.js";
import { config } from "../config.js";

import {
  directories,
  metadataPaths,
  readJson,
  saveRecordingsMetadata,
  safeStoredPath,
} from "../storage.js";

const activeRecordings = new Map();

// Принимаем обычное бинарное тело запроса, а не multipart/form-data.
const chunkUpload = express.raw({
  type: ["video/webm", "application/octet-stream"],
  limit: config.maxRecordingChunkBytes,
});

let metadataQueue = Promise.resolve();

function updateMetadata(callback) {
  const operation = metadataQueue.then(async () => {
    const items = await readJson(metadataPaths.recordings, []);
    const result = await callback(items);
    await saveRecordingsMetadata(items);
    return result;
  });

  metadataQueue = operation.catch(() => {});
  return operation;
}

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

function getChunkHash(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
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

      await updateMetadata((items) => {
        items.push(metadata);
      });

      activeRecordings.set(id, {
        userId: req.user.id,
        storedName,
        nextChunk: 0,
        queue: Promise.resolve(),
        hashes: new Map(),
        status: "recording",
      });

      res.status(201).json({
        recordingId: id,
      });
    } catch (error) {
      next(error);
    }
  });

  // UPLOAD BINARY CHUNK
  router.post(
    "/recordings/:recordingId/chunks",
    chunkUpload,
    async (req, res, next) => {
      try {
        const id = req.params.recordingId;
        const active = activeRecordings.get(id);

        if (!active || active.userId !== req.user.id) {
          return res.status(404).json({
            error: "Активная запись не найдена",
          });
        }

        if (active.status !== "recording") {
          return res.status(409).json({
            error: "Запись уже завершается",
          });
        }

        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          return res.status(400).json({
            error: "Не передан фрагмент записи",
          });
        }

        const index = Number(req.get("X-Chunk-Number"));

        if (!Number.isInteger(index) || index < 0) {
          return res.status(400).json({
            error: "Некорректный индекс фрагмента",
          });
        }

        const buffer = req.body;
        const hash = getChunkHash(buffer);

        const operation = active.queue.then(async () => {
          // Повторная отправка уже успешно записанного чанка.
          if (index < active.nextChunk) {
            if (active.hashes.get(index) !== hash) {
              const error = new Error(
                "Повторно отправленный фрагмент отличается от оригинала",
              );
              error.status = 409;
              throw error;
            }

            return;
          }

          // Не принимаем фрагменты с пропущенными индексами.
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

          // Сначала физическая запись, затем обновление счётчиков.
          await fs.appendFile(fullPath, buffer);

          await updateMetadata((items) => {
            const item = items.find((recording) => recording.id === id);

            if (!item) {
              throw new Error("Метаданные записи не найдены");
            }

            item.size += buffer.length;
            item.chunkCount++;
          });

          active.hashes.set(index, hash);
          active.nextChunk++;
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

      // Запрещаем принимать новые чанки.
      active.status = "finalizing";

      // Все ранее принятые чанки должны завершить запись.
      await active.queue;

      const item = await updateMetadata((items) => {
        const recording = items.find((entry) => entry.id === id);

        if (!recording) {
          throw new Error("Метаданные записи не найдены");
        }

        recording.status = "completed";
        recording.completedAt = new Date().toISOString();

        return recording;
      });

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
