import { listInstruments } from "@/lib/db";
import { CategoryDirectoryClient } from "@/components/CategoryDirectoryClient";

export const dynamic = "force-static";

const CATEGORIES = [
  "ALL",
  "ANAYASA",
  "YASA",
  "FASIL",
  "TUZUK",
  "YONETMELIK",
  "EMIRNAME",
  "KARARNAME",
  "ULUSLARARASI_ANDLASMA",
];

export function generateStaticParams() {
  return CATEGORIES.map((kategori) => ({ kategori }));
}

export default async function CategoryDirectoryPage(context: {
  params: Promise<{ kategori: string }>;
}) {
  const { kategori } = await context.params;
  const activeCat = kategori.toUpperCase();
  const { items } = listInstruments({
    category: activeCat,
    limit: 5000,
  });

  return <CategoryDirectoryClient activeCat={activeCat} items={items} />;
}
