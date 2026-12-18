import crypto from "node:crypto";

// User accounts and permanent user tokens intentionally live in RAM.
// They are lost when the Node process restarts, as requested.
export const users = new Map();       // id -> user
export const tokenToUser = new Map(); // token -> userId

// Pairing challenges also live in RAM and expire automatically.
export const pairings = new Map();   // pairingId -> pairing
export const challenges = new Map();// challenge -> pairingId

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function createUser({ name, login, password }) {
  const id = randomId("user");
  const token = randomToken(32);
  const user = {
    id,
    name: String(name).trim(),
    login: String(login).trim(),
    password: String(password),
    token,
    createdAt: new Date().toISOString()
  };
  users.set(id, user);
  tokenToUser.set(token, id);
  return user;
}

export function revokeUserToken(user) {
  if (user?.token) tokenToUser.delete(user.token);
  if (user) user.token = null;
}

export function publicUser(user) {
  return { id: user.id, name: user.name };
}

export function adminUser(user) {
  return {
    id: user.id,
    name: user.name,
    login: user.login,
    password: user.password,
    token: user.token
  };
}

export function getUserByToken(token) {
  const userId = tokenToUser.get(token);
  return userId ? users.get(userId) || null : null;
}

export function cleanupExpiredPairings(now = Date.now()) {
  for (const [id, pairing] of pairings) {
    if (pairing.expiresAt <= now) {
      challenges.delete(pairing.challenge);
      pairings.delete(id);
    }
  }
}
