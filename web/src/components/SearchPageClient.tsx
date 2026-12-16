"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BookOpen, FileText, Loader2, Search, Sparkles } from "lucide-react";
import { clientSearch, type ClientSearchResult } from "@/lib/client-search";
import { CATEGORY_LABELS } from "@/lib/turkish";

export function SearchPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQ = (searchParams.get("q") || "").trim();
  const initialCat = (searchParams.get("category") || "ALL").toUpperCase();
  const initialRepealed = searchParams.get("repealed") === "1";

  const [inputQ, setInputQ] = useState(initialQ);
  const [category, setCategory] = useState(initialCat);
  const [includeRepealed, setIncludeRepealed] = useState(initialRepealed);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<ClientSearchResult | null>(null);

  useEffect(() => {
    setInputQ(initialQ);
    setCategory(initialCat);
    setIncludeRepealed(initialRepealed);
  }, [initialQ, initialCat, initialRepealed]);

  useEffect(() => {
    if (!initialQ) {
      setResults(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    clientSearch(initialQ, { category: initialCat, includeRepealed: initialRepealed, limit: 40 })
      .then((res) => {
        if (!cancelled) setResults(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialQ, initialCat, initialRepealed]);

  const updateUrl = (qVal: string, catVal: string, repVal: boolean) => {
    const params = new URLSearchParams();
    if (qVal.trim()) params.set("q", qVal.trim());
    if (catVal !== "ALL") params.set("category", catVal);
    if (repVal) params.set("repealed", "1");
    router.push(`/arama?${params.toString()}`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateUrl(inputQ, category, includeRepealed);
  };

  const categories = ["ALL", "ANAYASA", "YASA", "FASIL", "TUZUK"];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <h1 className="font-editorial text-3xl font-bold mb-5" style={{ color: "var(--ink-primary)" }}>
        Mevzuat Arama
      </h1>

      <form onSubmit={handleSubmit} className="space-y-3 mb-8">
        <div
          className="flex items-center gap-2 p-2 rounded-2xl border-2 shadow-xs"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--accent-navy)" }}
        >
          <Search className="w-5 h-5 ml-3 shrink-0" style={{ color: "var(--accent-navy)" }} />
          <input
            type="text"
            value={inputQ}
            onChange={(e) => setInputQ(e.target.value)}
            data-testid="search-page-input"
            placeholder='Örn: "25/1993 m.7", "Fasıl 100", "evlilikle vatandaşlık", "iyi hal indirimi"...'
            className="flex-1 bg-transparent py-2.5 px-1 text-base outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl font-semibold text-sm text-white cursor-pointer"
            style={{ backgroundColor: "var(--accent-navy)" }}
          >
            Ara
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => updateUrl(inputQ, cat, includeRepealed)}
                  className="px-3 py-1.5 rounded-lg border font-medium cursor-pointer"
                  style={{
                    backgroundColor: active ? "var(--accent-navy)" : "var(--bg-surface)",
                    borderColor: active ? "var(--accent-navy)" : "var(--border-subtle)",
                    color: active ? "#fff" : "var(--ink-secondary)",
                  }}
                >
                  {cat === "ALL" ? "Tümü" : CATEGORY_LABELS[cat] || cat}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => updateUrl(inputQ, category, !includeRepealed)}
            className="px-3 py-1.5 rounded-lg border font-medium cursor-pointer"
            style={{
              backgroundColor: includeRepealed ? "var(--accent-crimson-soft)" : "var(--bg-surface)",
              borderColor: includeRepealed ? "var(--accent-crimson)" : "var(--border-subtle)",
              color: includeRepealed ? "var(--accent-crimson)" : "var(--ink-secondary)",
            }}
          >
            Mülga Maddeler: {includeRepealed ? "Dahil" : "Hariç"}
          </button>
        </div>
      </form>

      {!initialQ && (
        <div
          className="rounded-2xl border p-8 text-center text-sm"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--ink-muted)" }}
        >
          Aramak istediğiniz yasa numarasını, Fasıl numarasını, madde numarasını veya günlük hukuki kavramı yazın.
        </div>
      )}

      {loading && (
        <div className="p-10 text-center text-sm flex items-center justify-center gap-2" style={{ color: "var(--ink-muted)" }}>
          <Loader2 className="w-4 h-4 animate-spin" /> 10.000+ KKTC maddesi taranıyor...
        </div>
      )}

      {!loading && results && (
        <div className="space-y-8">
          {results.directJump && (
            <Link
              href={`/mevzuat/${results.directJump.instrument.s}${
                results.directJump.articleAnchor ? `#${results.directJump.articleAnchor}` : ""
              }`}
              data-testid="search-direct-jump"
              className="block rounded-2xl border-2 p-5 transition-all hover:shadow-md"
              style={{
                backgroundColor: "var(--accent-navy-soft)",
                borderColor: "var(--accent-navy)",
              }}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-legal-mono text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-navy)" }}>
                    Doğrudan Mevzuat Atfı • {results.directJump.instrument.k}
                    {results.directJump.articleNumber ? ` • Madde ${results.directJump.articleNumber}` : ""}
                  </div>
                  <div className="font-editorial text-xl font-bold mt-1" style={{ color: "var(--ink-primary)" }}>
                    {results.directJump.instrument.t}
                  </div>
                  {results.directJump.articleTitle && (
                    <div className="text-sm font-semibold mt-1" style={{ color: "var(--accent-crimson)" }}>
                      Kenar Başlığı: {results.directJump.articleTitle}
                    </div>
                  )}
                  {results.directJump.articleSnippet && (
                    <p className="text-sm mt-2 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                      {results.directJump.articleSnippet}
                    </p>
                  )}
                </div>
                <ArrowRight className="w-6 h-6 shrink-0 mt-1" style={{ color: "var(--accent-navy)" }} />
              </div>
            </Link>
          )}

          {results.citizenHints.length > 0 && (
            <div
              className="px-4 py-3 rounded-xl border text-sm flex items-center gap-2.5"
              style={{
                backgroundColor: "var(--accent-sage-soft)",
                borderColor: "color-mix(in srgb, var(--accent-sage) 30%, transparent)",
                color: "var(--accent-sage)",
              }}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                <strong>Vatandaş Kavram Genişletmesi:</strong> {results.citizenHints.join(" • ")}
              </span>
            </div>
          )}

          {results.instruments.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: "var(--ink-muted)" }}>
                Eşleşen Mevzuat ({results.instruments.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {results.instruments.map((inst) => (
                  <Link
                    key={inst.k}
                    href={`/mevzuat/${inst.s}`}
                    className="rounded-xl border p-4 hover:shadow-xs transition-all flex items-start gap-3"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    <BookOpen className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--accent-navy)" }} />
                    <div className="min-w-0">
                      <div className="font-legal-mono text-[11px] font-bold" style={{ color: "var(--accent-navy)" }}>
                        {inst.k} • {inst.ac} madde
                      </div>
                      <div className="font-editorial font-semibold text-base leading-snug mt-0.5" style={{ color: "var(--ink-primary)" }}>
                        {inst.t}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: "var(--ink-muted)" }}>
              Eşleşen Maddeler ({results.articles.length})
            </h2>
            {results.articles.length === 0 ? (
              <div
                className="rounded-2xl border p-8 text-center text-sm"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--ink-muted)" }}
              >
                &ldquo;{initialQ}&rdquo; için eşleşen madde bulunamadı. Farklı bir anahtar kelime veya yasa numarası deneyin.
              </div>
            ) : (
              <div className="space-y-3">
                {results.articles.map((art) => (
                  <Link
                    key={art.article_id}
                    href={`/mevzuat/${art.instrument_slug}#${art.anchor_id}`}
                    data-testid="search-article-hit"
                    className="block rounded-2xl border p-5 hover:shadow-sm transition-all"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs mb-1.5">
                      <FileText className="w-3.5 h-3.5" style={{ color: "var(--accent-crimson)" }} />
                      <span className="font-semibold" style={{ color: "var(--accent-navy)" }}>
                        {art.instrument_title}
                      </span>
                      <span
                        className="font-legal-mono px-2 py-0.5 rounded font-semibold"
                        style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink-primary)" }}
                      >
                        Madde {art.number_raw}
                      </span>
                      <span className="font-legal-mono ml-auto text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        {art.instrument_key} • s.{art.source_page_start}
                      </span>
                    </div>
                    {art.marginal_title && (
                      <div className="font-editorial font-bold text-base mb-1" style={{ color: "var(--ink-primary)" }}>
                        {art.marginal_title}
                      </div>
                    )}
                    <p
                      className="text-sm leading-relaxed"
                      style={{ color: "var(--ink-secondary)" }}
                      dangerouslySetInnerHTML={{ __html: art.snippet }}
                    />
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
