import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  GitBranch,
  History,
  Landmark,
  Network,
  Scale,
  ScrollText,
} from "lucide-react";
import { getCorpusStats } from "@/lib/db";
import { CATEGORY_LABELS } from "@/lib/turkish";
import { HeroSearchBox } from "@/components/HeroSearchBox";

export const dynamic = "force-static";

export default function HomePage() {
  const stats = getCorpusStats();

  const catIcons: Record<string, typeof Scale> = {
    ANAYASA: Landmark,
    YASA: Scale,
    FASIL: ScrollText,
    TUZUK: BookOpen,
  };

  return (
    <div className="pb-12">
      {/* Editorial Hero Section */}
      <section
        className="border-b relative overflow-hidden"
        style={{
          borderColor: "var(--border-subtle)",
          background:
            "radial-gradient(circle at 18% 12%, rgba(18, 53, 91, 0.08), transparent 45%), radial-gradient(circle at 86% 24%, rgba(155, 44, 44, 0.07), transparent 40%), var(--bg-canvas)",
        }}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-14 pb-16 text-center">
          <div
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold mb-6 border"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--accent-crimson)",
            }}
          >
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--accent-crimson)" }} />
            KKTC Merkezi Mevzuat Dairesi — Yapısal HTML & Atıf Veritabanı
          </div>

          <h1
            className="font-editorial text-4xl sm:text-5xl lg:text-[3.35rem] font-bold tracking-tight leading-[1.12] max-w-4xl mx-auto"
            style={{ color: "var(--ink-primary)" }}
          >
            KKTC Mevzuatını{" "}
            <span style={{ color: "var(--accent-navy)" }}>Kenar Maddeleri</span> ve{" "}
            <span style={{ color: "var(--accent-crimson)" }}>Atıf Ağıyla</span> Keşfedin
          </h1>

          <p
            className="mt-5 text-base sm:text-lg max-w-2xl mx-auto leading-relaxed"
            style={{ color: "var(--ink-secondary)" }}
          >
            Word ve PDF arşivlerindeki tüm Anayasa, Yasa, Fasıl ve Tüzükler; kenar başlıkları, fıkra hizalı
            değişiklik notları, Tefsir sözlüğü ve tıklanabilir yasa atıflarıyla hem hukukçular hem vatandaşlar için
            anında aranabilir tek bir platformda.
          </p>

          <div className="mt-9">
            <HeroSearchBox />
          </div>

          {/* Live Corpus Metrics Strip */}
          <div className="mt-12 grid grid-cols-2 sm:grid-cols-5 gap-3 max-w-4xl mx-auto">
            {[
              { label: "Mevzuat Metni", value: stats.totals.instruments?.toLocaleString("tr-TR") || "0" },
              { label: "Ayrıştırılan Madde", value: stats.totals.articles?.toLocaleString("tr-TR") || "0" },
              { label: "Kenar Değişiklik / Atıf", value: stats.totals.marginal_annotations?.toLocaleString("tr-TR") || "0" },
              { label: "Çözümlenen Atıf Bağı", value: stats.totals.linked_citations?.toLocaleString("tr-TR") || "0" },
              { label: "Tefsir Tanımı", value: stats.totals.defined_terms?.toLocaleString("tr-TR") || "0" },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border px-3 py-3.5 text-center"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="font-legal-mono text-xl sm:text-2xl font-bold" style={{ color: "var(--accent-navy)" }}>
                  {m.value}
                </div>
                <div className="text-[11px] mt-0.5 font-medium" style={{ color: "var(--ink-muted)" }}>
                  {m.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-12 space-y-14">
        {/* Categories Grid */}
        <section>
          <div className="flex items-end justify-between mb-5">
            <div>
              <h2 className="font-editorial text-2xl font-bold" style={{ color: "var(--ink-primary)" }}>
                Mevzuat Kategorileri
              </h2>
              <p className="text-sm mt-1" style={{ color: "var(--ink-secondary)" }}>
                Alfabetik fihrist, Fasıl numarası veya yasa sayısına göre göz atın
              </p>
            </div>
            <Link
              href="/kategoriler/ALL"
              className="text-sm font-semibold flex items-center gap-1 hover:underline"
              style={{ color: "var(--accent-navy)" }}
            >
              Tüm Külliyat <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.byCategory.map((cat) => {
              const Icon = catIcons[cat.category] || BookOpen;
              return (
                <Link
                  key={cat.category}
                  href={`/kategoriler/${cat.category}`}
                  className="group rounded-2xl border p-5 transition-all hover:shadow-md flex flex-col justify-between"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: "var(--accent-navy-soft)", color: "var(--accent-navy)" }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span
                      className="font-legal-mono text-lg font-bold"
                      style={{ color: "var(--accent-crimson)" }}
                    >
                      {cat.count}
                    </span>
                  </div>
                  <div className="mt-4">
                    <div className="font-editorial font-bold text-lg group-hover:underline" style={{ color: "var(--ink-primary)" }}>
                      {CATEGORY_LABELS[cat.category] || cat.category}
                    </div>
                    <div className="text-xs mt-1 flex items-center gap-1" style={{ color: "var(--ink-muted)" }}>
                      Fihristi incele <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Featured & Recently Amended Two-Column Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Core Featured Laws */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <FileCheck2 className="w-5 h-5" style={{ color: "var(--accent-navy)" }} />
              <h2 className="font-editorial text-2xl font-bold" style={{ color: "var(--ink-primary)" }}>
                Temel Başvuru Mevzuatı
              </h2>
            </div>
            <div className="space-y-3">
              {stats.featured.map((inst) => (
                <Link
                  key={inst.id}
                  href={`/mevzuat/${inst.slug}`}
                  className="block rounded-2xl border p-4 transition-all hover:shadow-sm"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span
                      className="font-legal-mono font-bold px-2 py-0.5 rounded"
                      style={{ backgroundColor: "var(--accent-navy-soft)", color: "var(--accent-navy)" }}
                    >
                      {inst.instrument_key}
                    </span>
                    <span className="font-legal-mono" style={{ color: "var(--ink-muted)" }}>
                      {inst.article_count} madde
                    </span>
                  </div>
                  <div className="font-editorial font-semibold text-base leading-snug" style={{ color: "var(--ink-primary)" }}>
                    {inst.title}
                  </div>
                  {inst.last_amended_date && (
                    <div className="text-xs mt-1.5" style={{ color: "var(--accent-amber)" }}>
                      Son birleştirilmiş değişiklik: {inst.last_amended_date}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </div>

          {/* Recently Updated */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <History className="w-5 h-5" style={{ color: "var(--accent-crimson)" }} />
              <h2 className="font-editorial text-2xl font-bold" style={{ color: "var(--ink-primary)" }}>
                Son Değiştirilen &amp; Birleştirilen Mevzuat
              </h2>
            </div>
            <div className="space-y-3">
              {stats.recent.map((inst) => (
                <Link
                  key={inst.id}
                  href={`/mevzuat/${inst.slug}`}
                  className="block rounded-2xl border p-4 transition-all hover:shadow-sm"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span
                      className="font-legal-mono font-semibold px-2 py-0.5 rounded"
                      style={{ backgroundColor: "var(--accent-amber-soft)", color: "var(--accent-amber)" }}
                    >
                      {inst.last_amended_date}
                    </span>
                    <span className="font-legal-mono" style={{ color: "var(--ink-muted)" }}>
                      {inst.instrument_key}
                    </span>
                  </div>
                  <div className="font-editorial font-semibold text-base leading-snug" style={{ color: "var(--ink-primary)" }}>
                    {inst.title}
                  </div>
                  <div className="text-xs mt-1" style={{ color: "var(--ink-muted)" }}>
                    {inst.amendment_history.length > 0
                      ? `${inst.amendment_history.length} değişiklik kaydı işlenmiş`
                      : `${inst.article_count} madde`}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Platform Capabilities Strip */}
        <section
          className="rounded-2xl border p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--accent-amber-soft)", color: "var(--accent-amber)" }}>
              <ScrollText className="w-5 h-5" />
            </div>
            <h3 className="font-editorial font-bold text-lg">Kenar Sütunu Sadakati</h3>
            <p className="text-sm leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
              Sol kenardaki madde başlıkları, <code className="font-legal-mono text-xs">3(2).42/2026</code> ve{" "}
              <code className="font-legal-mono text-xs">A.E.93/2017</code> değişiklik notları ile{" "}
              <code className="font-legal-mono text-xs">Fasıl 274</code> atıfları metne karışmadan ayrı sütunda sunulur.
            </p>
          </div>
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--accent-sage-soft)", color: "var(--accent-sage)" }}>
              <GitBranch className="w-5 h-5" />
            </div>
            <h3 className="font-editorial font-bold text-lg">Çift Yönlü Atıf &amp; Dayanak Ağı</h3>
            <p className="text-sm leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
              Bir yasanın hangi yasalara atıf yaptığını, hangi tüzüklerin bu yasa altında çıkarıldığını ve hangi
              mevzuatın bu yasaya atıf yaptığını tek bakışta görün.
            </p>
          </div>
          <div className="space-y-2">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--accent-navy-soft)", color: "var(--accent-navy)" }}>
              <Network className="w-5 h-5" />
            </div>
            <h3 className="font-editorial font-bold text-lg">Word &amp; PDF Canlı Dönüştürücü</h3>
            <p className="text-sm leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
              Yeni yayımlanan Resmi Gazete PDF veya Meclis Word (`.docx`/`.doc`) dosyalarını{" "}
              <Link href="/yonetim" className="underline font-medium" style={{ color: "var(--accent-navy)" }}>
                Belge Yükle
              </Link>{" "}
              ekranından anında semantik HTML&apos;e dönüştürüp arşive ekleyin.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
