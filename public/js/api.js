const API_BASE = "/api";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getToken() {
  return localStorage.getItem("recorder_token");
}

export function saveToken(token) {
  if (!token || typeof token !== "string") throw new Error("Сервер не вернул токен");
  localStorage.setItem("recorder_token", token);
}

export function clearToken() {
  localStorage.removeItem("recorder_token");
  localStorage.removeItem("recorder_user_id");
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getToken();

  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "same-origin"
  });

  if (response.status === 401 || response.status === 403) {
    window.dispatchEvent(new CustomEvent("recorder:auth-error"));
  }

  const contentType = response.headers.get("content-type") || "";
  let data = null;

  if (contentType.includes("application/json")) {
    data = await response.json();
  }

  if (!response.ok) {
    throw new ApiError(data?.error || `Ошибка запроса: HTTP ${response.status}`, response.status);
  }

  return { response, data };
}

export async function downloadFile(path, suggestedName) {
  const { response } = await api(path);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = suggestedName || "download";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
