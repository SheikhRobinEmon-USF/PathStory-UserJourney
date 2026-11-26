"use client";

import { Activity, ArrowRight, BookOpen, ChartNoAxesColumnIncreasing, ChevronDown, ChevronRight, CircleHelp, Code2, Database, GitFork, LayoutGrid, LogIn, Menu, NotebookPen, Settings2, ShieldCheck, ShoppingBag, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { api, apiUrl, getConnection, setConnection, type Connection } from "./api";
import { demoEvents, useDemo } from "./demo";
import { reportLink, titles, type View } from "./navigation";
import { Events, People, SDK, Settings } from "./operations";
import { Funnels, Overview, Paths, Retention, Stories } from "./reports";
import { SampleStore } from "./sample";
import { Heading, Notice } from "./ui";

const reports = [
  { key: "overview", label: "Overview", icon: LayoutGrid }, { key: "events", label: "Events", icon: Activity },
  { key: "funnels", label: "Funnels", icon: GitFork }, { key: "paths", label: "Paths", icon: GitFork, rotate: true },
  { key: "retention", label: "Retention", icon: ChartNoAxesColumnIncreasing }, { key: "people", label: "People", icon: UsersRound },
  { key: "stories", label: "Stories", icon: NotebookPen },
] as const;
const developer = [
  { key: "sdk", label: "SDK quickstart", icon: Code2 }, { key: "sample-store", label: "Sample store", icon: ShoppingBag },
  { key: "settings", label: "Privacy & settings", icon: Settings2 },
] as const;
const connectionListeners = new Set<() => void>();
function subscribeConnection(listener: () => void) {
  connectionListeners.add(listener);
  const timer = window.setInterval(listener, 30000);
  return () => { window.clearInterval(timer); connectionListeners.delete(listener); };
}
function changeConnection(next: Connection | null) {
  setConnection(next);
  connectionListeners.forEach((listener) => listener());
}
const projectName = (project: string) => project === "demo-store" ? "Northstar Supply" : "Independent Store";

export function Workspace({ view, projectId }: { view: View; projectId: string }) {
  const demo = useDemo();
  const connection = useSyncExternalStore(subscribeConnection, getConnection, () => null);
  const [refresh, setRefresh] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [login, setLogin] = useState(false);
  const changed = useCallback(() => setRefresh((count) => count + 1), []);
  const events = useMemo(() => projectId === "demo-store" ? demoEvents(demo) : [], [demo, projectId]);
  const props = { project: projectId, events, connection, refresh };
  const href = (key: typeof reports[number]["key"] | typeof developer[number]["key"]) =>
    key === "sdk" || key === "sample-store" ? `/${key}/` : reportLink(projectId, key);

  return <div className="workspace">
    <a href="#main" className="skip-link">Skip to content</a>
    {mobile && <button type="button" className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? "open" : ""}`}>
      <Link href="/" className="brand" aria-label="PathStory home"><span className="brand-mark"><GitFork size={22} strokeWidth={2.3} /></span><span>PathStory</span></Link>
      <Link className="project-card" href="/projects/"><span className="project-icon"><ShoppingBag size={17} /></span><span><strong>{projectName(projectId)}</strong><small>{connection ? "Connected workspace" : "Retail workspace"}</small></span><ChevronDown size={15} className="project-chevron" /></Link>
      <nav aria-label="Workspace navigation">
        <div className="nav-group"><h2>Analyze</h2>{reports.map(({ key, label, icon: Icon, ...style }) => <Link key={key} href={href(key)}
          aria-current={view === key ? "page" : undefined} onClick={() => setMobile(false)}><Icon size={17} strokeWidth={1.8} className={"rotate" in style ? "rotate-icon" : undefined} /> {label}</Link>)}</div>
        <div className="nav-group"><h2>Developer</h2>{developer.map(({ key, label, icon: Icon }) => <Link key={key} href={href(key)}
          aria-current={view === key ? "page" : undefined} onClick={() => setMobile(false)}><Icon size={17} strokeWidth={1.8} /> {label}</Link>)}</div>
      </nav>
      <div className="sidebar-footer"><span className="footer-icon"><ShieldCheck size={17} /></span><div><strong>Privacy first</strong><small>{connection ? "Consent-gated collection" : "Synthetic data only"}</small></div></div>
    </aside>
    <div className="workspace-body">
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu" aria-label="Open navigation" aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Menu size={21} /></button>
        <div className="breadcrumb"><Link href="/projects/">Workspace</Link><ChevronRight size={13} /><span>{titles[view]}</span></div>
        <div className="top-actions"><span className="mode"><i />{connection ? "Local collector" : "Seeded demo"}</span>
          {apiUrl && <button className="icon-button" type="button" aria-label={connection ? "Disconnect local collector" : "Connect local collector"}
            onClick={() => connection ? changeConnection(null) : setLogin(true)}><LogIn size={18} /></button>}
          <Link href="/sdk/" className="icon-button help-link" aria-label="SDK help"><CircleHelp size={19} /></Link>
        </div>
      </header>
      <main id="main" tabIndex={-1}><div className="content">
        {projectId !== "demo-store" && !connection ? <><Heading title={projectName(projectId)} description="Sign in to view a local tenant workspace." /><Notice>Connect the local collector with the tenant’s authorized account.</Notice></> :
          <Suspense fallback={<Notice>Loading workspace…</Notice>}>
            {view === "overview" && <Overview {...props} />}
            {view === "funnels" && <Funnels {...props} />}
            {view === "paths" && <Paths {...props} />}
            {view === "retention" && <Retention {...props} />}
            {view === "stories" && <Stories {...props} stories={demo.stories} changed={changed} />}
            {view === "events" && <Events {...props} />}
            {view === "people" && <People {...props} />}
            {view === "settings" && <Settings {...props} changed={changed} />}
            {view === "sdk" && <SDK />}
            {view === "sample-store" && <SampleStore key={connection?.access_token ?? "demo"} connection={connection} onChange={changed} />}
            {view === "projects" && <Projects connected={!!connection} />}
          </Suspense>}
      </div></main>
      <footer className="main-footer"><span>PathStory</span><span>{connection ? "Local analytics workspace" : "Fictional activity · computed in browser"}</span></footer>
    </div>
    {login && <SignIn close={() => setLogin(false)} />}
  </div>;
}

function Projects({ connected }: { connected: boolean }) {
  return <><Heading title="Projects" description="Open a journey workspace or try the developer integration." />
    <section className="project-grid">
      {[{ id: "demo-store", text: connected ? "Local retail event workspace" : "Seeded retail checkout journeys" },
        ...(connected ? [{ id: "independent-store", text: "Independent tenant workspace" }] : [])].map(({ id, text }) =>
        <Link key={id} className="surface project-tile" href={reportLink(id, "overview")}><span className="guidance-icon"><Database size={20} /></span>
          <h2>{projectName(id)}</h2><p>{text}</p><span className="text-link">Open project <ArrowRight size={16} /></span></Link>)}
      <Link className="surface project-tile" href="/sdk/"><span className="guidance-icon"><BookOpen size={20} /></span><h2>Developer quickstart</h2>
        <p>Run a sample storefront event through the SDK.</p><span className="text-link">Read the quickstart <ArrowRight size={16} /></span></Link>
    </section></>;
}

function SignIn({ close }: { close: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      changeConnection(await api<Connection>("/auth/token", undefined, { username: data.get("username"), password: data.get("password") }));
      close();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="login" ref={(node) => { if (node && !node.open) node.showModal(); }} onCancel={close} aria-labelledby="login-title">
    <form onSubmit={(event) => void submit(event)}><div className="plain-heading"><h2 id="login-title">Connect local collector</h2>
      <button type="button" className="icon-button" onClick={close} aria-label="Close sign-in"><X size={19} /></button></div>
      <label>Username<input name="username" required autoComplete="username" maxLength={64} /></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength={128} /></label>
      {error && <Notice type="error">{error}</Notice>}<button className="button primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  </dialog>;
}
