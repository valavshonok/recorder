const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = 3000;

const recordingsDir = path.join(__dirname, "recordings");

if (!fs.existsSync(recordingsDir)) {
  fs.mkdirSync(recordingsDir);
}

app.use(express.static(path.join(__dirname, "public")));

app.post("/api/recordings/start", (req, res) => {
  const id = Date.now().toString();

  const filePath = path.join(recordingsDir, `${id}.webm`);

  // Создаём пустой файл
  fs.closeSync(fs.openSync(filePath, "w"));

  console.log("Recording started:", id);

  res.json({
    id,
  });
});

app.post(
  "/api/recordings/:id/chunk",
  express.raw({
    type: "video/webm",
    limit: "100mb",
  }),
  (req, res) => {
    const { id } = req.params;

    const filePath = path.join(recordingsDir, `${id}.webm`);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: "Recording not found",
      });
    }

    // Дописываем chunk в конец файла
    fs.appendFileSync(filePath, req.body);

    console.log(`Chunk received: ${id}, ${req.body.length} bytes`);

    res.json({
      ok: true,
    });
  },
);

app.post("/api/recordings/:id/finish", (req, res) => {
  const { id } = req.params;

  console.log("Recording finished:", id);

  res.json({
    ok: true,
  });
});

app.listen(PORT, () => {
  console.log(`Server running: http://localhost:${PORT}`);
});
