import { Router } from "express";
import { users, publicUser } from "../state.js";

export function createUserRouter() {
  const router = Router();

  // Public endpoint deliberately exposes only ID and full name.
  router.get("/public", (_req, res) => {
    res.json({
      users: [...users.values()]
        .filter(user => user.token)
        .map(publicUser)
        .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    });
  });

  return router;
}
