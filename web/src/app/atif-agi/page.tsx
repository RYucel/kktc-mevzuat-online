import Link from "next/link";
import { ArrowRight, GitBranch, Network } from "lucide-react";
import { getCitationGraphOverview } from "@/lib/db";

export const dynamic = "force-static";

export default function CitationGraphPage() {
  const { edges, mostCited } = getCitationGraphOverview();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <div>
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-2" style={{ color: "var(--accent-sage)" }}>
          <Network className="w-4 h-4" />
          KKTC Mevzuat İlişki Haritası
        </div>
        <h1 className="font-editorial text-3xl font-bold" style={{ color: "var(--ink-primary)" }}>
          Yasa, Fasıl ve Tüzük Atıf Ağı
        </h1>
        <p className="text-sm mt-2 max-w-3xl" style={{ color: "var(--ink-secondary)" }}>
          Kenar notlarından (<code className="font-legal-mono">Fasıl 274</code>, <code className="font-legal-mono">Fasıl 6</code>),
          metin içi atıflardan ve Tüzük dayanak maddelerinden otomatik çıkarılan mevzuatlar arası bağlantı grafiği.
        </p>
      </div>

      {/* Most Cited Hub Laws */}
      <section>
        <h2 className="font-editorial text-2xl font-bold mb-4" style={{ color: "var(--ink-primary)" }}>
          En Çok Atıf Alan Temel Mevzuat
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {mostCited.map((item) => (
            <Link
              key={String(item.id)}
              href={`/mevzuat/${String(item.slug)}`}
              className="rounded-2xl border p-4 hover:shadow-sm transition-all flex flex-col justify-between"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs mb-2">
                  <span
                    className="font-legal-mono font-bold px-2 py-0.5 rounded"
                    style={{ backgroundColor: "var(--accent-navy-soft)", color: "var(--accent-navy)" }}
                  >
                    {String(item.instrument_key)}
                  </span>
                  <span
                    className="font-legal-mono font-bold px-2 py-0.5 rounded"
                    style={{ backgroundColor: "var(--accent-sage-soft)", color: "var(--accent-sage)" }}
                  >
                    {String(item.cited_by_count)} mevzuattan atıf
                  </span>
                </div>
                <div className="font-editorial font-semibold text-base leading-snug" style={{ color: "var(--ink-primary)" }}>
                  {String(item.title)}
                </div>
              </div>
              <div className="mt-3 text-xs font-legal-mono" style={{ color: "var(--ink-muted)" }}>
                Toplam {String(item.total_mentions)} çapraz referans
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Citation Edges Matrix */}
      <section>
        <h2 className="font-editorial text-2xl font-bold mb-4 flex items-center gap-2" style={{ color: "var(--ink-primary)" }}>
          <GitBranch className="w-5 h-5" style={{ color: "var(--accent-navy)" }} />
          Doğrudan Mevzuat Bağlantıları (İlk {edges.length})
        </h2>
        <div
          className="rounded-2xl border overflow-x-auto"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <table className="w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink-secondary)" }}>
                <th className="text-left px-4 py-3 font-semibold">Kaynak Mevzuat</th>
                <th className="text-center px-3 py-3 font-semibold">Bağ Türü</th>
                <th className="text-left px-4 py-3 font-semibold">Atıf Yapılan Hedef</th>
                <th className="text-right px-4 py-3 font-semibold">Atıf Sayısı</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
              {edges.map((e, idx) => (
                <tr key={idx} className="hover:bg-black/[0.02]">
                  <td className="px-4 py-3">
                    <Link href={`/mevzuat/${String(e.source_slug)}`} className="font-medium hover:underline" style={{ color: "var(--accent-navy)" }}>
                      {String(e.source_title)}
                    </Link>
                    <div className="font-legal-mono text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {String(e.source_key)}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className="inline-flex items-center gap-1 font-legal-mono text-[11px] px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor:
                          e.citation_origin === "ENABLING_CLAUSE"
                            ? "var(--accent-sage-soft)"
                            : e.citation_origin === "MARGINAL_GUTTER"
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-subtle)",
                        color:
                          e.citation_origin === "ENABLING_CLAUSE"
                            ? "var(--accent-sage)"
                            : e.citation_origin === "MARGINAL_GUTTER"
                            ? "var(--accent-amber)"
                            : "var(--ink-secondary)",
                      }}
                    >
                      {e.citation_origin === "ENABLING_CLAUSE"
                        ? "Dayanak"
                        : e.citation_origin === "MARGINAL_GUTTER"
                        ? "Kenar Notu"
                        : "Metin İçi"}
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/mevzuat/${String(e.target_slug)}`} className="font-medium hover:underline" style={{ color: "var(--accent-sage)" }}>
                      {String(e.target_title)}
                    </Link>
                    <div className="font-legal-mono text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {String(e.target_key)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-legal-mono font-bold" style={{ color: "var(--ink-primary)" }}>
                    {String(e.weight)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
