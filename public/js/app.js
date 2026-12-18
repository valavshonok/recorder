import { initAuth } from "./auth.js";
import { loadCredentials } from "./credentials.js";
import { loadUserFiles } from "./files.js";
import { stopRecorderOnLogout } from "./recorder.js";
import { setGlobalStatus } from "./ui.js";

window.addEventListener("DOMContentLoaded", async () => {
  window.addEventListener("recorder:login", async () => {
    await Promise.allSettled([loadCredentials(), loadUserFiles()]);
  });

  window.addEventListener("recorder:logout", stopRecorderOnLogout);

  try {
    await initAuth();
  } catch (error) {
    console.error(error);
    setGlobalStatus(`Ошибка запуска приложения: ${error.message}`, "error");
  }

  // Данные в кабинете автоматически обновляются каждые 20 секунд.
  setInterval(() => {
    const mainScreen = document.getElementById("mainScreen");
    if (!mainScreen.classList.contains("hidden")) {
      loadCredentials();
      loadUserFiles();
    }
  }, 20_000);
});
