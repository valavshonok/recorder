import { Router } from "express";
import multer from "multer";
import fs from "node:fs/promises";
import {
  randomId,
  randomToken,
  users,
  tokenToUser,
  createUser,
  adminUser,
  publicUser,
  pairings,
  challenges,
  cleanupExpiredPairings,
} from "../state.js";
import { config } from "../config.js";
import {
  directories,
  metadataPaths,
  readJson,
  saveFilesMetadata,
  saveRecordingsMetadata,
  safeStoredPath,
} from "../storage.js";
import { activeRecordings } from "./recordings.js";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createReadStream } from "node:fs";

const execFileAsync = promisify(execFile);

const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxAdminFileBytes, files: 20 },
});

function safeOriginalFilename(value) {
  let filename = String(value || "file");

  // Восстанавливаем UTF-8, если Multer декодировал имя как Latin-1.
  if (/[\u0080-\u00FF]/.test(filename)) {
    const decoded = Buffer.from(filename, "latin1").toString("utf8");

    // Используем результат, только если он действительно корректный UTF-8.
    if (!decoded.includes("\uFFFD")) {
      filename = decoded;
    }
  }

  const base = filename.replace(/[\\/]/g, "_").replace(/\.\./g, "_").trim();

  return base.slice(0, 180) || "file";
}
function findUser(id) {
  return users.get(id);
}

