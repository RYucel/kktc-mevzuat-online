import { Suspense } from "react";
import { SearchPageClient } from "@/components/SearchPageClient";

export const dynamic = "force-static";

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 text-sm" style={{ color: "var(--ink-muted)" }}>
          Arama motoru yükleniyor...
        </div>
      }
    >
      <SearchPageClient />
    </Suspense>
  );
}
