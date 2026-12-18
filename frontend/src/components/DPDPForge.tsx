import { useState } from "react";
import { ArrowRight, FileText, Globe2, Search, BookOpen, Check, Minus } from "lucide-react";
import { api } from "../lib/api";
import { useSupabaseSession } from "../auth/SupabaseSession";
import { PrivacyPolicyGenerator } from "./PrivacyPolicyGenerator/PrivacyPolicyGenerator";
import "./DPDPForge.css";

type Result = {
  badge: string;
  score: number;
  version: string;
  topMissing: string[];
  results: {
    item: string;
    citation: string;
    source: string;
    evidence: string | null;
    matched: string | null;
    status: string;
  }[];
  commencement: {
    phases: { rules: string; month: string; months: number }[];
    sources: Record<string, string>;
  };
};
function Evidence({ result }: { result: Result }) {
  const { phases, sources } = result.commencement;
  return (
    <section className="forge-results" aria-label="Assessment results">
      <div className="forge-summary">
        <div
          className="forge-score"
          style={{ background: "conic-gradient(var(--accent) " + result.score + "%,var(--border) 0)" }}
        >
          <div>
            <b>{result.score}</b>
            <small>OUT OF 100</small>
          </div>
        </div>
        <div>
          <span className="eyebrow">INDICATIVE SCORE · {result.version}</span>
          <h2>{result.topMissing.length ? "Top items to review" : "All ten text signals found"}</h2>
          {result.topMissing.length > 0 && (
            <ol>
              {result.topMissing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          )}
          <p>
            Each English text match adds 10 points. Matches can miss context, negation and wording in other
            languages. Check the policy and actual practices separately.
          </p>
        </div>
      </div>
      <span className="forge-badge">{result.badge}</span>
      <p>
        Readiness check · Rules {phases[2].rules} from{" "}
        {new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
          new Date(phases[2].month + "-01"),
        )}
        .
      </p>
      <details>
        <summary>
          <BookOpen size={16} /> Gazette commencement schedule
        </summary>
        {phases.map((p) => (
          <p key={p.month}>
            Rules {p.rules} ·{" "}
            {new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
              new Date(p.month + "-01"),
            )}{" "}
            · {p.months ? p.months + " months after publication" : "on publication"}
          </p>
        ))}
        <p>
          Schedule based on Rule 1. The score includes future provisions for planning and does not determine
          which duties apply to you.
        </p>
        <div className="forge-links">
          {Object.entries({
            rules: "G.S.R. 846(E)",
            correction: "Corrigendum",
            enforcement: "Act commencement",
            act: "Act text",
          }).map(([key, name]) => (
            <a key={key} href={sources[key]} target="_blank" rel="noreferrer">
              {name} ↗
            </a>
          ))}
        </div>
      </details>
      <h2>Evidence by provision</h2>
      {result.results.map((r) => (
        <article className="forge-evidence" key={r.item}>
          <div className="forge-line">
            <strong>{r.item}</strong>
            <span className={r.matched ? "forge-hit" : "forge-gap"}>
              {r.matched ? <Check size={14} /> : <Minus size={14} />}
              {r.status}
            </span>
          </div>
          <a href={r.source} target="_blank" rel="noreferrer">
            {r.citation} ↗
          </a>
          {r.evidence && r.matched && (
            <blockquote>
              {r.evidence.slice(0, r.evidence.indexOf(r.matched))}
              <mark>{r.matched}</mark>
              {r.evidence.slice(r.evidence.indexOf(r.matched) + r.matched.length)}
            </blockquote>
          )}
        </article>
      ))}
    </section>
  );
}
export function DPDPForge() {
  const { session } = useSupabaseSession();
  const [mode, setMode] = useState<"text" | "url">("text");
  const [values, setValues] = useState({ text: "", url: "" });
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [pack, setPack] = useState(false);
  async function assess() {
    setBusy(true);
    setResult(undefined);
    setError("");
    try {
      setResult(
        await api<Result>(
          "/api/dpdpforge/" + mode,
          { method: "POST", body: JSON.stringify({ [mode]: values[mode].trim() }) },
          session?.access_token,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to review the notice. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="forge">
      <header>
        <span className="eyebrow">
          <span className="online-dot" /> INDIA · PRIVACY &amp; CONSENT
        </span>
        <h1>
          DPDP<span>Forge</span>
        </h1>
        <p>
          Review a privacy notice against the DPDP Act and Rules. Trace every match to the original wording.
        </p>
      </header>
      <div className="forge-grid">
        <div className="forge-main">
          <form
            className="forge-box"
            onSubmit={(e) => {
              e.preventDefault();
              void assess();
            }}
          >
            <div className="forge-tabs">
              {(["text", "url"] as const).map((key) => (
                <button
                  key={key}
                  disabled={busy}
                  type="button"
                  aria-pressed={mode === key}
                  onClick={() => {
                    setMode(key);
                    setError("");
                    setResult(undefined);
                  }}
                >
                  {key === "text" ? (
                    <>
                      <FileText size={16} />
                      Paste text
                    </>
                  ) : (
                    <>
                      <Globe2 size={16} />
                      Policy URL
                    </>
                  )}
                </button>
              ))}
            </div>
            <label>
              {mode === "text" ? "Privacy notice" : "Public policy URL"}
              {mode === "text" ? (
                <textarea
                  rows={9}
                  disabled={busy}
                  maxLength={48000}
                  value={values.text}
                  placeholder="Paste the policy in English. Remove personal or sensitive details first."
                  onChange={(e) => {
                    setValues({ ...values, text: e.target.value });
                    setResult(undefined);
                  }}
                />
              ) : (
                <input
                  type="url"
                  disabled={busy}
                  maxLength={2048}
                  placeholder="https://example.org/privacy"
                  value={values.url}
                  onChange={(e) => {
                    setValues({ ...values, url: e.target.value });
                    setResult(undefined);
                  }}
                />
              )}
            </label>
            <small>
              {mode === "text"
                ? "Text goes to the assessment server and is not saved."
                : "Use a public link without secrets. Only static HTML or plain text is read."}
            </small>
            <div className="forge-line">
              <span>
                {mode === "text"
                  ? values.text.length.toLocaleString("en-IN") + " / 48,000"
                  : "Public pages only"}
              </span>
              <button className="btn primary" disabled={busy || !values[mode].trim()}>
                <Search size={16} />
                {busy ? "Reviewing…" : "Assess for free"}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
          </form>
          <div aria-live="polite">{result && <Evidence result={result} />}</div>
        </div>
        <aside className="forge-box forge-offer">
          <span className="eyebrow">LEXCONSENT · DOCUMENT PACK</span>
          <h2>Turn your answers into four drafts</h2>
          <ul>
            {["Privacy notice", "Consent copy", "Grievance policy", "Rights-request workflow"].map((item) => (
              <li key={item}>
                <FileText size={15} />
                {item}
              </li>
            ))}
          </ul>
          <strong>
            ₹999 <small>once · taxes included</small>
          </strong>
          <p>PDF, Markdown and HTML. Each draft needs legal review.</p>
          <button
            className="btn secondary"
            onClick={() => {
              setPack(true);
              requestAnimationFrame(() =>
                document.getElementById("forge-pack")?.scrollIntoView({ block: "start" }),
              );
            }}
          >
            Prepare my pack <ArrowRight size={15} />
          </button>
          <small>
            90 days of access · 3 corrections in the first 30 days for the same organisation and domain.
          </small>
          <a href="?view=pricing#purchases">My purchases ↗</a>
        </aside>
      </div>
      {pack && (
        <div id="forge-pack">
          <PrivacyPolicyGenerator forge />
        </div>
      )}
    </div>
  );
}
