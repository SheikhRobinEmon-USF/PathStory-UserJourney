"use client";

import { Activity, Boxes, ChartNoAxesColumnIncreasing, ChevronDown, ChevronRight, CircleHelp, Code2, GitFork, LayoutGrid, ListChecks, LogIn, Menu, NotebookPen, Rocket, Search, Settings2, ShieldCheck, ShoppingBag, Timer, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { api, apiUrl, getConnection, setConnection, subscribeConnection, useReport, type Connection } from "./api";
import { demoEvents, useDemo } from "./demo";
import { collectorOrigin, demoProject, reportLink, sdkLink, subscribeToLocation, titles, type AnalyticsProject, type View } from "./navigation";
import { Events, People, SDK, Settings } from "./operations";
import { ActivationTiming } from "./activation-timing";
import { ExperimentTraffic } from "./experiment-traffic";
import { Projects } from "./projects";
import { ReleaseMonitoring } from "./release-monitoring";
import { Funnels, Overview, Paths, Retention, Stories } from "./reports";
import { SampleStore } from "./sample";
import { Heading, Notice } from "./ui";
import { WorkspaceSearch } from "./workspace-dialog";

const reports = [
  { key: "overview", label: "Overview", icon: LayoutGrid }, { key: "events", label: "Events", icon: Activity },
  { key: "funnels", label: "Funnels", icon: GitFork }, { key: "paths", label: "Paths", icon: GitFork, rotate: true },
  { key: "retention", label: "Retention", icon: ChartNoAxesColumnIncreasing },
  { key: "activation", label: "Activation timing", icon: Timer }, { key: "releases", label: "Release monitoring", icon: Rocket },
  { key: "people", label: "People", icon: UsersRound },
  { key: "stories", label: "Stories", icon: NotebookPen },
  { key: "experiments", label: "Experiment traffic", icon: ListChecks },
] as const;
const pageHints: Partial<Record<View, string>> = {
  overview: "Checkout conversion, activity and evidence",
  events: "Accepted events and receipt diagnostics",
  funnels: "Build an ordered conversion report",
  paths: "Trace transitions around a chosen event",
  retention: "How often visitors return",
  activation: "Activation rate and time to activate",
  releases: "Activation before and after a deployment",
  people: "Consented fictional timelines",
  experiments: "Check A/B assignment and exposure",
  stories: "Pinned analysis and fact exports",
  sdk: "Instrument a first-party web application",
  "sample-store": "Try consent and event collection",
  settings: "Delete data or reset the demo",
};

const developer = [
  { key: "sdk", label: "SDK quickstart", icon: Code2 }, { key: "sample-store", label: "Sample store", icon: ShoppingBag },
  { key: "settings", label: "Privacy & settings", icon: Settings2 },
] as const;
export function Workspace({ view, projectId }: { view: View; projectId: string }) {
  const search = useSyncExternalStore(subscribeToLocation, () => window.location.search, () => "");
  const requestedProject = new URLSearchParams(search).get("project");
  const selected = projectId === "workspace" || view === "sdk" ? requestedProject || projectId : projectId;
  const validProject = /^[a-z0-9][a-z0-9-]{1,47}$/.test(selected) ? selected : "workspace";
  return <WorkspaceContent key={`${view}:${validProject}`} view={view} projectId={validProject} />;
}

function WorkspaceContent({ view, projectId }: { view: View; projectId: string }) {
  const demo = useDemo();
  const connection = useSyncExternalStore(subscribeConnection, getConnection, () => null);
  const [refresh, setRefresh] = useState(0);
  const [projectRefresh, setProjectRefresh] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [login, setLogin] = useState(false);
  const [search, setSearch] = useState(false);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k" && !login) {
        event.preventDefault();
        setSearch(true);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [login]);
  const changed = useCallback(() => setRefresh((count) => count + 1), []);
  const changedProjects = () => setProjectRefresh((count) => count + 1);
  const events = useMemo(() => demoEvents(demo, projectId), [demo, projectId]);
  const projects = useReport<AnalyticsProject[]>(connection, "/projects", [demoProject, ...demo.projects], undefined, projectRefresh);
  const active = projects.data?.find((project) => project.id === projectId);
  const projectName = active?.demo ? demoProject.name : active?.name ?? "Analytics workspace";
  const collectorLabel = connection?.endpoint.startsWith("http:") ? "Local collector" : "Connected collector";
  const props = { project: projectId, events, connection, refresh };
  const href = (key: typeof reports[number]["key"] | typeof developer[number]["key"]) =>
    key === "sdk" ? sdkLink(projectId) : key === "sample-store" ? "/sample-store/" : reportLink(projectId, key);
  const pages = [...reports, ...developer].map(({ key, label }) => ({
    title: label, href: href(key), hint: pageHints[key] ?? "",
  }));

  return <div className="workspace">
    <a href="#main" className="skip-link">Skip to content</a>
    {mobile && <button type="button" className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? "open" : ""}`}>
      <Link href="/" className="brand" aria-label="PathStory home"><span className="brand-mark"><GitFork size={22} strokeWidth={2.3} /></span><span>PathStory</span></Link>
      <Link className="project-card" href="/projects/" aria-label="Manage analytics projects"><span className="project-icon"><Boxes size={17} /></span><span><strong>{projectName}</strong><small>Manage projects</small></span><ChevronDown size={15} className="project-chevron" /></Link>
      <nav aria-label="Workspace navigation">
        <div className="nav-group"><h2>Analyze</h2>{reports.map(({ key, label, icon: Icon, ...style }) => <Link key={key} href={href(key)}
          aria-current={view === key ? "page" : undefined} onClick={() => setMobile(false)}><Icon size={17} strokeWidth={1.8} className={"rotate" in style ? "rotate-icon" : undefined} /> {label}</Link>)}</div>
        <div className="nav-group"><h2>Developer</h2>{developer.map(({ key, label, icon: Icon }) => <Link key={key} href={href(key)}
          aria-current={view === key ? "page" : undefined} onClick={() => setMobile(false)}><Icon size={17} strokeWidth={1.8} /> {label}</Link>)}</div>
      </nav>
      <div className="sidebar-footer"><span className="footer-icon"><ShieldCheck size={17} /></span><div><strong>{connection ? "Connected collector" : "Demo data"}</strong><small>{connection ? "Events require visitor consent" : "Fictional store, kept in this browser"}</small></div></div>
    </aside>
    <div className="workspace-body">
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu" aria-label="Open navigation" aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Menu size={21} /></button>
        <div className="breadcrumb"><Link href="/projects/">{projectName}</Link><ChevronRight size={13} /><span>{titles[view]}</span></div>
        <div className="top-actions">
          <button type="button" className="workspace-search" aria-label="Search workspace" aria-keyshortcuts="Control+K Meta+K"
            onClick={() => setSearch(true)}><Search size={16} /><span>Find a page</span><kbd>⌘ K</kbd></button>
          <span className="mode"><i />{connection ? collectorLabel : active?.demo ? "Seeded demo" : "Browser workspace"}</span>
          <button className="icon-button" type="button" aria-label={connection ? "Disconnect collector" : apiUrl ? "Connect local collector" : "Connect collector"}
            title={connection ? "Disconnect collector" : "Connect collector"}
            onClick={() => connection ? setConnection(null) : setLogin(true)}><LogIn size={18} /></button>
          <Link href={sdkLink(projectId)} className="icon-button help-link" aria-label="SDK help"><CircleHelp size={19} /></Link>
        </div>
      </header>
      <main id="main" tabIndex={-1}><div className="content">
        {view !== "projects" && !active ? projects.loading ? <Notice>Loading analytics workspace…</Notice> :
          <><Heading title="Project unavailable" description="Open a project from your current workspace."><Link href="/projects/" className="button primary">Manage projects</Link></Heading>
          {projects.error && <Notice type="error">{projects.error}</Notice>}</> :
          <Suspense fallback={<Notice>Loading workspace…</Notice>}>
            {view === "overview" && <Overview {...props} />}
            {view === "funnels" && <Funnels {...props} />}
            {view === "paths" && <Paths {...props} />}
            {view === "retention" && <Retention {...props} />}
            {view === "activation" && <ActivationTiming {...props} />}
            {view === "releases" && <ReleaseMonitoring {...props} />}
            {view === "stories" && <Stories {...props} stories={demo.stories.filter((story) => story.fact.project_id === projectId)} changed={changed} />}
            {view === "events" && <Events {...props} refreshStream={changed} />}
            {view === "experiments" && <ExperimentTraffic />}
            {view === "people" && <People {...props} />}
            {view === "settings" && <Settings {...props} changed={changed} />}
            {view === "sdk" && active && <SDK key={connection ? connection.endpoint : "browser"} project={active} connection={connection} onChange={changedProjects} />}
            {view === "sample-store" && <SampleStore key={connection?.access_token ?? "demo"} connection={connection} onChange={changed} />}
            {view === "projects" && <Projects report={projects} connection={connection} changed={changedProjects} connect={() => setLogin(true)} />}
          </Suspense>}
      </div></main>
      <footer className="main-footer"><span>PathStory</span><span>{connection ? "Connected analytics workspace" : "Browser workspace · simulated events"}</span></footer>
    </div>
    {login && <SignIn close={() => setLogin(false)} />}
    {search && <WorkspaceSearch pages={pages} close={() => setSearch(false)} />}
  </div>;
}

function SignIn({ close }: { close: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      const endpoint = collectorOrigin(String(data.get("endpoint") ?? "").trim());
      const session = await api<Omit<Connection, "endpoint">>("/auth/token", undefined,
        { username: data.get("username"), password: data.get("password") }, undefined, endpoint);
      setConnection({ ...session, endpoint });
      close();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="login" ref={(node) => { if (node && !node.open) node.showModal(); }} onCancel={close} aria-labelledby="login-title">
    <form onSubmit={(event) => void submit(event)}><div className="plain-heading"><h2 id="login-title">Connect a PathStory collector</h2>
      <button type="button" className="icon-button" onClick={close} aria-label="Close sign-in"><X size={19} /></button></div>
      <label>Collector origin<input name="endpoint" type="url" required defaultValue={apiUrl} placeholder="https://analytics.example.com" /></label>
      <label>Username<input name="username" required autoComplete="username" maxLength={64} /></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength={128} /></label>
      {error && <Notice type="error">{error}</Notice>}<button className="button primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  </dialog>;
}
