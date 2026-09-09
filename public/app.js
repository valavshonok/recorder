let recorder = null;
let stream = null;
let recordingId = null;

const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");
const status = document.getElementById("status");

startButton.addEventListener("click", startRecording);
stopButton.addEventListener("click", stopRecording);

async function startRecording() {
  // Просим пользователя выбрать экран / окно / вкладку
  stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });

  // Создаём запись на сервере
  const response = await fetch("/api/recordings/start", {
    method: "POST",
  });

  const data = await response.json();

  recordingId = data.id;

  console.log("Recording ID:", recordingId);

  // Создаём MediaRecorder
  recorder = new MediaRecorder(stream, {
    mimeType: "video/webm",
  });

  // Получаем кусок каждые 5 секунд
  recorder.addEventListener("dataavailable", async (event) => {
    if (event.data.size === 0) {
      return;
    }

    console.log("Chunk:", Math.round(event.data.size / 1024), "KB");

    await uploadChunk(event.data);
  });

  recorder.start(5000);

  startButton.disabled = true;
  stopButton.disabled = false;

  status.textContent = "Идёт запись экрана...";
}

async function uploadChunk(blob) {
  const response = await fetch(`/api/recordings/${recordingId}/chunk`, {
    method: "POST",
    headers: {
      "Content-Type": "video/webm",
    },
    body: blob,
  });

  if (!response.ok) {
    console.error("Ошибка загрузки chunk");
  }
}

async function stopRecording() {
  if (!recorder) {
    return;
  }

  recorder.stop();

  // Останавливаем захват экрана
  stream.getTracks().forEach((track) => {
    track.stop();
  });

  // Сообщаем серверу, что запись закончена
  await fetch(`/api/recordings/${recordingId}/finish`, {
    method: "POST",
  });

  startButton.disabled = false;
  stopButton.disabled = true;

  status.textContent = "Запись остановлена";

  recorder = null;
  stream = null;
  recordingId = null;
}

window.addEventListener("beforeunload", (event) => {
  event.preventDefault();
  event.returnValue = "";
});
