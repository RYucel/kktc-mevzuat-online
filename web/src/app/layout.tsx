import type { Metadata } from "next";
import { JetBrains_Mono, Newsreader, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";

const newsreader = Newsreader({
  subsets: ["latin", "latin-ext"],
  variable: "--font-serif",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "latin-ext"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "KKTC Mevzuat Online | Semantik Hukuk Veritabanı ve Atıf Ağı",
  description:
    "Kuzey Kıbrıs Türk Cumhuriyeti Anayasası, Yasalar, Fasıllar ve Tüzükler — kenar başlıkları, değişiklik notları, Tefsir sözlüğü ve etkileşimli yasa atıf ağıyla aranabilir HTML mevzuat platformu.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="tr"
      className={`${newsreader.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <footer
          className="no-print border-t py-8 mt-16 text-xs"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-subtle)",
            color: "var(--ink-muted)",
          }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <p className="font-semibold" style={{ color: "var(--ink-secondary)" }}>
                KKTC Mevzuat Online — Semantik Mevzuat ve Atıf Veritabanı
              </p>
              <p className="mt-1">
                Resmi kaynak:{" "}
                <a
                  href="https://mevzuat.gov.ct.tr"
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:opacity-80"
                >
                  KKTC Başbakanlık Merkezi Mevzuat Dairesi (mevzuat.gov.ct.tr)
                </a>
                . Hukuki uyuşmazlıklarda her maddede sunulan &ldquo;Orijinal PDF&rdquo; ve Resmi Gazete metni esastır.
              </p>
            </div>
            <div className="font-legal-mono text-[11px] opacity-80">
              Ctrl+K ile anında maddeye atla
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
