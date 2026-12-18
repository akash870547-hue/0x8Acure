import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { authenticatedUser } from "../payments/razorpay.js";
import { fetchLimits, fetchPublicText, FetchError } from "../../lib/public-text.js";
import { assess, visibleText } from "./assess.js";
export function forgeApi({ reader = fetchPublicText, auth = authenticatedUser } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post(
    "/text",
    rateLimit({ windowMs: 60000, limit: 30, message: { error: "Please wait before assessing again." } }),
    (req, res) => {
      const body = z
        .object({ text: z.string().trim().min(1).max(48000) })
        .strict()
        .safeParse(req.body);
      if (!body.success)
        return res.status(400).json({ error: "Paste up to 48,000 characters of policy text." });
      res.json(assess(body.data.text));
    },
  );
  router.post("/url", ...fetchLimits(auth), async (req, res) => {
    const body = z
      .object({ url: z.string().trim().url().max(2048) })
      .strict()
      .safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Enter a public policy URL." });
    try {
      const { body: content, type } = await reader(body.data.url);
      const text = type === "text/html" ? visibleText(content) : content.trim();
      if (!text) return res.status(422).json({ error: "No policy text found. Paste it instead." });
      res.json(assess(text));
    } catch (e) {
      if (e instanceof FetchError) return res.status(e.status).json({ error: e.message });
      res.status(422).json({ error: "Could not assess this policy." });
    }
  });
  return router;
}
