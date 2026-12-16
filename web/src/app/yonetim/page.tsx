import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, Cloud, ExternalLink, Github, RefreshCw } from "lucide-react";
import { getCorpusStats } from "@/lib/db";

export const dynamic = "force-static";

interface SyncStatusJson {
  synced_at_utc: string;
  source_portal: string;
  low_confidence_count: number;
  low_confidence_items: Array<{
    instrument_key: string;
    slug: string;
    title: string;
    category: string;
    article_count: number;
    parse_confidence: number;
  }>;
}

function readSyncStatus(): SyncStatusJson | null {
  try {
    const p = path.join(process.cwd(), "public", "data", "sync-status.json");
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf-8")) as SyncStatusJson;
  } catch {
    return null;
  }
}

export default function AutomationStatusPage() {
  const stats = getCorpusStats();
  const status = readSyncStatus();
  const repoUrl = "https://github.com/RYucel/kktc-mevzuat-online";

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <div className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: "var(--accent-crimson)" }}>
          Otomatik Senkronizasyon &amp; Kalite Denetimi
        </div>
        <h1 className="font-editorial text-3xl font-bold" style={{ color: "var(--ink-primary)" }}>
          Mevzuat Otomasyon Merkezi
        </h1>
        <p className="text-sm mt-2 leading-relaxed max-w-3xl" style={{ color: "var(--ink-secondary)" }}>
          Bu platform <strong>GitHub Actions</strong> üzerinden her gün saat <strong>09:00 (KKTC)</strong>&apos;da{" "}
          <code>mevzuat.gov.ct.tr</code> portalını otomatik tarar; yeni veya değiştirilmiş Yasa, Fasıl ve Tüzükleri
          ayrıştırıp atıf grafiğini günceller ve statik siteyi yeniden yayınlar.
        </p>
      </div>

      {/* Live Sync Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border p-5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--accent-sage)" }}>
            <CheckCircle2 className="w-4 h-4" /> Son Başarılı Senkronizasyon
          </div>
          <div className="font-legal-mono text-lg font-bold mt-2" style={{ color: "var(--ink-primary)" }}>
            {status?.synced_at_utc ? status.synced_at_utc.replace("T", " ").replace("Z", " UTC") : "Hazır"}
          </div>
          <div className="text-xs mt-1" style={{ color: "var(--ink-muted)" }}>
            Kaynak: mevzuat.gov.ct.tr
          </div>
        </div>

        <div className="rounded-2xl border p-5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--accent-navy)" }}>
            <Clock className="w-4 h-4" /> Otomatik Tarama Takvimi
          </div>
          <div className="font-legal-mono text-lg font-bold mt-2" style={{ color: "var(--ink-primary)" }}>
            Her Gün 06:00 UTC
          </div>
          <div className="text-xs mt-1" style={{ color: "var(--ink-muted)" }}>
            GitHub Actions Cron + Google Apps Script
          </div>
        </div>

        <div className="rounded-2xl border p-5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--accent-amber)" }}>
            <RefreshCw className="w-4 h-4" /> İndekslenen Külliyat
          </div>
          <div className="font-legal-mono text-lg font-bold mt-2" style={{ color: "var(--ink-primary)" }}>
            {stats.totals.instruments} Mevzuat / {stats.totals.articles?.toLocaleString("tr-TR")} Madde
          </div>
          <div className="text-xs mt-1" style={{ color: "var(--ink-muted)" }}>
            {stats.totals.linked_citations?.toLocaleString("tr-TR")} bağlı atıf • {stats.totals.defined_terms} Tefsir
          </div>
        </div>
      </div>

      {/* Deployment & Automation Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-2xl border p-6 space-y-3" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2 font-editorial font-bold text-lg">
            <Github className="w-5 h-5" style={{ color: "var(--accent-navy)" }} />
            GitHub Actions &amp; GitHub Pages
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
            <code>.github/workflows/sync-and-deploy.yml</code> iş akışı her gün otomatik çalışır. İsterseniz aşağıdaki
            bağlantıdan &ldquo;Run workflow&rdquo; düğmesiyle anında yeni tarama başlatabilirsiniz.
          </p>
          <a
            href={`${repoUrl}/actions/workflows/sync-and-deploy.yml`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white"
            style={{ backgroundColor: "var(--accent-navy)" }}
          >
            GitHub Actions ile Şimdi Tara <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="rounded-2xl border p-6 space-y-3" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2 font-editorial font-bold text-lg">
            <Cloud className="w-5 h-5" style={{ color: "var(--accent-amber)" }} />
            Cloudflare Pages &amp; Google Apps Script
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
            Repo Secrets bölümüne <code>CLOUDFLARE_API_TOKEN</code> ve <code>CLOUDFLARE_ACCOUNT_ID</code> eklendiğinde
            aynı iş akışı Cloudflare Pages&apos;e de otomatik yayın yapar. Ayrıca depodaki{" "}
            <code>scripts/google-apps-script-trigger.gs</code> betiği ile yeni yasa çıkınca e-posta bildirimi + anlık
            tetikleme kurabilirsiniz.
          </p>
          <a
            href={`${repoUrl}/blob/main/scripts/google-apps-script-trigger.gs`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border"
            style={{ borderColor: "var(--border-strong)", color: "var(--ink-primary)" }}
          >
            Google Apps Script Dosyasını Gör <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* QA Review Table for Low-Confidence / Scanned Documents */}
      {status && status.low_confidence_items.length > 0 && (
        <section className="rounded-2xl border overflow-hidden" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}>
            <AlertTriangle className="w-4 h-4" style={{ color: "var(--accent-amber)" }} />
            <h2 className="font-editorial font-bold text-base">
              İnceleme Önerilen Belgeler (Yapısal Güven &lt; %85 — {status.low_confidence_count} belge)
            </h2>
          </div>
          <div className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            {status.low_confidence_items.map((item) => (
              <Link
                key={item.slug}
                href={`/mevzuat/${item.slug}`}
                className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-black/[0.02] text-sm"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate" style={{ color: "var(--ink-primary)" }}>
                    {item.title}
                  </div>
                  <div className="font-legal-mono text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    {item.instrument_key} • {item.article_count} madde
                  </div>
                </div>
                <span
                  className="font-legal-mono text-xs font-bold px-2.5 py-1 rounded-md shrink-0"
                  style={{ backgroundColor: "var(--accent-amber-soft)", color: "var(--accent-amber)" }}
                >
                  %{Math.round(item.parse_confidence * 100)}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
