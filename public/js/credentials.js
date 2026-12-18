import { api } from "./api.js";
import { $, escapeHtml } from "./ui.js";

export async function loadCredentials() {
  const container = $("credentialsContent");

  try {
    const { data } = await api("/credentials");
    const credentials = data.credentials || data;

    container.innerHTML = `
      <div class="credential-row">
      <span class="credential-label">Ссылка:</span>
      <span class="credential-value">
        ${
          credentials.url
            ? `<a href="${escapeHtml(credentials.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(credentials.url)}</a>`
            : "—"
        }
      </span>
    </div>
      <div class="credential-row">
        <span class="credential-label">Логин:</span>
        <span class="credential-value">${escapeHtml(credentials.login || "—")}</span>
        <button class="button button-light button-small" data-copy="${escapeHtml(credentials.login || "")}">Копировать</button>
      </div>
      <div class="credential-row">
        <span class="credential-label">Пароль:</span>
        <span class="credential-value">${escapeHtml(credentials.password || "—")}</span>
        <button class="button button-light button-small" data-copy="${escapeHtml(credentials.password || "")}">Копировать</button>
      </div>
    `;
  } catch (error) {
    container.innerHTML = `<p class="muted">Не удалось загрузить данные: ${escapeHtml(error.message)}</p>`;
  }
}

$("credentialsContent").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = "Скопировано";
    setTimeout(() => {
      button.textContent = "Копировать";
    }, 1500);
  } catch {
    alert(
      "Не удалось скопировать. Проверь разрешение браузера на буфер обмена.",
    );
  }
});
