import { notFound } from "next/navigation";
import { getArchivedVersions, getInstrumentDetail, listInstruments } from "@/lib/db";
import { LegislationReader } from "@/components/reader/LegislationReader";

export const dynamic = "force-static";

export function generateStaticParams() {
  const { items } = listInstruments({ limit: 5000 });
  return items.map((inst) => ({ slug: inst.slug }));
}

export async function generateMetadata(context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const data = getInstrumentDetail(slug);
  if (!data) return { title: "Mevzuat Bulunamadı | KKTC Mevzuat Online" };
  return {
    title: `${data.instrument.title} (${data.instrument.instrument_key}) | KKTC Mevzuat Online`,
    description: `${data.instrument.title} — ${data.articles.length} madde, kenar başlıkları, değişiklik kronolojisi ve atıf ağıyla aranabilir HTML metni.`,
  };
}

export default async function InstrumentPage(context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const data = getInstrumentDetail(slug);
  if (!data) {
    notFound();
  }

  return (
    <LegislationReader
      instrument={data.instrument}
      divisions={data.divisions}
      articles={data.articles}
      definedTerms={data.definedTerms}
      outgoingCitations={data.outgoingCitations}
      incomingCitations={data.incomingCitations}
      archivedVersions={getArchivedVersions(data.instrument.slug)}
    />
  );
}
