const ADMIN_PATH = "/api/7fK29xQm8Lp4Vn2Za6RtYw3Hs9Ec/admin";

const statusElement = document.getElementById("status");

function setStatus(message) {
  statusElement.textContent = message;
}

async function adminRequest(path, options = {}) {
  const response = await fetch(`${ADMIN_PATH}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
    },
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    throw new Error(data?.error || `HTTP ${response.status}`);
  }

  return data;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} МБ`;
  return `${(bytes / 1024 ** 3).toFixed(2)} ГБ`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU");
}

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[char],
  );
}

document.querySelectorAll(".navigation button").forEach((button) => {
  button.addEventListener("click", () => {
    document
      .querySelectorAll(".navigation button")
      .forEach((item) => item.classList.remove("active"));

    document
      .querySelectorAll(".section")
      .forEach((section) => section.classList.remove("active"));

    button.classList.add("active");
    document.getElementById(button.dataset.section).classList.add("active");
  });
});

document
  .getElementById("refreshAllButton")
  .addEventListener("click", async () => {
    setStatus("Обновление данных...");

    try {
      await Promise.all([loadUsers(), loadFiles(), loadRecordings()]);

      setStatus("Данные обновлены");
    } catch (error) {
      console.error(error);
      setStatus(`Ошибка обновления: ${error.message}`);
    }
  });

window.addEventListener("DOMContentLoaded", async () => {
  try {
    await Promise.all([loadUsers(), loadFiles(), loadRecordings()]);
    setStatus("Админ-панель готова");
  } catch (error) {
    console.error(error);
    setStatus(`Ошибка загрузки: ${error.message}`);
  }
});
