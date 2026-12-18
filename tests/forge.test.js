import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import request from "supertest";
import express from "express";
import { createPublicTextFetcher, publicAddress, FetchError } from "../lib/public-text.js";
import { forgeApi } from "../services/dpdpforge/api.js";
import { assess, visibleText } from "../services/dpdpforge/assess.js";

function reply(content = ["policy"], headers = {}, statusCode = 200) {
  return Object.assign(Readable.from(content.map((s) => Buffer.from(s))), {
    statusCode,
    headers: { "content-type": "text/plain", ...headers },
  });
}
const lookup = async () => ["93.184.216.34"];
const url = "https://example.org/privacy";
describe("Public policy reader", () => {
  it.each([
    "0.0.0.0",
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "100.64.0.1",
    "100.127.255.255",
    "169.254.1.1",
    "192.0.2.3",
    "198.18.0.1",
    "224.0.0.1",
    "240.0.0.7",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1234",
    "fd00::1",
    "fc00::1",
    "ff02::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "::ffff:172.16.0.1",
    "::ffff:7f00:1",
    "64:ff9b::a00:1",
    "3fff::1",
    "not-an-ip",
  ])("rejects %s", (address) => expect(publicAddress(address)).toBe(false));
  it.each(["172.15.255.255", "172.32.0.1", "8.8.8.8", "2606:4700:4700::1111"])(
    "allows global address %s",
    (address) => expect(publicAddress(address)).toBe(true),
  );
  it.each([
    "file:///local",
    "ftp://example.org",
    "https://example.org:8443",
    "http://name@example.org",
    "https://[::1]",
    "http://[::ffff:7f00:1]",
    "http://127.1",
  ])("rejects disallowed URL %s", async (value) => {
    const send = vi.fn();
    await expect(createPublicTextFetcher({ lookup, request: send })(value)).rejects.toBeInstanceOf(
      FetchError,
    );
    expect(send).not.toHaveBeenCalled();
  });
  it("rejects mixed DNS results", async () => {
    const send = vi.fn();
    await expect(
      createPublicTextFetcher({ lookup: async () => ["8.8.8.8", "fd00::1"], request: send })(url),
    ).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it("pins the numeric address, keeps TLS identity and validates a redirect even to the same host", async () => {
    const resolve = vi.fn().mockResolvedValueOnce(["93.184.216.34"]).mockResolvedValueOnce(["172.20.0.1"]);
    const send = vi.fn(() => reply([], { location: "/new" }, 302));
    await expect(createPublicTextFetcher({ lookup: resolve, request: send })(url)).rejects.toThrow();
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      hostname: "93.184.216.34",
      port: 443,
      servername: "example.org",
      rejectUnauthorized: true,
      agent: false,
      headers: { Host: "example.org" },
    });
  });
  it("follows a public redirect on port 80 and pins IPv6", async () => {
    const send = vi
      .fn()
      .mockReturnValueOnce(reply([], { location: "http://[2606:4700:4700::1111]/text" }, 301))
      .mockReturnValueOnce(reply());
    expect((await createPublicTextFetcher({ lookup, request: send })(url)).body).toBe("policy");
    expect(send.mock.calls[1][0]).toMatchObject({ hostname: "2606:4700:4700::1111", port: 80 });
  });
  it("limits the full redirect chain", async () => {
    const send = vi.fn(() => reply([], { location: "/loop" }, 307));
    await expect(createPublicTextFetcher({ lookup, request: send })(url)).rejects.toThrow(/redirect/);
    expect(send).toHaveBeenCalledTimes(4);
  });
  it.each([
    [["abc", "de"], {}],
    [[], { "content-length": "5" }],
  ])("bounds the response bytes", async (chunks, headers) => {
    await expect(
      createPublicTextFetcher({ lookup, maxBytes: 4, request: () => reply(chunks, headers) })(url),
    ).rejects.toMatchObject({ status: 413 });
  });
  it.each([{ "content-type": "application/json" }, { "content-encoding": "gzip" }])(
    "rejects unsupported content",
    async (headers) => {
      await expect(
        createPublicTextFetcher({ lookup, request: () => reply([], headers) })(url),
      ).rejects.toThrow();
    },
  );
  it("caps concurrency and releases slots on timeout", async () => {
    const read = createPublicTextFetcher({
      timeout: 30,
      concurrency: 1,
      lookup: vi
        .fn()
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockImplementation(lookup),
      request: () => reply(),
    });
    const first = read(url);
    await expect(read(url)).rejects.toMatchObject({ status: 429 });
    await expect(first).rejects.toMatchObject({ status: 504 });
    expect((await read(url)).body).toBe("policy");
  });
});
const sample =
  "We use your email address to deliver your orders. Withdraw consent and exercise your rights via privacy@example.org. You have the right to access, correct and erase your data. Nominate a person. Contact our grievance officer, then complain to the Data Protection Board of India.";
it("returns exact evidence with official citations and an India date", () => {
  const result = assess(sample, new Date("2026-12-16T19:00:00Z"));
  expect(result.score).toBe(100);
  expect(result.badge).toBe("Self-assessed with 0x8Acure on 2026-12-17");
  for (const r of result.results) {
    expect(r.status).toBe("possibly present");
    expect(sample).toContain(r.evidence);
    expect(r.evidence).toContain(r.matched);
    expect(r.source).toMatch(/^https:\/\/www.meity.gov.in\/.*pdf#page=/);
  }
  expect(result.commencement.phases[2]).toMatchObject({ month: "2027-05", months: 18 });
  expect(assess("No details.").score).toBe(0);
  expect(assess("Withdraw consent. Withdraw consent.").score).toBe(10);
});
it("ignores scripts, styles and hidden elements, and decodes entities", () => {
  expect(
    visibleText(
      "<head><title>ignored</title></head><script>secret</script><style>noise</style><div hidden>hidden</div><p>Terms &amp; privacy</p>",
    ),
  ).toBe("Terms & privacy");
});
function client() {
  const app = express();
  const read = vi.fn(async () => ({
    type: "text/html",
    body: "<p>Email address</p><script>withdraw consent</script>",
  }));
  app.use(express.json());
  app.use(forgeApi({ reader: read, auth: async () => ({ id: "verified-user" }) }));
  return { http: request(app), read };
}
it("separates text and URL input and never fetches pasted content", async () => {
  const { http, read } = client();
  await http.post("/text").send({ text: "   " }).expect(400);
  await http.post("/text").send({ text: sample, url }).expect(400);
  const res = await http.post("/text").send({ text: sample }).expect(200);
  expect(res.headers["cache-control"]).toBe("no-store");
  expect(read).not.toHaveBeenCalled();
  const page = await http.post("/url").send({ url }).expect(200);
  expect(page.body.score).toBe(10);
});
it.each([
  ["", 12],
  ["session", 6],
])("enforces independent IP and user limits", async (token, count) => {
  const { http, read } = client();
  for (let i = 0; i <= count; i++)
    await http
      .post("/url")
      .set("Authorization", token)
      .send({ url })
      .expect(i === count ? 429 : 200);
  expect(read).toHaveBeenCalledTimes(count);
});
