import { api, getToken, saveToken, clearToken } from "./api.js";
import { $, showScreen, setGlobalStatus, escapeHtml } from "./ui.js";
import { stopRecorderOnLogout } from "./recorder.js";

let publicUsers = [];
let selectedUser = null;
let pairingPollTimer = null;
let activePairingId = null;

export async function initAuth() {
  $("userSearch").addEventListener("input", () => {
    const query = $("userSearch").value.trim();

    if (!query) {
      $("usersList").innerHTML = "";
      return;
    }

    renderUsers(query);
  });
  $("cancelPairingButton").addEventListener("click", cancelPairing);
  $("logoutButton").addEventListener("click", logout);

  const token = getToken();
  const savedUserId = localStorage.getItem("recorder_user_id");

  if (token && savedUserId) {
    try {
      const { data } = await api("/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: savedUserId }),
      });
      if (data?.valid && data.user) {
        enterCabinet(data.user);
        return;
      }
    } catch (error) {
      console.warn("Сохранённая сессия недействительна", error);
    }
    clearToken();
  }

  await loadPublicUsers();
}

async function loadPublicUsers() {
  try {
    setGlobalStatus("Загрузка списка пользователей...");
    const { data } = await api("/users/public");
    publicUsers = data.users || [];
    renderUsers();
    showScreen("authScreen");
    setGlobalStatus("Выбери свою учётную запись");
  } catch (error) {
    setGlobalStatus(
      `Не удалось загрузить пользователей: ${error.message}`,
      "error",
    );
    $("usersList").innerHTML =
      `<p class="muted">Не удалось загрузить список. Обнови страницу.</p>`;
  }
}

function renderUsers() {
  const query = $("userSearch").value.trim().toLocaleLowerCase("ru-RU");
  if (query === "") {
    return;
  }
  const matches = publicUsers
    .filter((user) =>
      String(user.name || "")
        .toLocaleLowerCase("ru-RU")
        .includes(query),
    )
    .slice(0, 10);

  const container = $("usersList");
  container.innerHTML = "";

  if (!matches.length) {
    container.innerHTML = `<p class="muted">Пользователи не найдены.</p>`;
    return;
  }

  for (const user of matches) {
    const button = document.createElement("button");
    button.className = "user-option";
    button.innerHTML = `
      <span class="user-option-name">${escapeHtml(user.name)}</span>
      <span class="user-option-id">Выбрать</span>
    `;
    button.addEventListener("click", () => selectUser(user));
    container.appendChild(button);
  }
}

async function selectUser(user) {
  selectedUser = user;
  const token = getToken();

  if (token) {
    try {
      const { data } = await api("/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });

      if (data?.valid) {
        localStorage.setItem("recorder_user_id", user.id);
        enterCabinet(data.user || user);
        return;
      }
    } catch (error) {
      clearToken();
    }
  }

  await beginPairing(user);
}

async function beginPairing(user) {
  try {
    showScreen("pairingScreen");
    $("pairingUserName").textContent = user.name;
    $("pairingState").textContent = "Создание QR-кода...";
    $("pairingQr").innerHTML = "";

    const { data } = await api("/auth/pairing/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id }),
    });

    if (!data.pairingId || !data.qrPayload) {
      throw new Error("Сервер вернул неполные данные для привязки");
    }

    activePairingId = data.pairingId;

    if (!window.QRCode) throw new Error("Библиотека QR-кодов не загрузилась");

    new QRCode($("pairingQr"), {
      text:
        typeof data.qrPayload === "string"
          ? data.qrPayload
          : JSON.stringify(data.qrPayload),
      width: 220,
      height: 220,
      correctLevel: QRCode.CorrectLevel.M,
    });

    $("pairingState").textContent = "Ожидаем подтверждения администратора...";
    startPairingPolling();
  } catch (error) {
    $("pairingState").textContent = `Ошибка: ${error.message}`;
    setGlobalStatus(error.message, "error");
  }
}

function startPairingPolling() {
  stopPairingPolling();
  pairingPollTimer = setInterval(checkPairing, 5000);
  checkPairing();
}

function stopPairingPolling() {
  if (pairingPollTimer) clearInterval(pairingPollTimer);
  pairingPollTimer = null;
}

async function checkPairing() {
  if (!activePairingId) return;

  try {
    const { data } = await api(
      `/auth/pairing/${encodeURIComponent(activePairingId)}`,
    );
    if (data.status === "approved" && data.token) {
      stopPairingPolling();
      saveToken(data.token);
      localStorage.setItem("recorder_user_id", selectedUser.id);
      activePairingId = null;
      enterCabinet(data.user || selectedUser);
    } else if (data.status === "expired" || data.status === "rejected") {
      stopPairingPolling();
      $("pairingState").textContent =
        data.status === "expired"
          ? "Время действия QR-кода истекло. Вернись и попробуй снова."
          : "Запрос отклонён администратором.";
    }
  } catch (error) {
    // Кратковременная сетевая ошибка не прекращает polling.
    console.warn("Не удалось проверить статус привязки", error);
  }
}

async function cancelPairing() {
  stopPairingPolling();

  if (activePairingId) {
    try {
      await api(`/auth/pairing/${encodeURIComponent(activePairingId)}`, {
        method: "DELETE",
      });
    } catch (error) {
      console.warn("Не удалось отменить pairing на сервере", error);
    }
  }

  activePairingId = null;
  selectedUser = null;
  showScreen("authScreen");
}

export function enterCabinet(user) {
  stopPairingPolling();
  $("welcomeName").textContent = user.name || "Личный кабинет";
  $("headerUserName").textContent = user.name || "";
  showScreen("mainScreen");
  setGlobalStatus("Авторизация выполнена", "success");
  window.dispatchEvent(new CustomEvent("recorder:login", { detail: { user } }));
}

export async function logout() {
  await stopRecorderOnLogout();
  stopPairingPolling();
  window.dispatchEvent(new Event("recorder:logout"));
  try {
    await api("/auth/logout", { method: "POST" });
  } catch {}
  clearToken();
  selectedUser = null;
  showScreen("authScreen");
  await loadPublicUsers();
}

window.addEventListener("recorder:auth-error", () => {
  if (!$("mainScreen").classList.contains("hidden")) {
    clearToken();
    stopPairingPolling();
    showScreen("authScreen");
    setGlobalStatus(
      "Сессия недействительна. Выбери пользователя и привяжи устройство заново.",
      "error",
    );
    loadPublicUsers();
  }
});
