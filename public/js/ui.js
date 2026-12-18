export function $(id) {
  return document.getElementById(id);
}

export function showScreen(name) {
  for (const id of ["authScreen", "pairingScreen", "mainScreen"]) {
    $(id).classList.toggle("hidden", id !== name);
  }
  $("headerUser").classList.toggle("hidden", name !== "mainScreen");
}

export function setGlobalStatus(message, type = "neutral") {
  const element = $("globalStatus");
  element.textContent = message;
  element.className = `status ${type === "success" ? "status-success" : type === "error" ? "status-error" : ""}`;
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} МБ`;
  return `${(bytes / 1024 ** 3).toFixed(2)} ГБ`;
}
