import { useEffect, useState } from "react";
import { CreditCard, Download, ArrowUpRight } from "lucide-react";
import { useSupabaseSession } from "../auth/SupabaseSession";
import { api } from "../lib/api";
import { startCheckout, type ServiceType } from "../services/paymentService";
import "./Billing.css";

type Product = { code: ServiceType | "assetpulse_pro"; name: string; amount: number; monthly: boolean };
type Purchase = {
  scope: string;
  sku: Product["code"];
  paidAt: string;
  product: { name: string };
  entitlement: { expiresAt: string; regenerations: number; artifact: { id: string } | null };
};
type Catalog = { products: Product[]; demo: boolean };
const destinations = {
  dpdpforge: "dpdpforge",
  storeshield: "storeshield",
  instant_audit_report: "breach",
  assetpulse_pro: "assetpulse",
};
const format = (amount: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount / 100,
  );
const rules =
  "Reports include 90 days of access and up to three corrections in the first 30 days for the same organisation or application.";
function useBilling() {
  const { session } = useSupabaseSession();
  const [catalog, setCatalog] = useState<Catalog>();
  const [library, setLibrary] = useState<Purchase[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, refresh] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLibrary([]);
    setError("");
    const token = session?.access_token;
    Promise.all([
      api<Catalog>("/api/billing/products"),
      token
        ? api<{ orders: Purchase[] }>("/api/billing/library", {}, token)
        : Promise.resolve({ orders: [] }),
    ])
      .then(([data, owned]) => {
        if (alive) {
          setCatalog(data);
          setLibrary(owned.orders);
        }
      })
      .catch(() => {
        if (alive) setError("Unable to load purchases. Please retry.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [session?.access_token, version]);
  return { session, catalog, library, error, loading, reload: () => refresh((n) => n + 1) };
}
function Retry({ reload, error }: { reload: () => void; error: string }) {
  return (
    <p role="alert">
      {error}{" "}
      <button type="button" className="btn secondary" onClick={reload}>
        Retry
      </button>
    </p>
  );
}
export function ReportCheckout({
  sku,
  input,
  appName,
}: {
  sku: ServiceType;
  input: unknown;
  appName?: string;
}) {
  const { session, catalog, library, error, loading, reload } = useBilling();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const scope = (appName ?? name).trim();
  const product = catalog?.products.find((p) => p.code === sku);
  const owned = library.filter(
    (p) =>
      p.sku === sku &&
      p.scope === scope.normalize("NFKC").toLowerCase().replace(/\s+/g, " ") &&
      p.entitlement.artifact,
  );
  async function submit(action: "pay" | "demo" | "correct", id?: string) {
    if (!session) {
      say("Sign in to purchase a report.");
      document.querySelector<HTMLElement>(".ap-auth-trigger")?.click();
      return;
    }
    if (!scope || scope.length > 120) {
      say("Enter an application or organisation name of up to 120 characters.");
      return;
    }
    setBusy(true);
    say("");
    const done = () => {
      setBusy(false);
      say("Report ready. Open your purchases to download it.");
      reload();
    };
    const fail = (reason: string) => {
      setBusy(false);
      say(reason);
    };
    const data = { service_type: sku, scope, input };
    try {
      if (action === "pay") await startCheckout(session, data, done, () => setBusy(false), fail);
      else {
        await api(
          "/api/billing/" + (action === "demo" ? "demo" : "artifacts/" + id + "/regenerate"),
          { method: "POST", body: JSON.stringify(data) },
          session.access_token,
        );
        done();
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to complete checkout.");
    }
  }
  if (loading) return <p role="status">Loading report options…</p>;
  if (error) return <Retry error={error} reload={reload} />;
  if (!product) return <p>Purchases unavailable.</p>;
  return (
    <div className="bill-checkout">
      {appName === undefined && (
        <label>
          Organisation or domain
          <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <small>Checkout saves your current inputs to your account. {rules}</small>
      {owned.map(
        ({ entitlement: e, paidAt }) =>
          e.regenerations < 3 &&
          Date.now() - Date.parse(paidAt) < 30 * 86400000 && (
            <button
              key={e.artifact!.id}
              type="button"
              disabled={busy}
              className="btn secondary"
              onClick={() => submit("correct", e.artifact!.id)}
            >
              Replace {new Date(paidAt).toLocaleString()} report · {3 - e.regenerations} corrections left
            </button>
          ),
      )}
      <button type="button" className="btn primary" disabled={busy} onClick={() => submit("pay")}>
        <CreditCard size={16} />
        {busy ? "Working…" : "Buy " + product.name + " · " + format(product.amount)}
      </button>
      <small>Includes taxes · PDF, {sku === "dpdpforge" ? "Markdown" : "DOCX"} and HTML</small>
      {catalog?.demo && (
        <button type="button" className="btn secondary" disabled={busy} onClick={() => submit("demo")}>
          Development demo · No charge
        </button>
      )}
      {message && <p role="status">{message}</p>}
      <a href="?view=pricing#purchases">My purchases →</a>
    </div>
  );
}

const drafts = {
  terms: [
    "Terms",
    "Review the scope of each paid report, billing period and access limits before publication.",
    rules,
  ],
  privacy: [
    "Privacy",
    "Checkout links a verified account to the payment reference, organisation or application name and report inputs. Reports are generated from stored data on request.",
    "Review data retention, processor disclosures and account deletion procedures before publication.",
  ],
  refunds: [
    "Refunds",
    "Confirmed full refunds revoke access to the corresponding purchase. Partial refunds require manual review.",
    "Review eligibility, contact details and the request process before publication.",
  ],
};
export function Billing() {
  const key = new URLSearchParams(location.search).get("page");
  const draft = key === "terms" || key === "privacy" || key === "refunds" ? drafts[key] : null;
  if (draft)
    return (
      <section className="billing">
        <span className="eyebrow">DRAFT · OWNER AND LEGAL REVIEW REQUIRED</span>
        <h1>{draft[0]}</h1>
        <div className="bill-card">
          <p>{draft[1]}</p>
          <p>{draft[2]}</p>
          <a href="?view=pricing">Return to pricing</a>
        </div>
      </section>
    );
  return <Pricing />;
}
function Pricing() {
  const { session, catalog, library, error, loading, reload } = useBilling();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  async function download(id: string, format: string) {
    if (!session) return;
    setBusy(true);
    setNotice("");
    try {
      const base = "/api/billing/artifacts/" + id;
      const { token } = await api<{ token: string }>(
        base + "/token",
        { method: "POST", body: JSON.stringify({ format, part: parts[id] || undefined }) },
        session.access_token,
      );
      const res = await fetch(
        (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "") + base + "/download",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
          body: JSON.stringify({ token }),
        },
      );
      if (!res.ok) throw Error();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "0x8Acure-" + id + (parts[id] ? "-" + parts[id] : "") + "." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch {
      setNotice("Download unavailable. Refresh purchases and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="billing">
      <span className="eyebrow">CYBER LAB / INR · TAXES INCLUDED</span>
      <h1>Pricing & purchases</h1>
      <p>{rules} Subscription access follows the paid billing period.</p>
      {loading ? (
        <p role="status">Loading pricing…</p>
      ) : error ? (
        <Retry error={error} reload={reload} />
      ) : (
        <>
          <div className="bill-grid">
            {catalog?.products.map((p) => (
              <article className="bill-card" key={p.code}>
                <span className="eyebrow">
                  {p.monthly ? "MONTHLY" : p.code === "dpdpforge" ? "FOUR DRAFTS" : "ONE REPORT"}
                </span>
                <h2>{p.name}</h2>
                <strong>
                  {format(p.amount)}
                  <small>{p.monthly ? " / month" : " once"}</small>
                </strong>
                <p>
                  {p.monthly
                    ? "Monitor up to 15 domains."
                    : p.code === "dpdpforge"
                      ? "Privacy notice, consent copy, grievance policy and rights workflow. Drafts need legal review."
                      : p.code === "storeshield"
                        ? "Application profile and extended release checklist."
                        : "Incident summary, control review and follow-up actions."}
                </p>
                <a className="btn secondary" href={"?view=" + destinations[p.code]}>
                  Open tool <ArrowUpRight size={16} />
                </a>
              </article>
            ))}
          </div>
          <div id="purchases" className="bill-row">
            <h2>My purchases</h2>
            <button className="btn secondary" onClick={reload}>
              Refresh
            </button>
          </div>
          {!session ? (
            <p>Sign in to view your purchases.</p>
          ) : !library.length ? (
            <p>No active purchases. If you just paid, refresh after confirmation.</p>
          ) : null}
          {notice && <p role="alert">{notice}</p>}
          {library.map(({ scope, sku, product, entitlement: e, paidAt }, i) => (
            <article className="bill-card bill-row" key={e.artifact?.id || i}>
              <div>
                <h3>{product.name}</h3>
                <p>
                  {scope} · Purchased {new Date(paidAt).toLocaleDateString()} · Access until{" "}
                  {new Date(e.expiresAt).toLocaleString()}
                </p>
              </div>
              {e.artifact && sku === "dpdpforge" && (
                <select
                  aria-label={"Document for " + scope}
                  className="bill-part"
                  value={parts[e.artifact.id] || ""}
                  onChange={(event) => setParts({ ...parts, [e.artifact!.id]: event.target.value })}
                >
                  <option value="">Full pack</option>
                  <option value="notice">Privacy notice</option>
                  <option value="consent">Consent copy</option>
                  <option value="grievance">Grievance policy</option>
                  <option value="rights">Rights-request workflow</option>
                </select>
              )}
              {e.artifact &&
                (sku === "dpdpforge" ? ["pdf", "md", "html"] : ["pdf", "docx", "html"]).map((f) => (
                  <button
                    className="btn secondary"
                    key={f}
                    disabled={busy}
                    onClick={() => download(e.artifact!.id, f)}
                  >
                    <Download size={15} />
                    {f === "md" ? "Markdown" : f.toUpperCase()}
                  </button>
                ))}
            </article>
          ))}
        </>
      )}
      <nav className="bill-row">
        {Object.entries(drafts).map(([id, [name]]) => (
          <a key={id} href={"?view=pricing&page=" + id}>
            {name} · Draft
          </a>
        ))}
      </nav>
    </section>
  );
}
