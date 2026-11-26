export const reportViews = ["overview", "events", "funnels", "paths", "retention", "people", "stories", "settings"] as const;
export type ReportView = typeof reportViews[number];
export type View = ReportView | "sdk" | "sample-store" | "projects";

export const titles: Record<View, string> = {
  overview: "Journey overview", events: "Event debugger", funnels: "Funnels", paths: "Journey paths",
  retention: "Retention", people: "People", stories: "Evidence stories", settings: "Privacy & settings",
  sdk: "SDK quickstart", "sample-store": "Sample store", projects: "Projects",
};

export function reportLink(project: string, view: ReportView, params?: URLSearchParams) {
  return `/projects/${project}/${view}/${params?.size ? `?${params}` : ""}`;
}
