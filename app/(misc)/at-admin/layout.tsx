import type { Metadata } from "next";

/** Makes /at-admin, and only it, an installable app with its own name and icon. */
export const metadata: Metadata = {
  title: { absolute: "Autotherm Admin" },
  description: null,
  robots: { index: false, follow: false },
  alternates: null,
  manifest: "/at-admin-app/manifest.webmanifest",
  icons: {
    icon: "/at-admin-app/icon-192.png",
    apple: "/at-admin-app/apple-touch-icon.png",
  },
  appleWebApp: { capable: true, title: "AT Admin", statusBarStyle: "black" },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
