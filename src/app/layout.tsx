import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/context";
import { Locale } from "@/lib/i18n/types";
import { PwaRegistrar } from "@/components/pwa/PwaRegistrar";

const inter = Inter({ subsets: ["latin", "cyrillic"] });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0f141e" },
    { media: "(prefers-color-scheme: light)", color: "#2563eb" },
  ],
};

export const metadata: Metadata = {
  title: "STsup — Швидкий трекер завдань | Task Tracker",
  description: "Легкий, швидкий self-hosted трекер завдань у стилі Linear для команд | Lightweight self-hosted agile task tracker & Service Desk",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "STsup",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = cookies();
  const initialTheme = cookieStore.get("stsup_theme")?.value || "default";
  const initialLang = (cookieStore.get("stsup_lang")?.value as Locale) || "uk";
  const isLight = initialTheme.startsWith("light-");

  return (
    <html lang={initialLang} className={isLight ? "light" : "dark"} data-bg={initialTheme}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var saved = localStorage.getItem('stsup_theme');
                if (saved) {
                  document.documentElement.setAttribute('data-bg', saved);
                  if (saved.indexOf('light-') === 0) {
                    document.documentElement.classList.remove('dark');
                    document.documentElement.classList.add('light');
                  } else {
                    document.documentElement.classList.remove('light');
                    document.documentElement.classList.add('dark');
                  }
                }
                var savedLang = localStorage.getItem('stsup_lang');
                if (savedLang) {
                  document.documentElement.setAttribute('lang', savedLang);
                }
              } catch(e) {}
            `,
          }}
        />
      </head>
      <body className={`${inter.className} min-h-screen bg-background text-foreground`}>
        <I18nProvider initialLocale={initialLang}>
          {children}
          <PwaRegistrar />
        </I18nProvider>
      </body>
    </html>
  );
}
