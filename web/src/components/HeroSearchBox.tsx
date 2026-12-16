"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Gavel, Search, Users } from "lucide-react";

export function HeroSearchBox() {
  const router = useRouter();
  const [q, setQ] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    router.push(`/arama?q=${encodeURIComponent(q.trim())}`);
  };

  const lawyerExamples = [
    { label: "25/1993 m.20A", q: "25/1993 m.20A" },
    { label: "Fasıl 100 m.15", q: "Fasıl 100 m.15" },
    { label: "Anayasa 159", q: "Anayasa 159" },
    { label: "51/1995 Belediyeler", q: "51/1995" },
  ];

  const citizenExamples = [
    { label: "Evlilikle vatandaşlık", q: "evlilikle vatandaşlık" },
    { label: "İyi hal indirimi", q: "iyi hal indirimi" },
    { label: "Oturma izni", q: "oturma izni" },
    { label: "İş güvenliği", q: "iş kazası" },
  ];

  return (
    <div className="w-full max-w-3xl mx-auto">
      <form
        onSubmit={submit}
        className="flex items-center gap-2 p-2 rounded-2xl border-2 shadow-lg transition-all focus-within:shadow-xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--accent-navy)",
        }}
      >
        <Search className="w-5 h-5 ml-3 shrink-0" style={{ color: "var(--accent-navy)" }} />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="hero-search-input"
          placeholder='Yasa no ("25/1993 m.7"), Fasıl ("Fasıl 100") veya günlük kavram ("evlilikle vatandaşlık")...'
          className="flex-1 bg-transparent py-3 px-1 text-base outline-none"
          style={{ color: "var(--ink-primary)" }}
        />
        <button
          type="submit"
          data-testid="hero-search-submit"
          className="px-5 py-3 rounded-xl font-semibold text-sm text-white flex items-center gap-2 transition-opacity hover:opacity-95 cursor-pointer shrink-0"
          style={{ backgroundColor: "var(--accent-navy)" }}
        >
          <span>Mevzuatta Ara</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-semibold mr-1" style={{ color: "var(--accent-navy)" }}>
            <Gavel className="w-3.5 h-3.5" /> Hukukçu:
          </span>
          {lawyerExamples.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => router.push(`/arama?q=${encodeURIComponent(ex.q)}`)}
              className="font-legal-mono px-2 py-1 rounded-md border hover:opacity-80 cursor-pointer"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--ink-secondary)",
              }}
            >
              {ex.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          <span className="inline-flex items-center gap-1 font-semibold mr-1" style={{ color: "var(--accent-sage)" }}>
            <Users className="w-3.5 h-3.5" /> Vatandaş:
          </span>
          {citizenExamples.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => router.push(`/arama?q=${encodeURIComponent(ex.q)}`)}
              className="px-2 py-1 rounded-md border hover:opacity-80 cursor-pointer"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--ink-secondary)",
              }}
            >
              {ex.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
