"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, FileText, Search, Sparkles, X } from "lucide-react";
import { clientSearch, type ClientSearchResult } from "@/lib/client-search";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<ClientSearchResult | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery("");
      setResults(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await clientSearch(query.trim(), { limit: 8 });
        if (!cancelled) setResults(data);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const navigateTo = (href: string) => {
    window.location.href = `${BASE_PATH}${href}`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (results?.directJump) {
      const target = `/mevzuat/${results.directJump.instrument.s}${
        results.directJump.articleAnchor ? `#${results.directJump.articleAnchor}` : ""
      }`;
      navigateTo(target);
      return;
    }
    if (query.trim()) {
      navigateTo(`/arama?q=${encodeURIComponent(query.trim())}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Hızlı Mevzuat Arama"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="flex items-center gap-3 px-4 py-3.5 border-b" style={{ borderColor: "var(--border-subtle)" }}>
          <Search className="w-5 h-5 shrink-0" style={{ color: "var(--accent-navy)" }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Doğrudan atla: "25/1993 m.20A", "Fasıl 100", "Anayasa 159" veya kavram ara...'
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-base outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-legal-mono px-2 py-1 rounded border cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--ink-muted)" }}
          >
            ESC
          </button>
        </form>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-3">
          {!query.trim() && (
            <div className="p-3 space-y-3">
              <p className="text-xs uppercase tracking-wider font-semibold" style={{ color: "var(--ink-muted)" }}>
                Hızlı Örnek Sorgular
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  "25/1993 m.20A",
                  "Fasıl 100 m.15",
                  "Anayasa 159",
                  "evlilikle vatandaşlık",
                  "iyi hal indirimi",
                  "A.E. 290/2014",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setQuery(sample)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer hover:opacity-90"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--bg-canvas)",
                      color: "var(--accent-navy)",
                    }}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading && (
            <div className="p-6 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
              Mevzuat indeksi taranıyor...
            </div>
          )}

          {!loading && results && (
            <>
              {results.directJump && (
                <a
                  href={`${BASE_PATH}/mevzuat/${results.directJump.instrument.s}/${
                    results.directJump.articleAnchor ? `#${results.directJump.articleAnchor}` : ""
                  }`}
                  data-testid="direct-jump-result"
                  className="w-full text-left p-3.5 rounded-xl border-2 transition-all flex items-start justify-between gap-3 cursor-pointer"
                  style={{
                    borderColor: "var(--accent-navy)",
                    backgroundColor: "var(--accent-navy-soft)",
                  }}
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs font-legal-mono font-semibold" style={{ color: "var(--accent-navy)" }}>
                      <span>DOĞRUDAN ATLA</span>
                      <span>•</span>
                      <span>{results.directJump.instrument.k}</span>
                      {results.directJump.articleNumber && <span>Madde {results.directJump.articleNumber}</span>}
                    </div>
                    <div className="font-editorial font-semibold text-base mt-1" style={{ color: "var(--ink-primary)" }}>
                      {results.directJump.instrument.t}
                    </div>
                    {results.directJump.articleTitle && (
                      <div className="text-xs font-medium mt-0.5" style={{ color: "var(--ink-secondary)" }}>
                        Kenar Başlığı: {results.directJump.articleTitle}
                      </div>
                    )}
                    {results.directJump.articleSnippet && (
                      <p className="text-xs mt-1 line-clamp-2" style={{ color: "var(--ink-secondary)" }}>
                        {results.directJump.articleSnippet}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="w-5 h-5 shrink-0 mt-1" style={{ color: "var(--accent-navy)" }} />
                </a>
              )}

              {results.citizenHints.length > 0 && (
                <div
                  className="px-3 py-2 rounded-lg text-xs flex items-center gap-2"
                  style={{ backgroundColor: "var(--accent-sage-soft)", color: "var(--accent-sage)" }}
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Kavram eşleştirmesi: {results.citizenHints.join(" • ")}</span>
                </div>
              )}

              {results.instruments.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold" style={{ color: "var(--ink-muted)" }}>
                    Eşleşen Mevzuat ({results.instruments.length})
                  </div>
                  <div className="space-y-1">
                    {results.instruments.slice(0, 4).map((inst) => (
                      <a
                        key={inst.k}
                        href={`${BASE_PATH}/mevzuat/${inst.s}/`}
                        className="w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 hover:bg-black/5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <BookOpen className="w-4 h-4 shrink-0" style={{ color: "var(--accent-navy)" }} />
                          <div className="truncate">
                            <span className="font-medium text-sm" style={{ color: "var(--ink-primary)" }}>
                              {inst.t}
                            </span>
                            <span className="ml-2 text-xs font-legal-mono" style={{ color: "var(--ink-muted)" }}>
                              {inst.k}
                            </span>
                          </div>
                        </div>
                        <span className="text-xs shrink-0" style={{ color: "var(--ink-muted)" }}>
                          {inst.ac} madde
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {results.articles.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[11px] uppercase tracking-wider font-semibold" style={{ color: "var(--ink-muted)" }}>
                    İlgili Maddeler ({results.articles.length})
                  </div>
                  <div className="space-y-1">
                    {results.articles.slice(0, 6).map((art) => (
                      <a
                        key={art.article_id}
                        href={`${BASE_PATH}/mevzuat/${art.instrument_slug}/#${art.anchor_id}`}
                        className="block w-full text-left px-3 py-2.5 rounded-lg hover:bg-black/5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent-crimson)" }} />
                          <span className="font-semibold truncate" style={{ color: "var(--accent-navy)" }}>
                            {art.instrument_title}
                          </span>
                          <span className="font-legal-mono shrink-0" style={{ color: "var(--ink-muted)" }}>
                            m.{art.number_raw}
                          </span>
                        </div>
                        {art.marginal_title && (
                          <div className="text-xs font-semibold mt-0.5" style={{ color: "var(--ink-primary)" }}>
                            {art.marginal_title}
                          </div>
                        )}
                        <p
                          className="text-xs mt-0.5 line-clamp-2"
                          style={{ color: "var(--ink-secondary)" }}
                          dangerouslySetInnerHTML={{ __html: art.snippet }}
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {!results.directJump && results.instruments.length === 0 && results.articles.length === 0 && (
                <div className="p-6 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
                  &ldquo;{query}&rdquo; için doğrudan eşleşme bulunamadı.
                </div>
              )}

              <div className="pt-2 border-t flex justify-end" style={{ borderColor: "var(--border-subtle)" }}>
                <Link
                  href={`/arama?q=${encodeURIComponent(query.trim())}`}
                  onClick={() => setTimeout(() => onClose(), 80)}
                  className="text-xs font-semibold flex items-center gap-1 px-3 py-1.5 rounded-lg cursor-pointer"
                  style={{ color: "var(--accent-navy)", backgroundColor: "var(--accent-navy-soft)" }}
                >
                  Tüm sonuçları gelişmiş aramada gör <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
