import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fog Mode — Calm connections",
  description: "Plan Indian Railways multi-leg journeys with fog-aware connection monitoring.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="min-h-full w-full overflow-x-hidden antialiased">
      <body className="flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden">{children}</body>
    </html>
  );
}
