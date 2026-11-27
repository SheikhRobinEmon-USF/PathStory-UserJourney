import { notFound } from "next/navigation";
import { reportViews, type ReportView } from "../../../../src/navigation";
import { Workspace } from "../../../../src/workspace";

export function generateStaticParams() {
  return ["demo-store", "independent-store", "workspace"].flatMap((id) => reportViews.map((view) => ({ id, view })));
}

export default async function Report({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  if (!["demo-store", "independent-store", "workspace"].includes(id) || !reportViews.includes(view as ReportView)) notFound();
  return <Workspace view={view as ReportView} projectId={id} />;
}
