"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  BookMarked,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  GitBranch,
  History,
  Info,
  Link2,
  Moon,
  Printer,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type {
  ArchivedVersion,
  ArticleRow,
  CitationLinkRow,
  DefinedTermRow,
  DivisionRow,
  InstrumentSummary,
} from "@/lib/db";
import { CATEGORY_LABELS } from "@/lib/turkish";
import { clientArticlePreview } from "@/lib/client-search";

// Citation links stored by the pipeline are root-relative ("/mevzuat/<slug>").
// On GitHub Pages the site lives under a sub-path, so prefix them at render time.
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const withBasePath = (html: string) =>
  BASE_PATH ? html.replace(/href="\/mevzuat\//g, `href="${BASE_PATH}/mevzuat/`) : html;

interface LegislationReaderProps {
  instrument: InstrumentSummary;
  divisions: DivisionRow[];
  articles: ArticleRow[];
  definedTerms: DefinedTermRow[];
  outgoingCitations: CitationLinkRow[];
  incomingCitations: CitationLinkRow[];
  archivedVersions?: ArchivedVersion[];
}

// "2026-10-02" -> "02.10.2026"
const trDate = (iso: string | null | undefined) => {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || "Tarihsiz";
};

interface PreviewPopupState {
  title: string;
  subtitle?: string;
  body: string;
  href?: string;
  kind: "citation" | "term" | "amendment";
  x: number;
  y: number;
}

export function LegislationReader({
  instrument,
  divisions,
  articles,
  definedTerms,
  outgoingCitations,
  incomingCitations,
  archivedVersions = [],
}: LegislationReaderProps) {
  const router = useRouter();
  const [theme, setTheme] = useState<"light" | "sepia" | "dark">("light");
  const [showRepealed, setShowRepealed] = useState(true);
  const [showTermHints, setShowTermHints] = useState(true);
  const [tocQuery, setTocQuery] = useState("");
  const [activeAmendmentFilter, setActiveAmendmentFilter] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pdfDrawerPage, setPdfDrawerPage] = useState<number | null>(null);
  const [popup, setPopup] = useState<PreviewPopupState | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-reader-theme", theme === "light" ? "" : theme);
    return () => {
      document.documentElement.removeAttribute("data-reader-theme");
    };
  }, [theme]);

  const termLookup = useMemo(() => {
    const map = new Map<string, DefinedTermRow>();
    for (const dt of definedTerms) {
      map.set(dt.term, dt);
    }
    return map;
  }, [definedTerms]);

  const divisionById = useMemo(() => {
    const map = new Map<string, DivisionRow>();
    for (const d of divisions) map.set(d.id_key, d);
    return map;
  }, [divisions]);

  const amendmentDateByRef = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of instrument.amendment_history) {
      if (ev.resmi_gazete_date) {
        map.set(ev.instrument_ref, ev.resmi_gazete_date);
        map.set(ev.label, ev.resmi_gazete_date);
      }
    }
    return map;
  }, [instrument.amendment_history]);

  // Filter articles by repealed toggle, in-doc TOC search, and active amendment timeline filter
  const visibleArticles = useMemo(() => {
    const q = tocQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (!showRepealed && a.is_repealed) return false;
      if (activeAmendmentFilter) {
        const matchesMargin = a.marginal_annotations.some(
          (m) =>
            m.amending_instrument_ref === activeAmendmentFilter ||
            m.raw_text.includes(activeAmendmentFilter.replace(/^YASA:|^AE:/, ""))
        );
        const matchesScope =
          a.scoped_amendment_law &&
          (activeAmendmentFilter.endsWith(a.scoped_amendment_law) ||
            a.scoped_amendment_law === activeAmendmentFilter);
        if (!matchesMargin && !matchesScope) return false;
      }
      if (q) {
        const hay = `${a.number_raw} ${a.marginal_title || ""} ${a.plain_text}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [articles, showRepealed, activeAmendmentFilter, tocQuery]);

  const repealedCount = useMemo(() => articles.filter((a) => a.is_repealed).length, [articles]);

  const copyCitation = async (art: ArticleRow, mode: "formal" | "url") => {
    const baseName = instrument.short_title || instrument.title;
    const prefix = instrument.law_number
      ? `${instrument.law_number} Sayılı `
      : instrument.fasil_number
      ? `Fasıl ${instrument.fasil_number} `
      : "";
    const formal = `${prefix}${baseName}, Madde ${art.number_raw}${art.marginal_title ? ` (${art.marginal_title})` : ""}`;
    const url = `${window.location.origin}/mevzuat/${instrument.slug}#${art.anchor_id}`;
    await navigator.clipboard.writeText(mode === "formal" ? formal : url);
    setCopiedId(`${art.id}-${mode}`);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Delegated click handler on rendered article HTML for Tefsir terms & interactive citations
  const handleProseClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    // 1. Tefsir defined term clicked
    const termEl = target.closest(".kktc-term") as HTMLElement | null;
    if (termEl && showTermHints) {
      const termKey = termEl.getAttribute("data-term") || "";
      const dt = termLookup.get(termKey);
      if (dt) {
        e.preventDefault();
        const rect = termEl.getBoundingClientRect();
        setPopup({
          kind: "term",
          title: `“${dt.term}” — Tefsir Tanımı`,
          subtitle: dt.amended_by_raw ? `Değişiklik: ${dt.amended_by_raw}` : "Bu mevzuatın Tefsir maddesinden",
          body: dt.definition_text,
          href: "#madde-2",
          x: Math.min(rect.left, window.innerWidth - 380),
          y: rect.bottom + 8,
        });
        return;
      }
    }

    // 2. Inline citation link clicked -> instant client-side preview card (works on static GitHub/Cloudflare Pages!)
    const citeEl = target.closest("a.kktc-cite") as HTMLAnchorElement | null;
    if (citeEl) {
      const citeKey = citeEl.getAttribute("data-cite-key");
      const citeAnchor = citeEl.getAttribute("data-cite-anchor") || undefined;
      if (citeKey) {
        e.preventDefault();
        const rect = citeEl.getBoundingClientRect();
        try {
          const data = await clientArticlePreview(citeKey, citeAnchor);
          if (data?.found) {
            const href = `/mevzuat/${data.instrument.slug}${
              data.article?.anchor_id ? `#${data.article.anchor_id}` : ""
            }`;
            setPopup({
              kind: "citation",
              title: `${data.instrument.title}${data.article ? ` — m.${data.article.number_raw}` : ""}`,
              subtitle: data.article?.marginal_title || data.instrument.instrument_key,
              body: data.article?.plain_text || "İlgili mevzuata gitmek için bağlantıya tıklayın.",
              href,
              x: Math.min(rect.left, window.innerWidth - 400),
              y: rect.bottom + 8,
            });
            return;
          }
        } catch {
          // fallback below
        }
        // router.push adds basePath itself; strip the one baked into the HTML
        let rawHref = citeEl.getAttribute("href") || "/";
        if (BASE_PATH && rawHref.startsWith(`${BASE_PATH}/`)) rawHref = rawHref.slice(BASE_PATH.length);
        router.push(rawHref);
      }
    }
  };

  // Group outgoing enabling laws vs regular citations
  const enablingLinks = outgoingCitations.filter((c) => c.citation_origin === "ENABLING_CLAUSE");
  const otherOutgoing = outgoingCitations.filter((c) => c.citation_origin !== "ENABLING_CLAUSE");
  const subsidiaryTuzuks = incomingCitations.filter((c) => c.citation_origin === "ENABLING_CLAUSE");
  const citingOthers = incomingCitations.filter((c) => c.citation_origin !== "ENABLING_CLAUSE");

  let lastRenderedDivisionId: string | null = null;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
      {/* Instrument Formal Header Banner */}
      <div
        className="rounded-2xl border p-6 mb-6 shadow-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs mb-3">
          <Link
            href={`/kategoriler/${instrument.category}`}
            className="px-2.5 py-1 rounded-md font-semibold uppercase tracking-wide"
            style={{ backgroundColor: "var(--accent-navy-soft)", color: "var(--accent-navy)" }}
          >
            {CATEGORY_LABELS[instrument.category] || instrument.category}
          </Link>
          <span
            className="font-legal-mono px-2.5 py-1 rounded-md font-semibold"
            style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink-primary)" }}
          >
            {instrument.instrument_key}
          </span>
          {instrument.last_amended_date && (
            <span
              className="font-legal-mono px-2.5 py-1 rounded-md"
              style={{ backgroundColor: "var(--accent-amber-soft)", color: "var(--accent-amber)" }}
            >
              Son Değişiklik: {instrument.last_amended_date}
            </span>
          )}
          <span className="ml-auto font-legal-mono text-[11px]" style={{ color: "var(--ink-muted)" }}>
            {articles.length} madde • {instrument.page_count} sayfa • Güven: %{Math.round(instrument.parse_confidence * 100)}
          </span>
        </div>

        <h1 className="font-editorial text-2xl sm:text-3xl font-bold leading-snug" style={{ color: "var(--ink-primary)" }}>
          {instrument.title}
        </h1>

        {instrument.enabling_clause_text && (
          <div
            className="mt-3 p-3 rounded-xl text-sm flex items-start gap-2.5 border"
            style={{
              backgroundColor: "var(--accent-sage-soft)",
              borderColor: "color-mix(in srgb, var(--accent-sage) 25%, transparent)",
              color: "var(--accent-sage)",
            }}
          >
            <GitBranch className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Dayanak Yetki: </span>
              <span>{instrument.enabling_clause_text}</span>
            </div>
          </div>
        )}

        {instrument.consolidated_summary && (
          <details className="mt-3 text-xs" style={{ color: "var(--ink-secondary)" }}>
            <summary className="cursor-pointer font-semibold hover:underline" style={{ color: "var(--accent-navy)" }}>
              Birleştirilmiş Değişiklik Künyesini Göster ({instrument.amendment_history.length} değişiklik kaydı)
            </summary>
            <p className="mt-2 p-3 rounded-lg leading-relaxed" style={{ backgroundColor: "var(--bg-subtle)" }}>
              {instrument.consolidated_summary}
            </p>
          </details>
        )}

        {/* Reader Utility Toolbar */}
        <div
          className="no-print mt-5 pt-4 border-t flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTermHints((v) => !v)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
              style={{
                borderColor: showTermHints ? "var(--accent-navy)" : "var(--border-subtle)",
                backgroundColor: showTermHints ? "var(--accent-navy-soft)" : "var(--bg-canvas)",
                color: showTermHints ? "var(--accent-navy)" : "var(--ink-secondary)",
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Tefsir İpuçları ({definedTerms.length})
            </button>

            {repealedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowRepealed((v) => !v)}
                data-testid="toggle-repealed"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 cursor-pointer"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-canvas)",
                  color: "var(--ink-secondary)",
                }}
              >
                {showRepealed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                Mülga Maddeler ({repealedCount}): {showRepealed ? "Açık" : "Gizli"}
              </button>
            )}

            {instrument.source_url && (
              <button
                type="button"
                onClick={() => setPdfDrawerPage(1)}
                data-testid="open-pdf-drawer"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer"
                style={{
                  borderColor: "var(--accent-crimson)",
                  backgroundColor: "var(--accent-crimson-soft)",
                  color: "var(--accent-crimson)",
                }}
              >
                <FileText className="w-3.5 h-3.5" />
                Orijinal PDF&apos;i Yan Yana Aç
              </button>
            )}

            {instrument.source_url && (
              <a
                href={instrument.source_url}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 hover:opacity-80"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--ink-secondary)",
                }}
              >
                mevzuat.gov.ct.tr <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "light", label: "Parşömen", icon: Sun },
                { id: "sepia", label: "Sepya", icon: BookMarked },
                { id: "dark", label: "Gece", icon: Moon },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 cursor-pointer"
                  style={{
                    borderColor: theme === t.id ? "var(--accent-navy)" : "var(--border-subtle)",
                    backgroundColor: theme === t.id ? "var(--accent-navy-soft)" : "transparent",
                    color: theme === t.id ? "var(--accent-navy)" : "var(--ink-muted)",
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1 cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--ink-secondary)" }}
              title="Mahkeme çıktısı al"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Active Amendment Filter Banner */}
      {activeAmendmentFilter && (
        <div
          className="no-print mb-5 px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-sm"
          style={{
            backgroundColor: "var(--accent-amber-soft)",
            borderColor: "var(--accent-amber)",
            color: "var(--accent-amber)",
          }}
        >
          <div className="flex items-center gap-2 font-medium">
            <Filter className="w-4 h-4" />
            <span>
              Değişiklik Filtresi Aktif: <strong className="font-legal-mono">{activeAmendmentFilter}</strong> (
              {visibleArticles.length} madde eşleşiyor)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveAmendmentFilter(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Filtreyi Temizle
          </button>
        </div>
      )}

      {/* 3-Column Legal Workspace Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1fr)_290px] gap-6 items-start">
        {/* LEFT PANE: Sticky İçdüzen (TOC) */}
        <aside
          className="no-print hidden xl:flex flex-col sticky top-20 max-h-[calc(100vh-6rem)] rounded-2xl border overflow-hidden"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="p-3 border-b" style={{ borderColor: "var(--border-subtle)" }}>
            <div className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: "var(--ink-muted)" }}>
              İçdüzen / Madde Dizini
            </div>
            <div
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-canvas)" }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--ink-muted)" }} />
              <input
                type="text"
                value={tocQuery}
                onChange={(e) => setTocQuery(e.target.value)}
                placeholder="Belge içinde ara..."
                data-testid="in-doc-filter"
                className="w-full bg-transparent outline-none"
                style={{ color: "var(--ink-primary)" }}
              />
            </div>
          </div>
          <div className="overflow-y-auto p-2 space-y-0.5 text-xs">
            {visibleArticles.map((art) => (
              <a
                key={art.id}
                href={`#${art.anchor_id}`}
                className="block px-2.5 py-1.5 rounded-lg hover:bg-black/5 transition-colors"
                style={{
                  color: art.is_repealed ? "var(--ink-muted)" : "var(--ink-secondary)",
                  textDecoration: art.is_repealed ? "line-through" : "none",
                }}
              >
                <span className="font-legal-mono font-semibold mr-1.5" style={{ color: "var(--accent-navy)" }}>
                  {art.article_type === "STANDARD" ? `m.${art.number_raw}` : art.number_raw}
                </span>
                <span className="truncate">{art.marginal_title || (art.is_repealed ? "(Mülga)" : "")}</span>
              </a>
            ))}
          </div>
        </aside>

        {/* CENTER PANE: Authentic KKTC Marginal-Rail HTML Reader */}
        <section
          className={`rounded-2xl border shadow-xs divide-y ${showTermHints ? "" : "hide-term-hints"}`}
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
          onClick={handleProseClick}
        >
          {visibleArticles.length === 0 ? (
            <div className="p-12 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
              Seçili filtrelere uyan madde bulunamadı.
            </div>
          ) : (
            visibleArticles.map((art) => {
              const div = art.division_id_key ? divisionById.get(art.division_id_key) : null;
              const showDivHeader = div && div.id_key !== lastRenderedDivisionId;
              if (div) lastRenderedDivisionId = div.id_key;

              // Deduplicate marginal annotations for the left rail
              const amendAnns = art.marginal_annotations.filter(
                (m) => m.annotation_type === "AMENDMENT_LAW" || m.annotation_type === "AMENDMENT_TUZUK_AE"
              );
              const refAnns = art.marginal_annotations.filter(
                (m) => m.annotation_type === "MARGINAL_LAW_REF" || m.annotation_type === "MARGINAL_SCHEDULE_REF"
              );
              const editAnns = art.marginal_annotations.filter((m) => m.annotation_type === "EDITORIAL_NOTE");

              return (
                <div key={art.id} style={{ borderColor: "var(--border-subtle)" }}>
                  {showDivHeader && div && (
                    <div
                      className="px-6 py-4 text-center border-b"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      {div.number_label && div.number_label !== div.title && (
                        <div
                          className="text-xs font-legal-mono font-bold uppercase tracking-[0.14em]"
                          style={{ color: "var(--accent-crimson)" }}
                        >
                          {div.number_label}
                        </div>
                      )}
                      <h2 className="font-editorial text-lg font-bold mt-0.5" style={{ color: "var(--ink-primary)" }}>
                        {div.title}
                      </h2>
                    </div>
                  )}

                  {/* Scoped Amendment Banner for End-of-Doc Amendment Geçici Maddeleri */}
                  {art.scoped_amendment_law && (
                    <div
                      className="px-6 py-2 text-xs font-legal-mono font-semibold border-b"
                      style={{
                        backgroundColor: "var(--accent-amber-soft)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--accent-amber)",
                      }}
                    >
                      {art.scoped_amendment_law} Sayılı Değişiklik Mevzuatı
                      {art.scoped_amendment_rg_date ? ` (R.G. ${art.scoped_amendment_rg_date})` : ""}
                    </div>
                  )}

                  {/* Authentic 2-Track KKTC Marginal-Rail Grid */}
                  <article
                    id={art.anchor_id}
                    data-testid={`article-${art.anchor_id}`}
                    className={`scroll-mt-24 px-5 sm:px-7 py-6 grid grid-cols-1 lg:grid-cols-[215px_minmax(0,1fr)] gap-4 lg:gap-6 group transition-colors ${
                      art.is_repealed ? "opacity-60" : ""
                    }`}
                  >
                    {/* TRACK 1: SOL KENAR SÜTUNU (Kenar Başlığı + Değişiklik Rozetleri + Kenar Yasa Atıfları) */}
                    <div className="lg:pr-4 lg:border-r space-y-2.5" style={{ borderColor: "var(--border-subtle)" }}>
                      <div className="flex items-baseline justify-between lg:block">
                        <div className="flex items-center gap-2">
                          <span
                            className="font-legal-mono text-sm font-bold px-2 py-0.5 rounded"
                            style={{
                              backgroundColor: art.is_repealed ? "var(--accent-crimson-soft)" : "var(--accent-navy-soft)",
                              color: art.is_repealed ? "var(--accent-crimson)" : "var(--accent-navy)",
                            }}
                          >
                            {art.article_type === "STANDARD" ? `Madde ${art.number_raw}` : art.number_raw}
                          </span>
                          {art.is_repealed && (
                            <span
                              className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded"
                              style={{ backgroundColor: "var(--accent-crimson-soft)", color: "var(--accent-crimson)" }}
                            >
                              Mülga
                            </span>
                          )}
                        </div>
                        {art.marginal_title && (
                          <h3
                            className="font-editorial font-semibold text-[0.95rem] leading-snug lg:mt-2"
                            style={{ color: "var(--ink-primary)" }}
                          >
                            {art.marginal_title}
                          </h3>
                        )}
                      </div>

                      {/* Marginal External Law / Fasıl References (e.g. Fasıl 274, 45/1988, CETVEL) */}
                      {refAnns.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {refAnns.map((ann) => {
                            const href = ann.target_slug
                              ? `/mevzuat/${ann.target_slug}`
                              : ann.annotation_type === "MARGINAL_SCHEDULE_REF"
                              ? "#cetvel-cetvel"
                              : `/arama?q=${encodeURIComponent(ann.target_instrument_key || ann.raw_text)}`;
                            return (
                              <Link
                                key={ann.id}
                                href={href}
                                title={ann.target_title || `Atıf: ${ann.raw_text}`}
                                className="inline-flex items-center gap-1 font-legal-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border transition-opacity hover:opacity-80"
                                style={{
                                  backgroundColor: "var(--accent-sage-soft)",
                                  borderColor: "color-mix(in srgb, var(--accent-sage) 30%, transparent)",
                                  color: "var(--accent-sage)",
                                }}
                              >
                                <Link2 className="w-3 h-3" />
                                {ann.raw_text}
                              </Link>
                            );
                          })}
                        </div>
                      )}

                      {/* Marginal Amendment Badges (e.g. 2.52/2026, 3(2).42/2026, 3(2).A.E.93/2017) */}
                      {amendAnns.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {amendAnns.map((ann) => {
                            const filterKey = ann.amending_instrument_ref || ann.raw_text;
                            const rgDate =
                              ann.resmi_gazete_date ||
                              amendmentDateByRef.get(filterKey) ||
                              amendmentDateByRef.get(filterKey.replace(/^YASA:|^AE:/, ""));
                            return (
                              <button
                                key={ann.id}
                                type="button"
                                onClick={(ev) => {
                                  const rect = ev.currentTarget.getBoundingClientRect();
                                  setPopup({
                                    kind: "amendment",
                                    title: `Değişiklik Notu: ${ann.raw_text}`,
                                    subtitle: rgDate ? `Resmi Gazete Tarihi: ${rgDate}` : filterKey,
                                    body: ann.amending_clause_ref
                                      ? `Bu ${ann.clause_path ? "fıkra/bent" : "madde"}, ${filterKey.replace(
                                          /^YASA:|^AE:/,
                                          ""
                                        )} sayılı değişiklik mevzuatının ${ann.amending_clause_ref} maddesi ile değiştirilmiştir.`
                                      : `${filterKey} sayılı değişiklik mevzuatı referansı.`,
                                    x: Math.min(rect.left, window.innerWidth - 360),
                                    y: rect.bottom + 8,
                                  });
                                }}
                                className="font-legal-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border cursor-pointer transition-transform hover:scale-105"
                                style={{
                                  backgroundColor: "var(--accent-amber-soft)",
                                  borderColor: "color-mix(in srgb, var(--accent-amber) 35%, transparent)",
                                  color: "var(--accent-amber)",
                                }}
                                title={
                                  ann.clause_path
                                    ? `Alt düğüm (${ann.clause_path}) değişikliği — detay için tıklayın`
                                    : "Değişiklik bilgisi için tıklayın"
                                }
                              >
                                {ann.raw_text}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Editorial footnotes (+), (*) */}
                      {editAnns.length > 0 && (
                        <div className="space-y-1">
                          {editAnns.map((ann) => (
                            <div
                              key={ann.id}
                              className="text-[11px] p-2 rounded-md border"
                              style={{
                                backgroundColor: "var(--bg-subtle)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--ink-secondary)",
                              }}
                            >
                              <strong className="font-legal-mono">{ann.raw_text}</strong>{" "}
                              {ann.editorial_footnote || "Editoryal not"}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* TRACK 2: MADDE GÖVDESİ + HUKUKÇU ARAÇ ÇUBUĞU */}
                    <div className="min-w-0">
                      <div
                        className="kktc-article-prose"
                        dangerouslySetInnerHTML={{ __html: withBasePath(art.html_content) }}
                      />

                      {/* Per-article Lawyer Action Bar */}
                      <div className="no-print mt-4 pt-2.5 flex flex-wrap items-center gap-2 opacity-75 group-hover:opacity-100 transition-opacity text-[11px]">
                        <button
                          type="button"
                          onClick={() => copyCitation(art, "formal")}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border hover:bg-black/5 cursor-pointer"
                          style={{ borderColor: "var(--border-subtle)", color: "var(--ink-secondary)" }}
                        >
                          {copiedId === `${art.id}-formal` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" /> Kopyalandı
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Dilekçe Atfı Kopyala
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => copyCitation(art, "url")}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border hover:bg-black/5 cursor-pointer"
                          style={{ borderColor: "var(--border-subtle)", color: "var(--ink-secondary)" }}
                        >
                          {copiedId === `${art.id}-url` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" /> Bağlantı Kopyalandı
                            </>
                          ) : (
                            <>
                              <Link2 className="w-3 h-3" /> Bağlantı
                            </>
                          )}
                        </button>

                        {instrument.source_url && (
                          <button
                            type="button"
                            onClick={() => setPdfDrawerPage(art.source_page_start)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border hover:bg-black/5 cursor-pointer font-legal-mono"
                            style={{ borderColor: "var(--border-subtle)", color: "var(--accent-crimson)" }}
                          >
                            <FileText className="w-3 h-3" /> Orijinal PDF (s.{art.source_page_start})
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                </div>
              );
            })
          )}
        </section>

        {/* RIGHT PANE: Context, Citation Graph & Amendment Timeline */}
        <aside className="no-print space-y-5 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
          {/* Enabling Law / Subsidiary Tüzükler Card */}
          {(enablingLinks.length > 0 || subsidiaryTuzuks.length > 0) && (
            <div
              className="rounded-2xl border p-4 space-y-3"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--accent-sage)" }}>
                <GitBranch className="w-4 h-4" />
                {enablingLinks.length > 0 ? "Dayanak Yasa" : "Bu Yasa Altında Çıkarılan Tüzükler"}
              </h3>
              <div className="space-y-2">
                {enablingLinks.map((c) => (
                  <Link
                    key={c.id}
                    href={
                      c.other_slug
                        ? `/mevzuat/${c.other_slug}${c.target_article_anchor ? `#${c.target_article_anchor}` : ""}`
                        : `/arama?q=${encodeURIComponent(c.target_instrument_key || c.raw_match)}`
                    }
                    className="block p-2.5 rounded-xl border text-xs hover:opacity-85"
                    style={{
                      backgroundColor: "var(--accent-sage-soft)",
                      borderColor: "color-mix(in srgb, var(--accent-sage) 25%, transparent)",
                    }}
                  >
                    <div className="font-legal-mono font-bold" style={{ color: "var(--accent-sage)" }}>
                      {c.target_instrument_key} {c.target_article_anchor ? `• ${c.target_article_anchor}` : ""}
                    </div>
                    <div className="font-medium mt-0.5" style={{ color: "var(--ink-primary)" }}>
                      {c.other_title || c.raw_match}
                    </div>
                  </Link>
                ))}
                {subsidiaryTuzuks.map((c) => (
                  <Link
                    key={c.id}
                    href={c.other_slug ? `/mevzuat/${c.other_slug}` : "#"}
                    className="block p-2.5 rounded-xl border text-xs hover:opacity-85"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="font-semibold" style={{ color: "var(--accent-navy)" }}>
                      {c.other_title}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Version history: superseded consolidated texts kept in the site archive */}
          {archivedVersions.length > 0 && (
            <div
              data-testid="version-history"
              className="rounded-2xl border p-4 space-y-3"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--accent-navy)" }}>
                <History className="w-4 h-4" />
                Sürüm Geçmişi ({archivedVersions.length + 1})
              </h3>
              <ol className="space-y-2 text-xs">
                <li
                  className="p-2.5 rounded-lg border flex items-center justify-between gap-2"
                  style={{ borderColor: "var(--accent-navy)", backgroundColor: "var(--accent-navy-soft)" }}
                >
                  <span className="font-legal-mono font-semibold" style={{ color: "var(--accent-navy)" }}>
                    {trDate(instrument.last_amended_date)}
                  </span>
                  <span className="text-[11px] font-semibold" style={{ color: "var(--accent-navy)" }}>
                    Güncel metin (bu sayfa)
                  </span>
                </li>
                {archivedVersions.map((v) => (
                  <li
                    key={v.sha256}
                    className="p-2.5 rounded-lg border space-y-1.5"
                    style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-canvas)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-legal-mono font-semibold" style={{ color: "var(--ink-primary)" }}>
                        {trDate(v.date)}
                      </span>
                      <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        Önceki birleştirilmiş metin
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={`${BASE_PATH}/arsiv/${v.file}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold inline-flex items-center gap-1 hover:underline"
                        style={{ color: "var(--accent-crimson)" }}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Arşiv {(v.source_format || "PDF").toUpperCase()}
                      </a>
                      {v.source_url && (
                        <a
                          href={v.source_url}
                          target="_blank"
                          rel="noreferrer"
                          title="Resmî sitedeki bağlantı kaldırılmış ya da güncellenmiş olabilir"
                          className="inline-flex items-center gap-1 hover:underline"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          Kaynak <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <p className="text-[11px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>
                Önceki metinler, mevzuat.gov.ct.tr&apos;de yayımlandıkları haliyle arşivlenmiştir. Yürürlükteki metin
                için bu sayfadaki güncel metni esas alın.
              </p>
            </div>
          )}

          {/* Amendment Timeline Filter */}
          {instrument.amendment_history.length > 0 && (
            <div
              className="rounded-2xl border p-4 space-y-3"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--accent-amber)" }}>
                  <History className="w-4 h-4" />
                  Değişiklik Kronolojisi ({instrument.amendment_history.length})
                </h3>
                {activeAmendmentFilter && (
                  <button
                    type="button"
                    onClick={() => setActiveAmendmentFilter(null)}
                    className="text-[11px] underline cursor-pointer"
                    style={{ color: "var(--accent-crimson)" }}
                  >
                    Tümü
                  </button>
                )}
              </div>
              <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Bir değişiklik yasasına tıklayarak bu metinde değiştirdiği maddeleri filtreleyin:
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-52 overflow-y-auto">
                {instrument.amendment_history.map((ev) => {
                  const isActive = activeAmendmentFilter === ev.instrument_ref;
                  return (
                    <button
                      key={ev.instrument_ref}
                      type="button"
                      onClick={() => setActiveAmendmentFilter(isActive ? null : ev.instrument_ref)}
                      className="font-legal-mono text-[11px] px-2 py-1 rounded-md border cursor-pointer transition-all"
                      style={{
                        backgroundColor: isActive ? "var(--accent-amber)" : "var(--accent-amber-soft)",
                        borderColor: "color-mix(in srgb, var(--accent-amber) 35%, transparent)",
                        color: isActive ? "#fff" : "var(--accent-amber)",
                      }}
                      title={ev.resmi_gazete_date ? `R.G. Tarihi: ${ev.resmi_gazete_date}` : ev.label}
                    >
                      {ev.label}
                      {ev.resmi_gazete_date ? ` (${ev.resmi_gazete_date.slice(0, 4)})` : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Citation Graph: Outgoing & Incoming */}
          <div
            className="rounded-2xl border p-4 space-y-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--accent-navy)" }}>
              <Link2 className="w-4 h-4" />
              Atıf Ağı
            </h3>

            <div>
              <div className="text-[11px] font-semibold mb-1.5" style={{ color: "var(--ink-muted)" }}>
                Atıf Yapılan Mevzuat ({otherOutgoing.length})
              </div>
              {otherOutgoing.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
                  Dış mevzuat atfı tespit edilmedi.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {otherOutgoing.slice(0, 15).map((c) => (
                    <Link
                      key={c.id}
                      href={
                        c.other_slug
                          ? `/mevzuat/${c.other_slug}${c.target_article_anchor ? `#${c.target_article_anchor}` : ""}`
                          : `/arama?q=${encodeURIComponent(c.target_instrument_key || c.target_title_hint || c.raw_match)}`
                      }
                      className="block p-2 rounded-lg border text-xs hover:bg-black/5"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="font-medium leading-snug" style={{ color: c.other_slug ? "var(--accent-navy)" : "var(--ink-secondary)" }}>
                        {c.other_title || c.target_title_hint || c.raw_match}
                      </div>
                      <div className="font-legal-mono text-[10px] mt-0.5" style={{ color: "var(--ink-muted)" }}>
                        {c.target_instrument_key || "Atıf"} {c.source_article_anchor ? `← ${c.source_article_anchor}` : ""}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {citingOthers.length > 0 && (
              <div className="pt-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                <div className="text-[11px] font-semibold mb-1.5" style={{ color: "var(--ink-muted)" }}>
                  Bu Mevzuata Atıf Yapanlar ({citingOthers.length})
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {citingOthers.slice(0, 15).map((c) => (
                    <Link
                      key={c.id}
                      href={`/mevzuat/${c.other_slug}${c.source_article_anchor ? `#${c.source_article_anchor}` : ""}`}
                      className="block p-2 rounded-lg border text-xs hover:bg-black/5"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="font-medium leading-snug" style={{ color: "var(--accent-sage)" }}>
                        {c.other_title}
                      </div>
                      <div className="font-legal-mono text-[10px] mt-0.5" style={{ color: "var(--ink-muted)" }}>
                        {c.other_key} {c.source_article_anchor ? `• ${c.source_article_anchor}` : ""}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Tefsir Definitions Dictionary Card */}
          {definedTerms.length > 0 && (
            <div
              className="rounded-2xl border p-4 space-y-2.5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--ink-primary)" }}>
                <Info className="w-4 h-4" style={{ color: "var(--accent-navy)" }} />
                Tefsir Sözlüğü ({definedTerms.length})
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                {definedTerms.map((dt) => (
                  <div
                    key={dt.id}
                    className="p-2.5 rounded-lg border"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="font-semibold flex items-center justify-between gap-2" style={{ color: "var(--accent-navy)" }}>
                      <span>“{dt.term}”</span>
                      {dt.amended_by_raw && (
                        <span
                          className="font-legal-mono text-[10px] px-1.5 py-0.5 rounded"
                          style={{ backgroundColor: "var(--accent-amber-soft)", color: "var(--accent-amber)" }}
                        >
                          {dt.amended_by_raw}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                      {dt.definition_text}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Floating Citation / Tefsir / Amendment Popover */}
      {popup && (
        <div
          className="fixed z-50 w-[360px] max-w-[92vw] rounded-xl border shadow-2xl p-4"
          style={{
            left: Math.max(12, popup.x),
            top: Math.min(popup.y, window.innerHeight - 240),
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-editorial font-bold text-sm" style={{ color: "var(--ink-primary)" }}>
                {popup.title}
              </div>
              {popup.subtitle && (
                <div className="text-[11px] font-legal-mono mt-0.5" style={{ color: "var(--accent-amber)" }}>
                  {popup.subtitle}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPopup(null)}
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs mt-2.5 leading-relaxed max-h-40 overflow-y-auto" style={{ color: "var(--ink-secondary)" }}>
            {popup.body}
          </p>
          {popup.href && (
            <div className="mt-3 pt-2 border-t flex justify-end" style={{ borderColor: "var(--border-subtle)" }}>
              <Link
                href={popup.href}
                onClick={() => setPopup(null)}
                className="text-xs font-semibold flex items-center gap-1"
                style={{ color: "var(--accent-navy)" }}
              >
                İlgili Maddeye Git <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Original Official PDF Verifier Drawer */}
      {pdfDrawerPage !== null && instrument.source_url && (
        <div
          className="no-print fixed inset-y-0 right-0 z-50 w-full max-w-2xl border-l shadow-2xl flex flex-col"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
          data-testid="pdf-verifier-drawer"
        >
          <div
            className="px-4 py-3 border-b flex items-center justify-between gap-3"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div>
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-crimson)" }}>
                Resmi PDF Doğrulama — Sayfa {pdfDrawerPage}
              </div>
              <div className="text-xs truncate max-w-md" style={{ color: "var(--ink-secondary)" }}>
                {instrument.title}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`${instrument.source_url}#page=${pdfDrawerPage}`}
                target="_blank"
                rel="noreferrer"
                data-testid="pdf-external-link"
                className="text-xs px-2.5 py-1 rounded-md border font-medium"
                style={{ borderColor: "var(--border-strong)", color: "var(--ink-primary)" }}
              >
                Resmi PDF&apos;i Yeni Sekmede Aç
              </a>
              <button
                type="button"
                onClick={() => setPdfDrawerPage(null)}
                className="p-1.5 rounded-lg border cursor-pointer"
                style={{ borderColor: "var(--border-strong)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <iframe
            src={`https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(instrument.source_url)}`}
            title="Orijinal KKTC Mevzuat PDF"
            className="flex-1 w-full bg-neutral-200"
          />
        </div>
      )}
    </div>
  );
}
