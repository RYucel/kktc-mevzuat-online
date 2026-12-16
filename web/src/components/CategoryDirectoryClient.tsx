"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import type { InstrumentSummary } from "@/lib/db";
import { CATEGORY_LABELS, trNormalize } from "@/lib/turkish";

const LETTERS = "ABCÇDEFGHİJKLMNOÖPRSŞTUÜVYZ".split("");
const TABS = ["ALL", "ANAYASA", "YASA", "FASIL", "TUZUK"];

export function CategoryDirectoryClient({
  activeCat,
  items,
}: {
  activeCat: string;
  items: InstrumentSummary[];
}) {
  const [letter, setLetter] = useState("");
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    const qNorm = trNormalize(q);
    const lNorm = letter ? trNormalize(letter) : "";
    return items.filter((inst) => {
      const tNorm = trNormalize(inst.title);
      if (lNorm && !tNorm.startsWith(lNorm)) return false;
      if (qNorm) {
        const hay = `${tNorm} ${inst.instrument_key.toLowerCase()} ${inst.law_number || ""}`;
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [items, letter, q]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-editorial text-3xl font-bold" style={{ color: "var(--ink-primary)" }}>
            {activeCat === "ALL" ? "Tüm KKTC Mevzuat Külliyatı" : CATEGORY_LABELS[activeCat] || activeCat}
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--ink-secondary)" }}>
            Toplam <strong>{filtered.length}</strong> mevzuat kaydı listeleniyor
          </p>
        </div>

        <div
          className="flex items-center gap-2 px-3 py-2 rounded-xl border text-sm"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
        >
          <Search className="w-4 h-4" style={{ color: "var(--ink-muted)" }} />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Başlık veya sayı filtrele..."
            className="bg-transparent outline-none w-60"
          />
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2 mb-5">
        {TABS.map((t) => {
          const isCurrent = t === activeCat;
          return (
            <Link
              key={t}
              href={`/kategoriler/${t}`}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors"
              style={{
                backgroundColor: isCurrent ? "var(--accent-navy)" : "var(--bg-surface)",
                borderColor: isCurrent ? "var(--accent-navy)" : "var(--border-subtle)",
                color: isCurrent ? "#fff" : "var(--ink-secondary)",
              }}
            >
              {t === "ALL" ? "Tümü" : CATEGORY_LABELS[t] || t}
            </Link>
          );
        })}
      </div>

      {/* Alphabetical Strip */}
      <div className="flex flex-wrap gap-1 mb-6">
        <button
          type="button"
          onClick={() => setLetter("")}
          className="px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer"
          style={{
            backgroundColor: !letter ? "var(--accent-crimson)" : "var(--bg-surface)",
            borderColor: !letter ? "var(--accent-crimson)" : "var(--border-subtle)",
            color: !letter ? "#fff" : "var(--ink-secondary)",
          }}
        >
          Tümü
        </button>
        {LETTERS.map((l) => {
          const active = letter === l;
          return (
            <button
              key={l}
              type="button"
              onClick={() => setLetter(active ? "" : l)}
              className="w-7 h-7 flex items-center justify-center rounded-md text-xs font-semibold border cursor-pointer"
              style={{
                backgroundColor: active ? "var(--accent-navy)" : "var(--bg-surface)",
                borderColor: active ? "var(--accent-navy)" : "var(--border-subtle)",
                color: active ? "#fff" : "var(--ink-secondary)",
              }}
            >
              {l}
            </button>
          );
        })}
      </div>

      {/* Legislation Directory Table */}
      <div
        className="rounded-2xl border overflow-hidden divide-y"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
            Bu filtreye uyan mevzuat bulunamadı.
          </div>
        ) : (
          filtered.map((inst) => (
            <Link
              key={inst.id}
              href={`/mevzuat/${inst.slug}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 hover:bg-black/[0.025] transition-colors"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-start gap-3 min-w-0">
                <BookOpen className="w-4 h-4 shrink-0 mt-1" style={{ color: "var(--accent-navy)" }} />
                <div className="min-w-0">
                  <div className="font-editorial font-semibold text-base leading-snug" style={{ color: "var(--ink-primary)" }}>
                    {inst.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
                    <span className="font-legal-mono font-semibold" style={{ color: "var(--accent-navy)" }}>
                      {inst.instrument_key}
                    </span>
                    <span>•</span>
                    <span>{inst.article_count} madde</span>
                    <span>•</span>
                    <span>{inst.page_count} sayfa</span>
                    {inst.last_amended_date && (
                      <>
                        <span>•</span>
                        <span style={{ color: "var(--accent-amber)" }}>Güncelleme: {inst.last_amended_date}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <span
                className="font-legal-mono text-[11px] px-2.5 py-1 rounded-md self-start sm:self-center shrink-0"
                style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
              >
                %{Math.round(inst.parse_confidence * 100)} yapı
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
