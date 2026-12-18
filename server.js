import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { config } from "./server/config.js";
import { initializeStorage } from "./server/storage.js";
import { attachUser } from "./server/middleware.js";
import { createAuthRouter } from "./server/routes/auth.js";
import { createUserRouter } from "./server/routes/users.js";
import { createFilesRouter } from "./server/routes/files.js";
import { createRecordingsRouter } from "./server/routes/recordings.js";
import { createAdminRouter } from "./server/routes/admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

await initializeStorage();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), display-capture=(self), microphone=(self)",
  );
  if (config.nodeEnv === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

// Health endpoint intentionally contains no sensitive information.
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "screen-recorder" });
});

// Admin HTML and its static assets are mounted only below the secret path.
// The admin directory is not exposed through the general public static mount.
const adminDirectory = path.join(config.publicDir, config.adminSecretPath);
if (fs.existsSync(adminDirectory)) {
  app.use(
    `/${config.adminSecretPath}`,
    express.static(adminDirectory, {
      index: false,
      dotfiles: "deny",
      fallthrough: false,
      setHeaders(res) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
        res.setHeader("Cache-Control", "no-store");
      },
    }),
  );
}

app.get(`/${config.adminSecretPath}`, (_req, res) => {
  res.redirect(302, `/${config.adminSecretPath}/admin.html`);
});

// Block accidental direct access to the private admin directory through public static.
app.use((req, res, next) => {
  const prefix = `/${config.adminSecretPath}`;
  if (req.path === prefix || req.path.startsWith(`${prefix}/`)) {
    return res.status(404).send("Not found");
  }
  next();
});

app.use(
  express.static(config.publicDir, {
    index: "index.html",
    dotfiles: "deny",
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }),
);

// Admin API is protected by the same unguessable path secret as the admin page.
// This is a bearer-secret URL, not a separate user/password authentication system.
app.use(`/api/${config.adminSecretPath}/admin`, createAdminRouter());

// Public/user API.
app.use("/api/auth", createAuthRouter());
app.use("/api/users", createUserRouter());

// Credentials for the external test system are returned only to the
// authenticated owner of the Recorder account.
app.get("/api/credentials", attachUser, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    credentials: {
      url: config.externalSystemUrl,
      login: req.user.login,
      password: req.user.password,
    },
  });
});

app.use("/api", attachUser, createFilesRouter());
app.use("/api", attachUser, createRecordingsRouter());

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((error, _req, res, _next) => {
  console.error(error);

  if (error?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "Файл превышает допустимый размер" });
  }

  if (error?.name === "MulterError") {
    return res.status(400).json({ error: error.message });
  }

  const status = Number.isInteger(error.status) ? error.status : 500;
  res.status(status).json({
    error: status >= 500 ? "Внутренняя ошибка сервера" : error.message,
  });
});

const server = app.listen(config.port, config.host, () => {
  console.log(
    `Screen Recorder server listening on http://${config.host}:${config.port}`,
  );
  console.log(`Admin page: /${config.adminSecretPath}/admin.html`);
});

function shutdown(signal) {
  console.log(`${signal}: shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
