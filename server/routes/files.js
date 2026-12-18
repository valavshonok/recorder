import { Router } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs/promises";
import { randomId } from "../state.js";
import { config } from "../config.js";
import { directories, metadataPaths, readJson, saveFilesMetadata, safeStoredPath } from "../storage.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxAdminFileBytes, files: 20 }
});

export function createFilesRouter() {
  const router = Router();

  // User's authorized file list.
  router.get("/files", async (_req, res, next) => {
    try {
      const files = await readJson(metadataPaths.files, []);
      res.json({
        files: files.map(file => ({
          id: file.id,
          filename: file.filename,
          size: file.size,
          createdAt: file.createdAt
        }))
      });
    } catch (error) { next(error); }
  });

  // User download: id is a generated opaque file ID, not a path.
  router.get("/files/:id/download", async (req, res, next) => {
    try {
      const files = await readJson(metadataPaths.files, []);
      const file = files.find(item => item.id === req.params.id);
      if (!file) return res.status(404).json({ error: "Файл не найден" });

      const fullPath = safeStoredPath(directories.files, file.storedName);
      await fs.access(fullPath);
      res.download(fullPath, file.filename);
    } catch (error) {
      if (error.code === "ENOENT") return res.status(404).json({ error: "Файл не найден" });
      next(error);
    }
  });

  return router;
}

// Export upload middleware and helpers for admin routes.
export { upload as adminFileUpload };
