import { api } from "./api.js";
import { $, setGlobalStatus } from "./ui.js";

let mediaStream = null;
let mediaRecorder = null;
let recordingId = null;
let chunkQueue = Promise.resolve();
let chunkIndex = 0;
let uploadedCount = 0;
let recordingStartedAt = 0;
let durationTimer = null;
let isStopping = false;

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
  $("startRecordingButton").disabled = active;
  $("stopRecordingButton").disabled = !active;
  $("recorderState").textContent = active ? "Идёт запись" : "Не записывается";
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
    "video/webm"
  ];
  return candidates.find(type => MediaRecorder.isTypeSupported(type)) || "";
}

async function startRecording() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Запись экрана не поддерживается этим браузером. Используй актуальный Chrome или Edge.");
  }
  if (!window.isSecureContext) {
    throw new Error("Для захвата экрана требуется HTTPS или localhost.");
  }
  if (!navigator.mediaDevices.getDisplayMedia) {
    throw new Error("Браузер не поддерживает захват экрана.");
  }

  mediaStream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 15, max: 30 } },
    audio: true
  });

  const mimeType = chooseMimeType();
  mediaRecorder = new MediaRecorder(mediaStream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 128_000
  });

  const { data } = await api("/recordings/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mimeType: mediaRecorder.mimeType || "video/webm"
    })
  });

  recordingId = data.recordingId;
  if (!recordingId) throw new Error("Сервер не вернул recordingId");

  chunkQueue = Promise.resolve();
  chunkIndex = 0;
  uploadedCount = 0;
  $("uploadedChunks").textContent = "0";

  mediaRecorder.addEventListener("dataavailable", event => {
    if (!event.data || !event.data.size) return;
    const index = chunkIndex++;
    // Цепочка Promise сериализует отправку: следующий chunk ждёт предыдущий.
    chunkQueue = chunkQueue
      .then(() => uploadChunk(event.data, index))
      .catch(error => {
        log(`Ошибка отправки фрагмента ${index}: ${error.message}`);
        throw error;
      });
  });

  mediaRecorder.addEventListener("error", event => {
    log(`Ошибка MediaRecorder: ${event.error?.message || "неизвестная ошибка"}`);
  });

  mediaRecorder.addEventListener("stop", () => {
    log("Локальная запись остановлена");
  });

  const videoTrack = mediaStream.getVideoTracks()[0];
  videoTrack?.addEventListener("ended", () => {
    if (mediaRecorder?.state === "recording") stopRecording();
  });

  mediaRecorder.start(5000);
  recordingStartedAt = Date.now();
  durationTimer = setInterval(updateDuration, 1000);
  setRecordingUi(true);
  log(`Запись начата. Формат: ${mediaRecorder.mimeType || "браузерный WebM"}`);
  setGlobalStatus("Запись экрана началась", "success");
}

async function uploadChunk(blob, index) {
  const form = new FormData();
  form.append("chunk", blob, `chunk-${index}.webm`);
  form.append("index", String(index));

  await api(`/recordings/${encodeURIComponent(recordingId)}/chunks`, {
    method: "POST",
    body: form
  });

  uploadedCount++;
  $("uploadedChunks").textContent = String(uploadedCount);
  log(`Фрагмент ${index} отправлен (${Math.round(blob.size / 1024)} КБ)`);
}

async function stopRecording() {
  if (isStopping || !mediaRecorder || !recordingId) return;
  isStopping = true;
  $("stopRecordingButton").disabled = true;

  try {
    // Подписываемся до вызова stop(): событие stop приходит после последнего dataavailable.
    const stopped = new Promise(resolve => {
      if (mediaRecorder.state === "inactive") resolve();
      else mediaRecorder.addEventListener("stop", resolve, { once: true });
    });

    if (mediaRecorder.state !== "inactive") mediaRecorder.stop();
    mediaStream?.getTracks().forEach(track => track.stop());
    clearInterval(durationTimer);

    // Сначала ждём последний dataavailable, затем всю последовательную очередь отправки.
    await stopped;
    await chunkQueue;

    await api(`/recordings/${encodeURIComponent(recordingId)}/finalize`, {
      method: "POST"
    });

    log("Все фрагменты отправлены. Запись сохранена на сервере.");
    setGlobalStatus("Запись сохранена", "success");
  } catch (error) {
    log(`Не удалось завершить запись: ${error.message}`);
    setGlobalStatus(`Ошибка завершения записи: ${error.message}`, "error");
  } finally {
    mediaStream = null;
    mediaRecorder = null;
    recordingId = null;
    isStopping = false;
    setRecordingUi(false);
  }
}

export function stopRecorderOnLogout() {
  if (mediaRecorder?.state === "recording") {
    stopRecording();
  }
}

$("startRecordingButton").addEventListener("click", async () => {
  try {
    await startRecording();
  } catch (error) {
    log(`Не удалось начать запись: ${error.message}`);
    setGlobalStatus(error.message, "error");
    mediaStream?.getTracks().forEach(track => track.stop());
    mediaStream = null;
    setRecordingUi(false);
  }
});

$("stopRecordingButton").addEventListener("click", stopRecording);
