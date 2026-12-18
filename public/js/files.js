import { api, downloadFile } from "./api.js";
import { $, escapeHtml, formatSize } from "./ui.js";

export async function loadUserFiles() {
  const container = $("filesList");
  container.innerHTML = `<p class="muted">Загрузка...</p>`;

  try {
    const { data } = await api("/files");
    const files = data.files || [];

    if (!files.length) {
      container.innerHTML = `<p class="muted">Файлов пока нет.</p>`;
      return;
    }

    container.innerHTML = "";
    for (const file of files) {
      const row = document.createElement("div");
      row.className = "file-row";
      row.innerHTML = `
        <div class="file-meta">
          <div class="file-name">${escapeHtml(file.filename || file.name)}</div>
          <div class="file-size">${formatSize(Number(file.size || 0))}</div>
        </div>
        <button class="button button-primary button-small"
          data-download-file="${escapeHtml(file.id || file.filename)}"
          data-filename="${escapeHtml(file.filename || file.name)}">
          Скачать
        </button>
      `;
      container.appendChild(row);
    }
  } catch (error) {
    container.innerHTML = `<p class="muted">Не удалось загрузить файлы: ${escapeHtml(error.message)}</p>`;
  }
}

$("refreshFilesButton").addEventListener("click", loadUserFiles);

$("filesList").addEventListener("click", async event => {
  const button = event.target.closest("[data-download-file]");
  if (!button) return;

  button.disabled = true;
  try {
    const id = encodeURIComponent(button.dataset.downloadFile);
    await downloadFile(`/files/${id}/download`, button.dataset.filename);
  } catch (error) {
    alert(`Ошибка скачивания: ${error.message}`);
  } finally {
    button.disabled = false;
  }
});
