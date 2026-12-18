import http from "node:http";
import https from "node:https";
import { Resolver } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { rateLimit } from "express-rate-limit";

export class FetchError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}
const blocked = () => new FetchError("Use a public HTTP or HTTPS policy URL on port 80 or 443.");
export function publicAddress(value) {
  if (!isIP(value) || value.includes("%")) return false;
  const address = ipaddr.parse(value);
  if (address.range() !== "unicast") return false;
  if (address.kind() === "ipv6") {
    // Only globally routed unicast. Exclude transition, documentation and special-use space.
    return (
      address.match(ipaddr.parse("2000::"), 3) &&
      !address.match(ipaddr.parse("2001::"), 23) &&
      !address.match(ipaddr.parse("2002::"), 16) &&
      !address.match(ipaddr.parse("3fff::"), 20)
    );
  }
  return !address.match(ipaddr.parse("192.0.0.0"), 24) && !address.match(ipaddr.parse("192.88.99.0"), 24);
}

async function resolve(host, signal) {
  const resolver = new Resolver();
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const records = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    return records.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
function get(options) {
  return new Promise((resolve, reject) => {
    const client = options.protocol === "https:" ? https : http;
    client.get(options, resolve).on("error", reject);
  });
}
export function createPublicTextFetcher({
  lookup = resolve,
  request = get,
  timeout = 8000,
  maxBytes = 512 * 1024,
  maxRedirects = 3,
  concurrency = 4,
} = {}) {
  let running = 0;
  return async function fetchText(input) {
    if (running >= concurrency) throw new FetchError("Policy reader busy. Please retry.", 429);
    running++;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(), timeout);
    const aborted = new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new FetchError("The policy request timed out.", 504)), {
        once: true,
      }),
    );
    async function read() {
      let url;
      try {
        url = new URL(input);
      } catch {
        throw blocked();
      }
      for (let hop = 0; ; hop++) {
        signal.throwIfAborted();
        const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
        if (
          !["http:", "https:"].includes(url.protocol) ||
          ![80, 443].includes(port) ||
          url.username ||
          url.password ||
          url.href.length > 2048
        )
          throw blocked();
        const host = url.hostname.replace(/^\[|\]$/g, "");
        const addresses = isIP(host) ? [host] : await lookup(host, signal);
        signal.throwIfAborted();
        if (!addresses.length || !addresses.every(publicAddress)) throw blocked();
        // Numeric destination prevents a second name lookup. Preserve the original host for HTTP and TLS.
        const response = await request({
          protocol: url.protocol,
          hostname: addresses[0],
          port,
          path: url.pathname + url.search,
          headers: { Host: url.host, Accept: "text/plain, text/html", "Accept-Encoding": "identity" },
          ...(url.protocol === "https:" && !isIP(host) ? { servername: host } : {}),
          rejectUnauthorized: true,
          signal,
          agent: false,
          maxHeaderSize: 16384,
        });
        try {
          const { statusCode, headers } = response;
          if ([301, 302, 303, 307, 308].includes(statusCode)) {
            if (hop >= maxRedirects || !headers.location)
              throw new FetchError("Too many or invalid redirects.");
            url = new URL(headers.location, url);
            continue;
          }
          if (statusCode !== 200) throw new FetchError("Policy unavailable. Paste the text instead.");
          const type = String(headers["content-type"] || "")
            .split(";")[0]
            .trim()
            .toLowerCase();
          if (
            !["text/html", "text/plain"].includes(type) ||
            !["identity", undefined].includes(headers["content-encoding"])
          )
            throw new FetchError("Only uncompressed HTML and text policies are supported.");
          const tooLarge = () => new FetchError("Policy exceeds the size limit. Paste an excerpt.", 413);
          if (Number(headers["content-length"]) > maxBytes) throw tooLarge();
          const chunks = [];
          let bytes = 0;
          for await (const chunk of response) {
            bytes += chunk.length;
            if (bytes > maxBytes) throw tooLarge();
            chunks.push(chunk);
          }
          return { type, body: Buffer.concat(chunks).toString("utf8") };
        } finally {
          response.destroy();
        }
      }
    }
    try {
      return await Promise.race([read(), aborted]);
    } catch (e) {
      if (e instanceof FetchError) throw e;
      throw new FetchError("Could not read this policy. Paste the text instead.");
    } finally {
      clearTimeout(timer);
      running--;
    }
  };
}
export const fetchPublicText = createPublicTextFetcher();
export function fetchLimits(authenticate) {
  const settings = {
    windowMs: 60000,
    legacyHeaders: false,
    standardHeaders: "draft-8",
    message: { error: "Policy request limit reached. Try again shortly." },
  };
  return [
    rateLimit({ ...settings, limit: 12 }),
    async (req, res, next) => {
      if (req.headers.authorization) {
        try {
          req.policyUser = (await authenticate(req)).id;
        } catch {
          return res.status(401).json({ error: "Sign in again before reading a URL." });
        }
      }
      next();
    },
    rateLimit({
      ...settings,
      limit: 6,
      keyGenerator: (req) => req.policyUser,
      skip: (req) => !req.policyUser,
    }),
  ];
}
