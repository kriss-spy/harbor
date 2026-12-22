import { PwaRegistration } from "@/components/PwaRegistration";
import type { Metadata } from "next";
import { themeInitScript } from "@/lib/theme";
import "./globals.css";
import "./atlas.css";
import "./studio.css";

// A production worker can control this origin when switching to next dev.
// Run in the initial HTML. A stale chunk can prevent React from mounting.
const developmentRecovery = `
(async () => {
  const workers = navigator.serviceWorker;
  const url = location.origin + "/sw.js";
  if (workers?.controller?.scriptURL !== url) return;
  const registration = await workers.getRegistration("/");
  if (registration?.active?.scriptURL !== url) return;
  if (!(await caches.keys()).some(key => key.startsWith("harbor-shell-"))) return;
  if (await registration.unregister()) location.reload();
})().catch(() => {});
`;

const initScript =
  process.env.NODE_ENV === "development"
    ? themeInitScript + developmentRecovery
    : themeInitScript;

export const metadata: Metadata = {
  title: "Harbor · Your project portfolio",
  icons: { icon: "/icon.svg" },
  description:
    "A home for your software projects and the context needed to resume them.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initScript }} />
      </head>
      <body>
        <PwaRegistration />
        {children}
      </body>
    </html>
  );
}
