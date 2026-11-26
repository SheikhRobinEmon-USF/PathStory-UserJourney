import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "PathStory · Journey Analytics",
  description: "Trace consented events through product journeys and evidence-backed reports.",
  icons: { icon: `${process.env.PATHSTORY_BASE_PATH ?? ""}/pathstory.svg` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
