export const reportViews = ["overview", "events", "funnels", "paths", "retention", "activation", "releases", "experiments", "people", "stories", "settings"] as const;
export type ReportView = typeof reportViews[number];
export type View = ReportView | "sdk" | "sample-store" | "projects";

export const titles: Record<View, string> = {
  overview: "Journey overview", events: "Event debugger", funnels: "Funnels", paths: "Journey paths",
  retention: "Retention", activation: "Activation timing", releases: "Release monitoring", experiments: "Experiment traffic", people: "People", stories: "Stories", settings: "Privacy & settings",
  sdk: "SDK quickstart", "sample-store": "Sample store", projects: "Projects",
};

export function reportLink(project: string, view: ReportView, params?: URLSearchParams) {
  const query = new URLSearchParams(params);
  if (!builtInProject(project)) query.set("project", project);
  return `/projects/${builtInProject(project) ? project : "workspace"}/${view}/${query.size ? `?${query}` : ""}`;
}

export type AnalyticsProject = { id: string; name: string; demo: boolean; allowed_origins: string[] };
export const demoProject: AnalyticsProject = { id: "demo-store", name: "PathStory demo", demo: true, allowed_origins: [] };

const builtInProject = (id: string) => id === "demo-store" || id === "independent-store";
export function sdkLink(project: string) {
  return project === "demo-store" ? "/sdk/" : `/sdk/?${new URLSearchParams({ project })}`;
}

export function subscribeToLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

export function collectorOrigin(input: string): string {
  const url = new URL(input);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use an HTTPS origin or an HTTP loopback origin without a path.");
  }
  return url.origin;
}

export function parseOrigins(input: string): string[] {
  const entries = input.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean);
  if (entries.length > 10) throw new Error("Enter at most ten origins.");
  try {
    return [...new Set(entries.map(collectorOrigin))];
  } catch {
    throw new Error("Enter complete HTTPS origins or HTTP loopback origins without paths.");
  }
}