export function createAdminRouter() {
  const router = Router();

  // USERS
  router.get("/users", (_req, res) => {
    res.json({ users: [...users.values()].map(adminUser) });
  });

  router.post("/users/import", (req, res) => {
    const input = req.body?.users;
    if (!Array.isArray(input) || input.length === 0) {
      return res
        .status(400)
        .json({ error: "Передан пустой список пользователей" });
    }
    if (input.length > 1000) {
      return res.status(413).json({
        error: "За один раз можно импортировать не более 1000 пользователей",
      });
    }

    const created = [];
    const errors = [];

    input.forEach((item, index) => {
      const name = String(item?.name || "").trim();
      const login = String(item?.login || "").trim();
      const password = String(item?.password ?? "");

      if (!name || !login || !password) {
        errors.push({
          line: index + 1,
          error: "ФИО, логин и пароль обязательны",
        });
        return;
      }

      created.push(adminUser(createUser({ name, login, password })));
    });

    res.status(201).json({
      created: created.length,
      users: created,
      errors,
    });
  });

  router.patch("/users/:id", (req, res) => {
    const user = findUser(req.params.id);
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    const { name, login, password } = req.body || {};
    if (name !== undefined) {
      if (!String(name).trim())
        return res.status(400).json({ error: "ФИО не может быть пустым" });
      user.name = String(name).trim();
    }
    if (login !== undefined) {
      if (!String(login).trim())
        return res.status(400).json({ error: "Логин не может быть пустым" });
      user.login = String(login).trim();
    }
    if (password !== undefined) {
      if (!String(password))
        return res.status(400).json({ error: "Пароль не может быть пустым" });
      user.password = String(password);
    }

    res.json({ success: true, user: adminUser(user) });
  });

  router.delete("/users/:id", (req, res) => {
    const user = findUser(req.params.id);
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    if (user.token) tokenToUser.delete(user.token);
    users.delete(user.id);

    // Invalidate outstanding pairings for this user.
    for (const [id, pairing] of pairings) {
      if (pairing.userId === user.id) {
        challenges.delete(pairing.challenge);
        pairings.delete(id);
      }
    }

    res.json({ success: true });
  });

  router.delete("/users", (req, res) => {
    const deleted = users.size;

    // Удаляем токены всех пользователей.
    for (const user of users.values()) {
      if (user.token) {
        tokenToUser.delete(user.token);
      }
    }

    // Удаляем все ожидающие QR-регистрации.
    for (const [id, pairing] of pairings) {
      challenges.delete(pairing.challenge);
      pairings.delete(id);
    }

    // Удаляем всех пользователей.
    users.clear();

    res.json({
      success: true,
      deleted,
    });
  });

  // FILES
  router.get("/files", async (_req, res, next) => {
    try {
      const files = await readJson(metadataPaths.files, []);
      res.json({
        files: files.map((file) => ({
          id: file.id,
          filename: file.filename,
          size: file.size,
          modifiedAt: file.modifiedAt || file.createdAt,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/files/upload",
    fileUpload.array("files", 20),
    async (req, res, next) => {
      try {
        if (!req.files?.length)
          return res.status(400).json({ error: "Не выбраны файлы" });

        const files = await readJson(metadataPaths.files, []);
        const added = [];

        for (const uploaded of req.files) {
          const id = randomId("file");
          const storedName = `${id}.bin`;
          await fs.writeFile(
            safeStoredPath(directories.files, storedName),
            uploaded.buffer,
            { flag: "wx" },
          );

          const item = {
            id,
            filename: safeOriginalFilename(uploaded.originalname),
            storedName,
            size: uploaded.size,
            mimeType: uploaded.mimetype,
            createdAt: new Date().toISOString(),
          };

          files.push(item);
          added.push({ id: item.id, filename: item.filename, size: item.size });
        }

        await saveFilesMetadata(files);
        res.status(201).json({ uploaded: added.length, files: added });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/files/:filename/download", async (req, res, next) => {
    try {
      const filename = req.params.filename;
      const files = await readJson(metadataPaths.files, []);
      const file = files.find(
        (item) => item.filename === filename || item.id === filename,
      );
      if (!file) return res.status(404).json({ error: "Файл не найден" });

      const fullPath = safeStoredPath(directories.files, file.storedName);
      await fs.access(fullPath);
      res.download(fullPath, file.filename);
    } catch (error) {
      if (error.code === "ENOENT")
        return res.status(404).json({ error: "Файл не найден" });
      next(error);
    }
  });

  router.delete("/files/:filename", async (req, res, next) => {
    try {
      const files = await readJson(metadataPaths.files, []);
      const index = files.findIndex(
        (item) =>
          item.filename === req.params.filename ||
          item.id === req.params.filename,
      );
      if (index < 0) return res.status(404).json({ error: "Файл не найден" });

      const [file] = files.splice(index, 1);
      await fs.rm(safeStoredPath(directories.files, file.storedName), {
        force: true,
      });
      await saveFilesMetadata(files);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/files", async (_req, res, next) => {
    try {
      const files = await readJson(metadataPaths.files, []);
      for (const file of files) {
        await fs.rm(safeStoredPath(directories.files, file.storedName), {
          force: true,
        });
      }
      await saveFilesMetadata([]);
      res.json({ success: true, deleted: files.length });
    } catch (error) {
      next(error);
    }
  });

  // QR REGISTRATION. The QR contains only a short-lived, one-time challenge.
  router.post("/registration/inspect", (req, res) => {
    cleanupExpiredPairings();

    const challenge = String(req.body?.challenge || "");
    const pairingId = challenges.get(challenge);
    const pairing = pairingId ? pairings.get(pairingId) : null;

    if (
      !pairing ||
      pairing.status !== "pending" ||
      pairing.expiresAt <= Date.now()
    ) {
      return res
        .status(404)
        .json({ error: "QR-код недействителен или срок его действия истёк" });
    }

    // Consume challenge immediately: it cannot be scanned again.
    challenges.delete(challenge);
    pairing.status = "scanned";
    pairing.scannedAt = new Date().toISOString();

    const user = users.get(pairing.userId);
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    res.json({ pairingId: pairing.pairingId, user: publicUser(user) });
  });

  router.post("/registration/approve", (req, res) => {
    cleanupExpiredPairings();

    const pairingId = String(req.body?.pairingId || "");
    const pairing = pairings.get(pairingId);

    if (!pairing || pairing.expiresAt <= Date.now()) {
      return res
        .status(404)
        .json({ error: "Запрос регистрации не найден или истёк" });
    }
    if (pairing.status !== "scanned") {
      return res
        .status(409)
        .json({ error: "QR-код ещё не был проверен или уже обработан" });
    }

    const user = users.get(pairing.userId);
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    // Rotate token on successful device registration.
    if (user.token) tokenToUser.delete(user.token);
    user.token = randomToken(32);
    tokenToUser.set(user.token, user.id);

    pairing.status = "approved";
    pairing.approvedAt = new Date().toISOString();

    res.json({ success: true, user: publicUser(user) });
  });

  // RECORDINGS
  router.get("/recordings", async (_req, res, next) => {
    try {
      const recordings = await readJson(metadataPaths.recordings, []);
      res.json({
        recordings: recordings.map((item) => ({
          id: item.id,
          userName: item.userName,
          filename: item.filename,
          size: item.size,
          createdAt: item.createdAt,
          status: item.status,
          chunkCount: item.chunkCount,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/recordings/:id/download", async (req, res, next) => {
    let tempPath = null;
    let cleaned = false;

    const cleanup = async () => {
      if (cleaned || !tempPath) return;

      cleaned = true;

      try {
        await fs.rm(tempPath, { force: true });
        console.log(`Temporary file deleted: ${tempPath}`);
      } catch (error) {
        console.error("TEMP FILE DELETE ERROR:", error);
      }
    };

    try {
      const recordings = await readJson(metadataPaths.recordings, []);
      const recording = recordings.find((item) => item.id === req.params.id);

      if (!recording) {
        return res.status(404).json({
          error: "Запись не найдена",
        });
      }

      const fullPath = safeStoredPath(
        directories.recordings,
        recording.storedName,
      );

      await fs.access(fullPath);

      const tmpDir = safeStoredPath(directories.recordings, "tmp");

      await fs.mkdir(tmpDir, { recursive: true });

      const tempFilename = `.${path.basename(recording.filename)}.${randomUUID()}.final.webm`;

      tempPath = safeStoredPath(tmpDir, tempFilename);

      console.log(`Preparing recording download: ${recording.filename}`);

      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", fullPath, "-c", "copy", tempPath],
        {
          timeout: 10 * 60 * 1000,
          maxBuffer: 10 * 1024 * 1024,
        },
      );

      const stats = await fs.stat(tempPath);

      if (!stats.isFile() || stats.size === 0) {
        throw new Error("FFmpeg created an empty temporary file");
      }

      console.log(
        `Finalized recording ready: ${tempFilename} (${stats.size} bytes)`,
      );

      res.setHeader("Content-Type", "video/webm");
      res.setHeader("Content-Length", stats.size);

      const safeFilename = encodeURIComponent(recording.filename);

      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${safeFilename}`,
      );

      const stream = createReadStream(tempPath);

      stream.on("error", async (error) => {
        console.error("DOWNLOAD STREAM ERROR:", error);

        await cleanup();

        if (!res.headersSent) {
          res.status(500).json({
            error: "Ошибка чтения файла",
          });
        } else {
          res.destroy(error);
        }
      });

      stream.on("close", async () => {
        await cleanup();
      });

      res.on("close", () => {
        if (!res.writableFinished) {
          console.log("Download connection interrupted");
          stream.destroy();
          void cleanup();
        }
      });

      stream.pipe(res);
    } catch (error) {
      await cleanup();

      console.error("RECORDING DOWNLOAD ERROR:", error);

      if (res.headersSent) {
        return res.destroy(error);
      }

      if (error.code === "ENOENT") {
        return res.status(404).json({
          error: "Файл записи не найден",
        });
      }

      return res.status(500).json({
        error: "Не удалось подготовить запись для скачивания",
      });
    }
  });

  router.delete("/recordings/:id", async (req, res, next) => {
    try {
      const recordings = await readJson(metadataPaths.recordings, []);
      const index = recordings.findIndex((item) => item.id === req.params.id);
      if (index < 0)
        return res.status(404).json({ error: "Запись не найдена" });

      const [recording] = recordings.splice(index, 1);
      activeRecordings.delete(recording.id);
      await fs.rm(
        safeStoredPath(directories.recordings, recording.storedName),
        { force: true },
      );
      await saveRecordingsMetadata(recordings);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/recordings", async (_req, res, next) => {
    try {
      const recordings = await readJson(metadataPaths.recordings, []);
      for (const recording of recordings) {
        activeRecordings.delete(recording.id);
        await fs.rm(
          safeStoredPath(directories.recordings, recording.storedName),
          { force: true },
        );
      }
      await saveRecordingsMetadata([]);
      res.json({ success: true, deleted: recordings.length });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
