import { getUserByToken } from "./state.js";

export function attachUser(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({ error: "Требуется авторизация" });
  }

  const user = getUserByToken(match[1]);
  if (!user) {
    return res.status(403).json({ error: "Недействительный токен" });
  }

  req.user = user;
  next();
}

export function requireJsonObject(req, res, next) {
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "Ожидается application/json" });
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "Некорректное тело запроса" });
  }
  next();
}
