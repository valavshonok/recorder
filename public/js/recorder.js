import { api } from "./api.js";
import { $, setGlobalStatus } from "./ui.js";

let mediaStream = null;
let mediaRecorder = null;
let recordingId = null;

let pendingChunks = [];
let chunkFlushPromise = null;

let chunkIndex = 0;
let uploadedCount = 0;
let recordingStartedAt = 0;
let durationTimer = null;

let isStopping = false;
let isFinalized = false;

function handleBeforeUnload(event) {
  if (mediaRecorder?.state === "recording" || recordingId) {
    event.preventDefault();
    event.returnValue = "";
  }
}

function log(message) {
  const container = $("recordingLog");
  const empty = container.querySelector(".muted");
  if (empty) empty.remove();

  const line = document.createElement("div");
  line.className = "event-log-entry";
  line.textContent = `[${new Date().toLocaleTimeString("ru-RU")}] ${message}`;

  container.prepend(line);
}

function setRecordingUi(active) {
  $("startRecordingButton").disabled = active || !!recordingId;
  $("stopRecordingButton").disabled = !active && !recordingId;

  $("recorderState").textContent = active
    ? "Идёт запись"
    : recordingId
      ? "Ожидание отправки"
      : "Не записывается";

  $("recorderState").classList.toggle("recording", active);
}

function updateDuration() {
  const seconds = Math.floor((Date.now() - recordingStartedAt) / 1000);

  const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");

  $("recordingDuration").textContent = `${h}:${m}:${s}`;
}

function chooseMimeType() {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];

  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

async function startRecording() {
  if (recordingId) {
    throw new Error(
      "Предыдущая запись ещё не сохранена. Завершите её отправку.",
    );
  }

  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error(
      "Запись экрана не поддерживается. Используй Chrome или Edge.",
    );
  }

  if (!window.isSecureContext) {
    throw new Error("Для захвата экрана требуется HTTPS или localhost.");
  }

  mediaStream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      displaySurface: "monitor",
      frameRate: { ideal: 15, max: 30 },
    },
    audio: false,
  });

  try {
    const mimeType = chooseMimeType();

    mediaRecorder = new MediaRecorder(mediaStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 500_000,
    });

    const { data } = await api("/recordings/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mimeType: mediaRecorder.mimeType || "video/webm",
      }),
    });

    recordingId = data.recordingId;

    if (!recordingId) {
      throw new Error("Сервер не вернул recordingId");
    }

    pendingChunks = [];
    chunkFlushPromise = null;

    chunkIndex = 0;
    uploadedCount = 0;

    isStopping = false;
    isFinalized = false;

    $("uploadedChunks").textContent = "0";

    mediaRecorder.addEventListener("dataavailable", (event) => {
      if (!event.data || event.data.size === 0) return;

      const index = chunkIndex++;

      pendingChunks.push({
        blob: event.data,
        index,
      });

      log(
        `Получен фрагмент ${index} (${Math.round(event.data.size / 1024)} КБ)`,
      );

      if (!chunkFlushPromise) {
        flushChunkQueue().catch((error) => {
          log(`Ошибка отправки: ${error.message}`);
        });
      }
    });

    mediaRecorder.addEventListener("error", (event) => {
      log(
        `Ошибка MediaRecorder: ${event.error?.message || "неизвестная ошибка"}`,
      );
    });

    mediaRecorder.addEventListener("stop", () => {
      log("Локальная запись остановлена");
    });

    const videoTrack = mediaStream.getVideoTracks()[0];

    videoTrack?.addEventListener("ended", () => {
      if (mediaRecorder?.state === "recording") {
        stopRecording();
      }
    });

    mediaRecorder.start(5000);

    window.addEventListener("beforeunload", handleBeforeUnload);

    recordingStartedAt = Date.now();

    durationTimer = setInterval(updateDuration, 1000);

    setRecordingUi(true);

    $("stopRecordingButton").textContent = "Остановить запись";

    log(`Запись начата. Формат: ${mediaRecorder.mimeType || "WebM"}`);

    setGlobalStatus("Запись экрана началась", "success");
  } catch (error) {
    mediaStream?.getTracks().forEach((track) => track.stop());

    mediaStream = null;
    mediaRecorder = null;

    throw error;
  }
}

