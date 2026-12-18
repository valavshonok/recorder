let allFiles = [];

const MAX_STORAGE_BYTES = 30 * 1024 ** 3;

async function loadFiles() {
  const data = await adminRequest("/files");
  allFiles = data.files || [];
  renderFiles();
}

function renderFiles() {
  const filter = document
    .getElementById("filesFilterInput")
    .value.trim()
    .toLocaleLowerCase("ru-RU");

  const direction = document.getElementById("filesSortSelect").value;

  const files = allFiles
    .filter((file) => file.filename.toLocaleLowerCase("ru-RU").includes(filter))
    .sort((a, b) => {
      const result = a.filename.localeCompare(b.filename, "ru", {
        sensitivity: "base",
        numeric: true,
      });
      return direction === "asc" ? result : -result;
    });

  const tbody = document.getElementById("filesTableBody");
  tbody.innerHTML = "";

  document.getElementById("fileCount").textContent =
    `Показано: ${files.length} из ${allFiles.length}`;

  const totalBytes = allFiles.reduce(
    (sum, file) => sum + Number(file.size || 0),
    0,
  );
  const percent = (totalBytes / MAX_STORAGE_BYTES) * 100;
  const usage = document.getElementById("storageUsage");

  usage.textContent = `Занято: ${(totalBytes / 1024 ** 3).toFixed(2)} GB / 30 GB`;

  usage.classList.toggle("danger", percent >= 90);
  usage.classList.toggle("warning", percent >= 50 && percent < 90);

  if (!files.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty">Файлов нет</td></tr>`;
    return;
  }

  for (const file of files) {
    const row = document.createElement("tr");

    row.innerHTML = `
      <td>${escapeHtml(file.filename)}</td>
      <td>${formatSize(Number(file.size || 0))}</td>
      <td>${formatDate(file.modifiedAt)}</td>
      <td class="actions">
        <a class="download"
           href="${ADMIN_PATH}/files/${encodeURIComponent(file.filename)}/download">
          Скачать
        </a>
        <button class="danger"
                data-delete-file="${escapeHtml(file.filename)}">
          Удалить
        </button>
      </td>
    `;

    tbody.appendChild(row);
  }
}

document
  .getElementById("filesFilterInput")
  .addEventListener("input", renderFiles);
document
  .getElementById("filesSortSelect")
  .addEventListener("change", renderFiles);

document
  .getElementById("refreshFilesButton")
  .addEventListener("click", async () => {
    try {
      await loadFiles();
      setStatus("Список файлов обновлён");
    } catch (error) {
      setStatus(`Ошибка: ${error.message}`);
    }
  });

document
  .getElementById("uploadFilesButton")
  .addEventListener("click", async () => {
    const input = document.getElementById("fileUploadInput");
    if (!input.files.length) {
      alert("Сначала выбери файлы");
      return;
    }

    const formData = new FormData();

    for (const file of input.files) {
      formData.append("files", file);
    }

    try {
      setStatus("Загрузка файлов...");

      await adminRequest("/files/upload", {
        method: "POST",
        body: formData,
      });

      input.value = "";
      await loadFiles();

      setStatus("Файлы загружены");
    } catch (error) {
      setStatus(`Ошибка загрузки: ${error.message}`);
    }
  });

document
  .getElementById("filesTableBody")
  .addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete-file]");
    if (!button) return;

    const filename = button.dataset.deleteFile;

    if (!confirm(`Удалить файл?\n\n${filename}`)) return;

    try {
      await adminRequest(`/files/${encodeURIComponent(filename)}`, {
        method: "DELETE",
      });

      await loadFiles();
      setStatus(`Файл удалён: ${filename}`);
    } catch (error) {
      setStatus(`Ошибка удаления: ${error.message}`);
    }
  });

document
  .getElementById("deleteAllFilesButton")
  .addEventListener("click", async () => {
    if (!confirm("Удалить ВСЕ дополнительные файлы?")) return;
    if (
      !confirm("Подтверди удаление всех файлов. Это действие нельзя отменить.")
    )
      return;

    try {
      const data = await adminRequest("/files", { method: "DELETE" });
      await loadFiles();
      setStatus(`Удалено файлов: ${data.deleted ?? "готово"}`);
    } catch (error) {
      setStatus(`Ошибка удаления: ${error.message}`);
    }
  });
