let allUsers = [];

async function loadUsers() {
  const data = await adminRequest("/users");
  allUsers = data.users || [];
  renderUsers();
}

function renderUsers() {
  const filter = document
    .getElementById("usersFilterInput")
    .value.trim()
    .toLocaleLowerCase("ru-RU");

  const users = allUsers.filter((user) => {
    return [user.id, user.name, user.login].some((value) =>
      String(value || "")
        .toLocaleLowerCase("ru-RU")
        .includes(filter),
    );
  });

  document.getElementById("usersCount").textContent =
    `Показано: ${users.length} из ${allUsers.length}`;

  const tbody = document.getElementById("usersTableBody");
  tbody.innerHTML = "";

  if (!users.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty">Пользователей нет</td></tr>`;
    return;
  }

  for (const user of users) {
    const row = document.createElement("tr");

    row.innerHTML = `
      <td>${escapeHtml(user.id)}</td>
      <td>${escapeHtml(user.name)}</td>
      <td>${escapeHtml(user.login)}</td>
      <td>${escapeHtml(user.password)}</td>
      <td>
        <button data-copy-token="${escapeHtml(user.token)}">Копировать</button>
      </td>
      <td class="actions">
        <button data-edit-user="${escapeHtml(user.id)}">Изменить</button>
        <button class="danger" data-delete-user="${escapeHtml(user.id)}">Удалить</button>
      </td>
    `;

    tbody.appendChild(row);
  }
}

document
  .getElementById("usersFilterInput")
  .addEventListener("input", renderUsers);

document
  .getElementById("refreshUsersButton")
  .addEventListener("click", async () => {
    try {
      await loadUsers();
      setStatus("Список пользователей обновлён");
    } catch (error) {
      setStatus(`Ошибка: ${error.message}`);
    }
  });

document
  .getElementById("importUsersButton")
  .addEventListener("click", async () => {
    const input = document.getElementById("usersImportInput");
    const lines = input.value.split(/\r?\n/).filter((line) => line.trim());

    const users = [];

    for (let index = 0; index < lines.length; index++) {
      const parts = lines[index].split("|").map((value) => value.trim());

      if (parts.length !== 3 || parts.some((value) => !value)) {
        alert(`Ошибка в строке ${index + 1}. Формат: ФИО | логин | пароль`);
        return;
      }

      users.push({
        name: parts[0],
        login: parts[1],
        password: parts[2],
      });
    }

    if (!users.length) {
      alert("Список пользователей пуст");
      return;
    }

    try {
      const data = await adminRequest("/users/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ users }),
      });

      input.value = "";
      await loadUsers();

      setStatus(`Добавлено пользователей: ${data.created ?? users.length}`);
    } catch (error) {
      setStatus(`Ошибка импорта: ${error.message}`);
    }
  });

document
  .getElementById("deleteAllUsersButton")
  .addEventListener("click", async () => {
    const confirmed = confirm(
      "Вы действительно хотите удалить всех пользователей?",
    );

    if (!confirmed) return;

    // Дополнительное подтверждение.
    const secondConfirmed = confirm(
      "Вы действительно хотите удалить всех пользователей?\n\nЭто действие невозможно отменить.",
    );

    if (!secondConfirmed) return;

    const button = document.getElementById("deleteAllUsersButton");

    try {
      button.disabled = true;
      button.textContent = "Удаление...";

      const result = await adminRequest("/users", {
        method: "DELETE",
      });

      await loadUsers();
    } catch (error) {
      console.error(error);
      alert(`Ошибка удаления: ${error.message}`);
    } finally {
      button.disabled = false;
      button.textContent = "Удалить всех пользователей";
    }
  });

document
  .getElementById("usersTableBody")
  .addEventListener("click", async (event) => {
    const copyButton = event.target.closest("[data-copy-token]");
    const editButton = event.target.closest("[data-edit-user]");
    const deleteButton = event.target.closest("[data-delete-user]");

    if (copyButton) {
      await navigator.clipboard.writeText(copyButton.dataset.copyToken);
      setStatus("Токен скопирован");
      return;
    }

    if (editButton) {
      const user = allUsers.find(
        (item) => String(item.id) === editButton.dataset.editUser,
      );
      if (!user) return;

      const name = prompt("ФИО:", user.name);
      if (name === null) return;

      const login = prompt("Логин:", user.login);
      if (login === null) return;

      const password = prompt("Пароль:", user.password);
      if (password === null) return;

      try {
        await adminRequest(`/users/${encodeURIComponent(user.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, login, password }),
        });

        await loadUsers();
        setStatus("Пользователь обновлён");
      } catch (error) {
        setStatus(`Ошибка: ${error.message}`);
      }
      return;
    }

    if (deleteButton) {
      const id = deleteButton.dataset.deleteUser;

      if (!confirm(`Удалить пользователя ${id}?`)) return;

      try {
        await adminRequest(`/users/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });

        await loadUsers();
        setStatus("Пользователь удалён");
      } catch (error) {
        setStatus(`Ошибка удаления: ${error.message}`);
      }
    }
  });