async function uploadChunk(blob, index) {
  await api(`/recordings/${encodeURIComponent(recordingId)}/chunks`, {
    method: "POST",
    headers: {
      "Content-Type": "video/webm",
      "X-Chunk-Number": String(index),
    },
    body: blob,
  });

  uploadedCount++;

  $("uploadedChunks").textContent = String(uploadedCount);

  log(`Фрагмент ${index} отправлен`);
}

function flushChunkQueue() {
  if (chunkFlushPromise) {
    return chunkFlushPromise;
  }

  chunkFlushPromise = (async () => {
    while (pendingChunks.length > 0) {
      const current = pendingChunks[0];

      let uploaded = false;
      let lastError = null;

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await uploadChunk(current.blob, current.index);
          uploaded = true;
          break;
        } catch (error) {
          lastError = error;

          log(
            `Фрагмент ${current.index}: попытка ${attempt}/3. ${error.message}`,
          );

          if (attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
          }
        }
      }

      if (!uploaded) {
        throw new Error(
          `Не удалось отправить фрагмент ${current.index}: ${lastError?.message}`,
        );
      }

      pendingChunks.shift();
    }
  })().finally(() => {
    chunkFlushPromise = null;
  });

  return chunkFlushPromise;
}

async function stopRecording() {
  if (!recordingId || isStopping || isFinalized) return;

  isStopping = true;

  $("stopRecordingButton").disabled = true;

  try {
    // Немедленно останавливаем запись.
    const recorder = mediaRecorder;

    if (recorder && recorder.state !== "inactive") {
      const stopped = new Promise((resolve) => {
        recorder.addEventListener("stop", resolve, { once: true });
      });

      recorder.stop();

      // Останавливаем захват экрана.
      mediaStream?.getTracks().forEach((track) => track.stop());

      // Ждём финальный dataavailable.
      await stopped;
    }

    clearInterval(durationTimer);
    durationTimer = null;

    $("recorderState").textContent = "Отправка данных...";

    log("Запись остановлена. Отправляем последние фрагменты.");

    setGlobalStatus(
      "Запись остановлена. Идёт отправка данных. Не закрывайте страницу!",
      "info",
    );

    // Дожидаемся всех чанков.
    await flushChunkQueue();

    if (pendingChunks.length > 0) {
      throw new Error("Остались неотправленные фрагменты");
    }

    // Завершаем запись на сервере.
    await api(`/recordings/${encodeURIComponent(recordingId)}/finalize`, {
      method: "POST",
    });

    isFinalized = true;

    window.removeEventListener("beforeunload", handleBeforeUnload);

    log("Все фрагменты отправлены. Запись сохранена.");

    setGlobalStatus("Запись успешно сохранена", "success");

    // Освобождаем ресурсы.
    recordingId = null;
    mediaRecorder = null;
    mediaStream = null;

    pendingChunks = [];

    setRecordingUi(false);

    $("stopRecordingButton").textContent = "Остановить запись";
  } catch (error) {
    log(`Ошибка завершения записи: ${error.message}`);

    $("recorderState").textContent = "Ожидание отправки";

    $("startRecordingButton").disabled = true;
    $("stopRecordingButton").disabled = false;

    $("stopRecordingButton").textContent = "Повторить отправку";

    setGlobalStatus(
      `Не все данные отправлены. Не закрывайте страницу! Нажмите «Повторить отправку». ${error.message}`,
      "error",
    );
  } finally {
    isStopping = false;
  }
}

export function stopRecorderOnLogout() {
  return stopRecording();
}

$("startRecordingButton").addEventListener("click", async () => {
  try {
    await startRecording();
  } catch (error) {
    log(`Не удалось начать запись: ${error.message}`);

    setGlobalStatus(error.message, "error");

    mediaStream?.getTracks().forEach((track) => track.stop());

    mediaStream = null;
    mediaRecorder = null;
    recordingId = null;

    setRecordingUi(false);
  }
});

$("stopRecordingButton").addEventListener("click", stopRecording);
