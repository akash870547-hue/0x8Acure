import { Component, lazy, Suspense, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { Activity, ArrowUpRight, Calculator, Fingerprint, Globe2, ShieldCheck, FileText, ChevronRight } from "lucide-react";
import { SupabaseAuthControls } from "./auth/SupabaseSession";

const ForensicsEngine = lazy(() => import("./components/ForensicsEngine/ForensicsEngine").then(module => ({ default: module.ForensicsEngine })));
const AppComplianceScanner = lazy(() => import("./components/AppComplianceScanner").then(module => ({ default: module.AppComplianceScanner })));
const BreachEstimator = lazy(() => import("./components/BreachEstimator/BreachEstimator").then(module => ({ default: module.BreachEstimator })));
const PrivacyPolicyGenerator = lazy(() => import("./components/PrivacyPolicyGenerator/PrivacyPolicyGenerator").then(module => ({ default: module.PrivacyPolicyGenerator })));
const AssetPulseDashboard = lazy(() => import("./components/AssetPulse/AssetPulseDashboard").then(module => ({ default: module.AssetPulseDashboard })));
const Billing = lazy(() => import("./components/Billing").then(m=>({default:m.Billing})));
const DPDPForge=lazy(()=>import("./components/DPDPForge").then(m=>({default:m.DPDPForge})));
type Tool = "dpdpforge" | "pricing" | "forensics" | "storeshield" | "breach" | "policy-generator" | "assetpulse";

const tools: { id: Tool; label: string; description: string; group: string; icon: typeof Activity }[] = [
  { id: "forensics", label: "ForensiX", description: "DFIR log & artifact analysis", group: "Security operations", icon: Fingerprint },
  { id: "dpdpforge", label: "DPDPForge", description: "Policy review & drafts", group: "Privacy & compliance", icon: FileText },
  { id: "storeshield", label: "StoreShield", description: "Application compliance audit", group: "Privacy & compliance", icon: ShieldCheck },
  { id: "breach", label: "Breach liability", description: "Statutory exposure estimator", group: "Privacy & compliance", icon: Calculator },
  { id: "policy-generator", label: "LexConsent", description: "Privacy notice generator", group: "Privacy & compliance", icon: FileText },
  { id: "pricing", label: "Pricing & purchases", description: "Plans and reports", group: "Account", icon: FileText },
  { id: "assetpulse", label: "AssetPulse", description: "Asset monitoring", group: "Security operations", icon: Globe2 },
];

function toolFromLocation(): Tool {
  const view = new URLSearchParams(window.location.search).get("view");
  if (view === "storeshield" || view === "compliance") return "storeshield";
  if (view === "policy-generator") return "policy-generator";
  if(view==="dpdpforge") return "dpdpforge";
  if (view === "pricing") return "pricing";
  if (view === "assetpulse") return "assetpulse";
  if (view === "breach" || view === "estimator") return "breach";
  return "forensics";
}

class ModuleErrorBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };

  static getDerivedStateFromError() {
    return { error: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("CyberLab module failed to load.", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return <section className="engine-error" role="alert">
        <h2>Workbench module unavailable</h2>
        <p>The requested tool could not be loaded. Check your connection and reload the application.</p>
        <button className="btn secondary" onClick={() => window.location.reload()}>Reload workbench</button>
      </section>;
    }
    return this.props.children;
  }
}

function App() {
  const [tool, setTool] = useState<Tool>(toolFromLocation);

  useEffect(() => {
    const handleBack = () => setTool(toolFromLocation());
    window.addEventListener("popstate", handleBack);
    return () => window.removeEventListener("popstate", handleBack);
  }, []);

  const navigate = (next: Tool) => {
    setTool(next);
    const url = new URL(window.location.href);
    url.searchParams.delete("page");
    url.searchParams.set("view", next);
    window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const selected = tools.find(item => item.id === tool)!;
  const academyHref = new URL("../", new URL(import.meta.env.BASE_URL, window.location.origin)).pathname;

  return <div className="app-shell cyber-workspace">
    <a className="skip-link" href="#main-content">Skip to workbench</a>
    <header className="topbar cyber-topbar">
      <a className="brand cyber-brand" href={academyHref} aria-label="0x8Acure Academy">
        <span className="brand-mark"><ShieldCheck size={21} strokeWidth={1.8}/></span>
        <span>0x8Acure<small>CYBER LAB</small></span>
      </a>
      <span className="cyber-header-caption">Security workbench</span>
      <div className="cyber-header-actions"><a className="academy-link" href={academyHref}>DPDP Academy <ArrowUpRight size={15}/></a><SupabaseAuthControls/></div>
    </header>
    <div className="app-layout cyber-layout">
      <aside className="sidebar cyber-sidebar">
        <nav aria-label="Security workbenches">
          {["Privacy & compliance", "Security operations","Account"].map(group => <div className="workbench-nav-group" key={group}>
            <div className="sidebar-label">{group}</div>
            {tools.filter(item => item.group === group).map(({ id, label, description, icon: Icon }) => <button
              key={id}
              data-tool={id}
              type="button"
              className={tool === id ? "side-item active" : "side-item"}
              aria-current={tool === id ? "page" : undefined}
              onClick={() => navigate(id)}
            ><Icon size={19} strokeWidth={1.7}/><span><strong>{label}</strong><small>{description}</small></span></button>)}
          </div>)}
        </nav>
        <div className="sidebar-bottom"><p>Built for learning and authorized defensive security work.</p><a href={academyHref} className="legacy-link">Return to Academy <ArrowUpRight size={13}/></a></div>
      </aside>
      <main id="main-content" className="main-content cyber-main" tabIndex={-1}>
        <div className="workbench-status"><span>Cyber Lab <ChevronRight size={13}/> {selected.group} <ChevronRight size={13}/> <b>{selected.label}</b></span></div>
        <ModuleErrorBoundary key={tool}>
          <Suspense fallback={<div className="panel content-loading" role="status">Loading {selected.label}…</div>}>
            {tool==="dpdpforge"?<DPDPForge/>:tool === "pricing" ? <Billing/> : tool === "forensics" ? <ForensicsEngine/> : tool === "storeshield" ? <AppComplianceScanner/> : tool === "policy-generator" ? <PrivacyPolicyGenerator/> : tool === "assetpulse" ? <AssetPulseDashboard/> : <BreachEstimator/>}
          </Suspense>
        </ModuleErrorBoundary>
      </main>
    </div>
    <footer className="app-footer cyber-footer"><span>0x8Acure · Cyber Lab</span><span>Authorized defensive use only.</span></footer>
  </div>;
}

export default App;
