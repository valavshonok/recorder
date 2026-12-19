let qrScanner = null;
let scannerRunning = false;
let currentPairing = null;
let processingQr = false;
let lastChallenge = null;

const scannerStatus = document.getElementById("scannerStatus");
const registrationRequest = document.getElementById("registrationRequest");
const qrReader = document.getElementById("qr-reader");
const startScannerButton = document.getElementById("startScannerButton");

let scannerOverlay;
let readerPlaceholder;
let statusPlaceholder;
let requestPlaceholder;

function createScannerOverlay() {
  if (!scannerOverlay) {
    scannerOverlay = document.createElement("div");
    scannerOverlay.id = "scannerOverlay";
    scannerOverlay.innerHTML = `
      <div class="scanner-header">
        <button type="button" id="scannerBackButton" class="scanner-back">
          ← Назад
        </button>
        <div class="scanner-header-title">Сканирование QR-кода</div>
      </div>

      <div class="scanner-camera-area">
        <div id="scannerCameraFrame"></div>
      </div>

      <div class="scanner-bottom-panel">
        <div id="scannerStatusHost"></div>
        <div id="scannerRequestHost"></div>
      </div>
    `;

    document.body.appendChild(scannerOverlay);

    document
      .getElementById("scannerBackButton")
      .addEventListener("click", closeScanner);

    addScannerStyles();
  }

  // Создаём placeholder только при первом переносе элементов.
  if (!readerPlaceholder) {
    readerPlaceholder = document.createComment("qr-reader-placeholder");
    qrReader.parentNode.insertBefore(readerPlaceholder, qrReader);
  }

  if (!statusPlaceholder) {
    statusPlaceholder = document.createComment("scanner-status-placeholder");
    scannerStatus.parentNode.insertBefore(statusPlaceholder, scannerStatus);
  }

  if (!requestPlaceholder) {
    requestPlaceholder = document.createComment(
      "registration-request-placeholder",
    );

    registrationRequest.parentNode.insertBefore(
      requestPlaceholder,
      registrationRequest,
    );
  }

  // При каждом открытии гарантированно переносим элементы в overlay.
  const cameraFrame = document.getElementById("scannerCameraFrame");
  const statusHost = document.getElementById("scannerStatusHost");
  const requestHost = document.getElementById("scannerRequestHost");

  cameraFrame.appendChild(qrReader);
  statusHost.appendChild(scannerStatus);
  requestHost.appendChild(registrationRequest);
}

function addScannerStyles() {
  if (document.getElementById("scannerOverlayStyles")) return;

  const style = document.createElement("style");
  style.id = "scannerOverlayStyles";
  style.textContent = `
    #scannerOverlay {
      position: fixed;
      inset: 0;
      z-index: 99999;
      display: none;
      flex-direction: column;
      background: #080b12;
      color: #fff;
      overflow: hidden;
      height: 100dvh;
      width: 100%;
    }

    #scannerOverlay.is-open {
      display: flex;
    }

    .scanner-header {
      flex: 0 0 auto;
      min-height: 60px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: max(10px, env(safe-area-inset-top)) 14px 10px;
      background: #111827;
      border-bottom: 1px solid #293244;
    }

    .scanner-header-title {
      font-size: 15px;
      font-weight: 600;
      text-align: center;
    }

    .scanner-back,
    .scanner-stop {
      min-height: 40px;
      padding: 8px 12px;
      border: 1px solid #465267;
      border-radius: 9px;
      background: #202b3d;
      color: white;
      font-size: 14px;
      white-space: nowrap;
    }

    .scanner-camera-area {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
      overflow: hidden;
    }

    #scannerCameraFrame {
      width: 100%;
      max-width: 720px;
      max-height: 100%;
      overflow: hidden;
    }

    #qr-reader {
      width: 100% !important;
      border: 0 !important;
      color: white !important;
    }

    #qr-reader video {
      width: 100% !important;
      max-height: 100% !important;
      object-fit: cover !important;
      border-radius: 12px;
    }

    #qr-reader__scan_region {
      min-height: 0 !important;
    }

    #qr-reader__dashboard {
      color: white !important;
    }

    #qr-reader__dashboard button,
    #qr-reader__dashboard select {
      min-height: 38px;
      margin: 4px;
    }

    .scanner-bottom-panel {
      position: relative;
      z-index: 2;
      flex: 0 0 auto;
      max-height: 42dvh;
      overflow-y: auto;
      padding: 14px 16px calc(16px + env(safe-area-inset-bottom));
      background: #111827;
      border-top: 1px solid #344054;
      border-radius: 18px 18px 0 0;
      box-shadow: 0 -8px 30px rgba(0,0,0,.3);
    }

    #scannerOverlay #scannerStatus {
      margin: 0 0 10px;
      color: #d1d5db;
      font-size: 14px;
    }

    #scannerOverlay #registrationRequest {
      color: white;
    }

    #scannerOverlay .request-card {
      padding: 14px;
      background: #1d2939;
      border: 1px solid #344054;
      border-radius: 12px;
    }

    #scannerOverlay .request-card h3 {
      margin: 0 0 12px;
      font-size: 17px;
    }

    #scannerOverlay .request-card p {
      margin: 8px 0;
      overflow-wrap: anywhere;
    }

    #scannerOverlay .request-card button {
      width: 100%;
      min-height: 46px;
      margin-top: 10px;
      border-radius: 9px;
      font-size: 15px;
    }

    #scannerOverlay .request-card button + button {
      margin-left: 0;
    }

    @media (max-width: 600px) {
      .scanner-header-title {
        font-size: 13px;
      }

      .scanner-header {
        gap: 6px;
        padding-left: 10px;
        padding-right: 10px;
      }

      .scanner-back,
      .scanner-stop {
        padding: 7px 9px;
        font-size: 13px;
      }

      .scanner-bottom-panel {
        max-height: 46dvh;
      }
    }
  `;

  document.head.appendChild(style);
}

