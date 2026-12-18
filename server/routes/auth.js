import { Router } from "express";
import {
  users, pairings, challenges, randomId, randomToken,
  publicUser, cleanupExpiredPairings, revokeUserToken, tokenToUser
} from "../state.js";
import { config } from "../config.js";

export function createAuthRouter() {
  const router = Router();

  router.post("/verify", (req, res) => {
    const authorization = req.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return res.json({ valid: false });

    const userId = tokenToUser.get(token);
    const user = userId ? users.get(userId) : null;

    if (!user || (req.body?.userId && req.body.userId !== user.id)) {
      return res.json({ valid: false });
    }

    return res.json({ valid: true, user: publicUser(user) });
  });

  router.post("/pairing/start", (req, res) => {
    cleanupExpiredPairings();

    const userId = String(req.body?.userId || "");
    const user = users.get(userId);

    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    const pairingId = randomId("pairing");
    const challenge = randomToken(32);
    const expiresAt = Date.now() + config.pairingTtlMs;

    const pairing = {
      pairingId,
      challenge,
      userId,
      status: "pending",
      createdAt: new Date().toISOString(),
      expiresAt,
      scannedAt: null,
      approvedAt: null
    };

    pairings.set(pairingId, pairing);
    challenges.set(challenge, pairingId);

    res.status(201).json({
      pairingId,
      qrPayload: { challenge },
      expiresAt: new Date(expiresAt).toISOString()
    });
  });

  router.get("/pairing/:pairingId", (req, res) => {
    cleanupExpiredPairings();
    const pairing = pairings.get(req.params.pairingId);

    if (!pairing) return res.json({ status: "expired" });

    if (pairing.status === "approved") {
      const user = users.get(pairing.userId);
      if (!user?.token) return res.json({ status: "rejected" });
      return res.json({
        status: "approved",
        token: user.token,
        user: publicUser(user)
      });
    }

    res.json({ status: pairing.status });
  });

  router.delete("/pairing/:pairingId", (req, res) => {
    const pairing = pairings.get(req.params.pairingId);
    if (pairing) {
      challenges.delete(pairing.challenge);
      pairings.delete(pairing.pairingId);
    }
    res.json({ success: true });
  });

  router.post("/logout", (_req, res) => {
    // Client clears its local token. The user's long-lived device token remains
    // valid so the user can sign in again without repeating device pairing.
    res.json({ success: true });
  });

  return router;
}
