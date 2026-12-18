let allRecordings = [];

async function loadRecordings() {
  const data = await adminRequest("/recordings");
  allRecordings = data.recordings || [];
  renderRecordings();
}

function renderRecordings() {
  const filter = document
    .getElementById("recordingsFilterInput")
    .value.trim()
    .toLocaleLowerCase("ru-RU");

  const recordings = allRecordings.filter((recording) => {
    const name = recording.userName || recording.name || "";
    return name.toLocaleLowerCase("ru-RU").includes(filter);
  });

  document.getElementById("recordingsCount").textContent =
    `Показано: ${recordings.length} из ${allRecordings.length}`;

  const tbody = document.getElementById("recordingsTableBody");
  tbody.innerHTML = "";

  if (!recordings.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">Записей нет</td></tr>`;
    return;
  }

  for (const recording of recordings) {
    const row = document.createElement("tr");

    row.innerHTML = `
      <td>${escapeHtml(recording.userName || recording.name || "Неизвестно")}</td>
      <td>${escapeHtml(recording.filename)}</td>
      <td>${formatSize(Number(recording.size || 0))}</td>
      <td>${formatDate(recording.createdAt || recording.modifiedAt)}</td>
      <td class="actions">
        <a class="download"
           href="${ADMIN_PATH}/recordings/${encodeURIComponent(recording.id)}/download">
          Скачать
        </a>
        <button class="danger"
                data-delete-recording="${escapeHtml(recording.id)}">
          Удалить
        </button>
      </td>
    `;

    tbody.appendChild(row);
  }
}

document
  .getElementById("recordingsFilterInput")
  .addEventListener("input", renderRecordings);

document
  .getElementById("refreshRecordingsButton")
  .addEventListener("click", async () => {
    try {
      await loadRecordings();
      setStatus("Список записей обновлён");
    } catch (error) {
      setStatus(`Ошибка: ${error.message}`);
    }
  });

document
  .getElementById("recordingsTableBody")
  .addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete-recording]");
    if (!button) return;

    const id = button.dataset.deleteRecording;

    if (!confirm("Удалить эту запись?")) return;

    try {
      await adminRequest(`/recordings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });

      await loadRecordings();
      setStatus("Запись удалена");
    } catch (error) {
      setStatus(`Ошибка удаления: ${error.message}`);
    }
  });

document
  .getElementById("deleteAllRecordingsButton")
  .addEventListener("click", async () => {
    if (!confirm("Удалить ВСЕ записи экрана?")) return;
    if (!confirm("Это действие нельзя отменить. Подтвердить?")) return;

    try {
      const data = await adminRequest("/recordings", {
        method: "DELETE",
      });

      await loadRecordings();
      setStatus(`Удалено записей: ${data.deleted ?? "готово"}`);
    } catch (error) {
      setStatus(`Ошибка удаления: ${error.message}`);
    }
  });
