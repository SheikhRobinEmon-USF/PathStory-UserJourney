"use client";

import { Boxes, Database, FlaskConical, Plug, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, type Connection } from "./api";
import { createLocalProject } from "./demo";
import { parseOrigins, reportLink, sdkLink, type AnalyticsProject } from "./navigation";
import { Heading, Notice, Pending } from "./ui";
import { WorkspaceDialog } from "./workspace-dialog";

export function Projects({ report, connection, changed, connect }: {
  report: { data?: AnalyticsProject[]; loading: boolean; error?: string };
  connection: Connection | null;
  changed: () => void;
  connect: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  return <>
    <Heading title="Analytics projects" description="Create a project for an app or website to keep its events and reports together.">
      <div className="button-row">{!connection && <button type="button" className="button quiet" aria-haspopup="dialog" onClick={connect}><Plug size={16} /> Connect collector</button>}
      {(!connection || connection.role === "admin") && <button className="button primary" type="button" aria-haspopup="dialog" onClick={() => setCreating(true)}><Plus size={17} /> New project</button>}</div>
    </Heading>
    <section className="surface projects-surface">
      <div className="section-bar"><div><h2>Your workspace</h2><p>{connection ? "Projects in the connected tenant" : "Projects saved in this browser"}</p></div><Boxes size={20} className="muted" /></div>
      <Pending report={report} />
      {report.data && (report.data.length ? <ul className="project-list" aria-label="Projects">
        {report.data.map((project) => <li key={project.id}>
          <span className="guidance-icon">{project.demo ? <FlaskConical size={19} /> : <Database size={19} />}</span>
          <div><h3><Link href={reportLink(project.id, "overview")}>{project.demo ? "PathStory demo" : project.name}</Link></h3>
            <p>{project.demo ? "Fictional sample dataset" : project.allowed_origins.length ? `${project.allowed_origins.length} allowed ${project.allowed_origins.length === 1 ? "origin" : "origins"}` : "No collection origins configured"}</p></div>
          <Link className="button quiet" href={sdkLink(project.id)}>Tracking setup<span className="sr-only"> for {project.demo ? "PathStory demo" : project.name}</span></Link>
        </li>)}
      </ul> : <Notice>Create a project to get a project ID and set up event collection.</Notice>)}
    </section>
    {!connection && <p className="workspace-note">Browser projects use a local test collector. Connect a PathStory collector to create projects that accept events from your app.</p>}
    {creating && <NewProject connection={connection} close={() => setCreating(false)} created={(project) => {
      changed();
      setCreating(false);
      router.push(sdkLink(project.id));
    }} />}
  </>;
}

function NewProject({ connection, close, created }: { connection: Connection | null; close: () => void; created: (project: AnalyticsProject) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const fields = new FormData(event.currentTarget);
    try {
      const name = String(fields.get("name") ?? "").trim();
      if (!name) throw new Error("Enter a project name.");
      const origins = parseOrigins(String(fields.get("origins") ?? ""));
      const project = connection ? await api<AnalyticsProject>("/projects", connection, { name, allowed_origins: origins }) : await createLocalProject(name, origins);
      created(project);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <WorkspaceDialog title="Create an analytics project" close={close}>
    <form className="share-body" onSubmit={(event) => void submit(event)}>
      <label>Project name<input data-dialog-focus name="name" required maxLength={80} placeholder="Acme web app" /></label>
      <label>Allowed origins<textarea name="origins" maxLength={2048} placeholder="https://app.example.com" /></label>
      <p>{connection ? "Choose origins allowed by your collector deployment. You can also configure them after creating the project." : "Enter origins to plan your integration. This browser workspace only stores simulated events."}</p>
      {error && <Notice type="error">{error}</Notice>}
      <button className="button primary" type="submit" disabled={busy}>{busy ? "Creating…" : "Create project"}</button>
    </form>
  </WorkspaceDialog>;
}