function openScannerOverlay() {
  createScannerOverlay();
  scannerOverlay.classList.add("is-open");
  document.body.style.overflow = "hidden";
}

function restoreScannerElements() {
  if (!readerPlaceholder?.parentNode) return;

  readerPlaceholder.parentNode.insertBefore(qrReader, readerPlaceholder);
  statusPlaceholder.parentNode.insertBefore(scannerStatus, statusPlaceholder);
  requestPlaceholder.parentNode.insertBefore(
    registrationRequest,
    requestPlaceholder,
  );

  readerPlaceholder.remove();
  statusPlaceholder.remove();
  requestPlaceholder.remove();

  readerPlaceholder = null;
  statusPlaceholder = null;
  requestPlaceholder = null;
}

async function closeScanner() {
  await stopScanner();

  if (scannerOverlay) {
    scannerOverlay.classList.remove("is-open");
  }

  document.body.style.overflow = "";
  currentPairing = null;
  processingQr = false;

  registrationRequest.innerHTML = '<p class="muted">Ожидание QR-кода...</p>';

  restoreScannerElements();
}

async function startScanner() {
  if (scannerRunning) return;

  openScannerOverlay();

  if (!window.Html5Qrcode) {
    scannerStatus.textContent = "Не удалось загрузить QR-сканер";
    return;
  }

  try {
    if (!qrScanner) {
      qrScanner = new Html5Qrcode("qr-reader");
    }

    await qrScanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: (width, height) => {
          const size = Math.floor(Math.min(width, height) * 0.75);
          return { width: size, height: size };
        },
        aspectRatio: 1,
      },
      handleQrCode,
      () => {},
    );

    scannerRunning = true;
    scannerStatus.textContent = "Наведите камеру на QR-код пользователя.";
  } catch (error) {
    scannerStatus.textContent = `Не удалось запустить камеру: ${error.message}`;
  }
}

async function stopScanner() {
  if (!qrScanner || !scannerRunning) {
    scannerRunning = false;
    return;
  }

  try {
    await qrScanner.stop();
    await qrScanner.clear();
  } catch (error) {
    console.error("Ошибка остановки сканера:", error);
  }

  scannerRunning = false;
  qrScanner = null;
  scannerStatus.textContent = "Сканер остановлен";
}

async function handleQrCode(decodedText) {
  if (processingQr || currentPairing) return;

  processingQr = true;

  try {
    let payload;

    try {
      payload = JSON.parse(decodedText);
    } catch {
      throw new Error("QR-код имеет неверный формат");
    }

    if (!payload.challenge || typeof payload.challenge !== "string") {
      throw new Error("В QR-коде отсутствует challenge");
    }

    if (payload.challenge === lastChallenge) return;

    const data = await adminRequest("/registration/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge: payload.challenge }),
    });

    currentPairing = {
      pairingId: data.pairingId,
    };

    lastChallenge = payload.challenge;

    registrationRequest.innerHTML = `
      <div class="request-card">
        <h3>Запрос на регистрацию</h3>
        <p><strong>ФИО:</strong> ${escapeHtml(data.user.name)}</p>
        <p><strong>ID:</strong> ${escapeHtml(data.user.id)}</p>
        <p>Подтвердить регистрацию этого пользователя?</p>
        <button class="primary" id="approveRegistrationButton">
          Подтвердить регистрацию
        </button>
        <button id="cancelRegistrationButton">
          Отмена
        </button>
      </div>
    `;

    scannerStatus.textContent = "Проверьте данные пользователя.";

    document
      .getElementById("approveRegistrationButton")
      .addEventListener("click", approveRegistration);

    document
      .getElementById("cancelRegistrationButton")
      .addEventListener("click", cancelRegistration);
  } catch (error) {
    scannerStatus.textContent = error.message;
  } finally {
    processingQr = false;
  }
}

async function approveRegistration() {
  if (!currentPairing) return;

  const approveButton = document.getElementById("approveRegistrationButton");
  if (approveButton) approveButton.disabled = true;

  try {
    const data = await adminRequest("/registration/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairingId: currentPairing.pairingId }),
    });

    const userName = escapeHtml(data.user?.name || "Регистрация подтверждена");

    currentPairing = null;

    registrationRequest.innerHTML = `
      <div class="request-card">
        <h3>Регистрация подтверждена</h3>
        <p>${userName}</p>
        <p>Можно сканировать следующего пользователя.</p>
      </div>
    `;

    scannerStatus.textContent = "Пользователь успешно добавлен.";

    // Не даём камере повторно считать тот же QR,
    // пока пользователь не убрал его из кадра.
    setTimeout(() => {
      //   lastChallenge = null;

      if (!currentPairing && scannerRunning) {
        registrationRequest.innerHTML =
          '<p class="muted">Ожидание следующего QR-кода...</p>';
        scannerStatus.textContent =
          "Сканер активен. Наведите камеру на следующий QR-код.";
      }
    }, 3000);
  } catch (error) {
    if (approveButton) approveButton.disabled = false;
    scannerStatus.textContent = `Ошибка подтверждения: ${error.message}`;
  }
}

function cancelRegistration() {
  currentPairing = null;
  lastChallenge = null;

  registrationRequest.innerHTML = '<p class="muted">Ожидание QR-кода...</p>';

  scannerStatus.textContent =
    "Запрос отменён. Можно сканировать следующего пользователя.";
}

startScannerButton.addEventListener("click", startScanner);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && scannerOverlay?.classList.contains("is-open")) {
    closeScanner();
  }
});
