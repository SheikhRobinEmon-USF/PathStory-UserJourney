"use client";

import { ArrowUpRight, Check, Copy, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function WorkspaceDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>("[data-dialog-focus]")?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return <dialog ref={dialog} className="workspace-dialog" aria-labelledby={titleId} onCancel={(event) => {
    event.preventDefault();
    close();
  }}>
    <header className="dialog-heading">
      <h2 id={titleId}>{title}</h2>
      <button className="icon-button" type="button" aria-label="Close dialog" onClick={close}><X size={19} /></button>
    </header>
    {children}
  </dialog>;
}

export type SearchPage = { title: string; href: string; hint: string };

export function WorkspaceSearch({ pages, close }: { pages: SearchPage[]; close: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = pages.filter((page) => terms.every((term) => `${page.title} ${page.hint}`.toLowerCase().includes(term)));
  const firstResult = useRef<HTMLAnchorElement>(null);

  return <WorkspaceDialog title="Find a workspace page" close={close}>
    <form className="search-field" onSubmit={(event) => {
      event.preventDefault();
      if (!results.length) return;
      router.push(results[0].href);
      close();
    }}>
      <Search size={19} aria-hidden="true" />
      <input data-dialog-focus aria-label="Search pages" type="search" placeholder="Search reports, settings, or SDK…" value={query}
        onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || !firstResult.current) return;
          event.preventDefault();
          firstResult.current.focus();
        }} />
    </form>
    {results.length ? <ul className="search-results" aria-label="Matching pages">
      {results.map((page, index) => <li key={page.href}>
        <Link href={page.href} ref={index === 0 ? firstResult : undefined} onClick={close}>
          <span><strong>{page.title}</strong><small>{page.hint}</small></span><ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      </li>)}
    </ul> : <p className="search-empty" role="status">No pages match your search.</p>}
  </WorkspaceDialog>;
}

export function ShareReport({ close, url, accessNote }: { close: () => void; url: string; accessNote?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "select">("idle");
  const field = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus("select");
    }
  }
  return <WorkspaceDialog title="Share this report" close={close}>
    <div className="share-body">
      <p>This link reopens the same report dates, selected funnel step, and comparison setting.</p>
      {accessNote && <p>{accessNote}</p>}
      <label>Report link<input ref={field} data-dialog-focus readOnly value={url} onFocus={(event) => event.currentTarget.select()} /></label>
      <div className="share-actions">
        <button className="button primary" type="button" onClick={() => void copy()}>
          {status === "copied" ? <Check size={16} /> : <Copy size={16} />} {status === "copied" ? "Copied" : "Copy link"}
        </button>
        <span role="status">{status === "copied" ? "Report link copied." : status === "select" ? "The link is selected for copying." : ""}</span>
      </div>
    </div>
  </WorkspaceDialog>;
}
