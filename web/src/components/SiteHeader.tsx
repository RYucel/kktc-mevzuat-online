"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BookOpen, Network, Scale, Search, Upload } from "lucide-react";
import { CommandPalette } from "./CommandPalette";

export function SiteHeader() {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navItems = [
    { href: "/kategoriler/ALL", label: "Külliyat", icon: BookOpen },
    { href: "/kategoriler/FASIL", label: "Fasıllar", icon: Scale },
    { href: "/atif-agi", label: "Atıf Ağı", icon: Network },
    { href: "/yonetim", label: "Otomasyon", icon: Upload },
  ];

  return (
    <>
      <header
        className="no-print sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "color-mix(in srgb, var(--bg-surface) 92%, transparent)",
        }}
      >
        {/* Top Crimson Archival Accent Line */}
        <div className="h-[3px] w-full" style={{ backgroundColor: "var(--accent-crimson)" }} />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 group shrink-0">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center shadow-xs transition-transform group-hover:scale-105"
              style={{ backgroundColor: "var(--accent-navy)", color: "#fff" }}
            >
              <Scale className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <div className="font-editorial font-bold text-lg tracking-tight" style={{ color: "var(--ink-primary)" }}>
                KKTC Mevzuat
              </div>
              <div className="text-[10px] uppercase tracking-[0.14em] font-semibold" style={{ color: "var(--accent-crimson)" }}>
                Semantik Hukuk Arşivi
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const active = pathname === item.href || (item.href !== "/" && pathname?.startsWith(item.href));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors"
                  style={{
                    backgroundColor: active ? "var(--accent-navy-soft)" : "transparent",
                    color: active ? "var(--accent-navy)" : "var(--ink-secondary)",
                  }}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            data-testid="open-command-palette"
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-sm transition-all hover:shadow-xs cursor-pointer"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-canvas)",
              color: "var(--ink-muted)",
            }}
          >
            <Search className="w-4 h-4" style={{ color: "var(--accent-navy)" }} />
            <span className="hidden sm:inline">Yasa, madde veya kavram ara...</span>
            <span className="sm:hidden">Ara</span>
            <kbd
              className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[11px] font-legal-mono rounded border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--ink-secondary)",
              }}
            >
              Ctrl+K
            </kbd>
          </button>
        </div>
      </header>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
