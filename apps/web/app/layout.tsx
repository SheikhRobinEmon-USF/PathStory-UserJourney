import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "PathStory",
  description: "Consent-based product analytics: funnels, paths, retention and activation timing for your own sites.",
  icons: { icon: `${process.env.PATHSTORY_BASE_PATH ?? ""}/pathstory.svg` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className={`${GeistSans.variable} ${GeistMono.variable}`}>{children}</body></html>;
}
