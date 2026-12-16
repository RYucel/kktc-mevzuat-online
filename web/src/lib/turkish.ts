/**
 * Turkish legal text normalization, direct legal citation query parser,
 * and KKTC citizen-to-legal terminology synonym expansion.
 */

export function trLower(str: string): string {
  return str
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase();
}

export function trNormalize(str: string): string {
  return trLower(str)
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/â/g, "a")
    .replace(/î/g, "i")
    .replace(/û/g, "u")
    .replace(/[^a-z0-9/.\-\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface DirectCitationIntent {
  instrumentKey?: string;
  lawNumber?: string;
  fasilNumber?: number;
  isAnayasa?: boolean;
  aeNumber?: string;
  articleNumber?: string; // e.g. "8", "20A"
  articleAnchor?: string; // e.g. "madde-20A"
}

/**
 * Parse fast lawyer citation queries such as:
 * - "25/1993 m.8" / "25/1993 madde 20A" / "25/1993"
 * - "Fasıl 100 m.5" / "Bölüm 100" / "Fasıl 154"
 * - "Anayasa 159" / "Anayasa m.15"
 * - "A.E. 290/2014"
 */
export function parseDirectCitationQuery(rawQuery: string): DirectCitationIntent | null {
  const q = rawQuery.trim();
  if (!q) return null;

  // Extract trailing article specifier: m.20A, mad.8, madde 15, md. 7
  let articleNumber: string | undefined;
  let cleaned = q;
  const artMatch = q.match(/(?:\b(?:madde|mad|md|m)\.?\s*)(\d{1,4}[A-ZÇĞİÖŞÜ]?)\b/i);
  if (artMatch) {
    articleNumber = artMatch[1].toUpperCase();
    cleaned = q.replace(artMatch[0], " ").trim();
  }

  // 1. Law number: 25/1993
  const lawMatch = cleaned.match(/\b(\d{1,3})\s*\/\s*(\d{4})\b/);
  if (lawMatch && !/A\.?\s*E\.?/i.test(cleaned)) {
    const num = `${parseInt(lawMatch[1], 10)}/${lawMatch[2]}`;
    return {
      instrumentKey: `YASA:${num}`,
      lawNumber: num,
      articleNumber,
      articleAnchor: articleNumber ? `madde-${articleNumber}` : undefined,
    };
  }

  // 2. Fasıl / Bölüm: Fasıl 100, Bölüm 154
  const fasilMatch = cleaned.match(/\b(?:fas[ıi]l|b[öo]l[üu]m|cap\.?)\s*(\d{1,3})\b/i);
  if (fasilMatch) {
    const fNo = parseInt(fasilMatch[1], 10);
    return {
      instrumentKey: `FASIL:${fNo}`,
      fasilNumber: fNo,
      articleNumber,
      articleAnchor: articleNumber ? `madde-${articleNumber}` : undefined,
    };
  }

  // 3. Constitution: Anayasa 159 or Anayasa m.15
  if (/^\s*(?:kktc\s+)?anayasa(?:s[ıi])?(?:\s+\d{1,3})?\s*$/i.test(cleaned)) {
    const bareNum = cleaned.match(/\b(\d{1,3})\b/);
    const aNum = articleNumber || bareNum?.[1];
    return {
      instrumentKey: "ANAYASA:KKTC-1985",
      isAnayasa: true,
      articleNumber: aNum,
      articleAnchor: aNum ? `madde-${aNum}` : undefined,
    };
  }

  // 4. Amme Enstrümanı: A.E. 290/2014
  const aeMatch = cleaned.match(/A\.?\s*E\.?\s*(\d{1,4})\s*\/\s*(\d{2,4})/i);
  if (aeMatch) {
    let yr = parseInt(aeMatch[2], 10);
    if (yr < 100) yr = yr < 50 ? 2000 + yr : 1900 + yr;
    return {
      aeNumber: `AE:${parseInt(aeMatch[1], 10)}/${yr}`,
      articleNumber,
      articleAnchor: articleNumber ? `madde-${articleNumber}` : undefined,
    };
  }

  return null;
}

/**
 * KKTC Citizen-to-Legal Synonym Dictionary:
 * Maps everyday Turkish expressions to official TRNC statutory terminology.
 */
export const CITIZEN_SYNONYMS: Array<{
  trigger: string[];
  expansion: string[];
  label: string;
}> = [
  {
    trigger: ["vatandaslik", "vatandas", "kimlik"],
    expansion: ["yurttaslik", "yurttas"],
    label: "Vatandaşlık → Yurttaşlık Yasası (25/1993)",
  },
  {
    trigger: ["oturma izni", "oturum", "goc", "ikamet"],
    expansion: ["muhaceret", "ikamet", "vize"],
    label: "Oturma İzni → İkamet İzinleri ve Vizeler / Muhaceret",
  },
  {
    trigger: ["evlilikle", "evlenme", "evlenerek"],
    expansion: ["evlenme", "yurttaslik", "evlenen"],
    label: "Evlilikle Yurttaşlık → 25/1993 m.7",
  },
  {
    trigger: ["iyi hal", "ceza indirimi", "erken tahliye", "sartli tahliye"],
    expansion: ["muterakki", "bagislama", "tahliye"],
    label: "İyi Hal İndirimi → Müterakki Bağışlama (Cezaevi Tüzüğü)",
  },
  {
    trigger: ["ehliyet", "surucu belgesi", "trafik"],
    expansion: ["surus ehliyeti", "motorlu araclar", "yol"],
    label: "Ehliyet → Sürüş Ehliyeti / Motorlu Araçlar",
  },
  {
    trigger: ["borctan hapis", "icra hapsi", "nafaka hapsi"],
    expansion: ["hukumlu borclu", "iase", "ibate"],
    label: "Borçtan Hapis → Hükümlü Borçlular",
  },
  {
    trigger: ["miras", "veraset"],
    expansion: ["tereke", "vasiyetname", "miras"],
    label: "Miras → Tereke / Vasiyetnameler",
  },
  {
    trigger: ["is kazasi", "is guvenligi", "isci sagligi"],
    expansion: ["is sagligi", "guvenligi"],
    label: "İş Kazası → İş Sağlığı ve Güvenliği Yasası (35/2008)",
  },
  {
    trigger: ["calisma izni", "yabanci isci"],
    expansion: ["yabancilarin calisma izinleri", "istihdam"],
    label: "Çalışma İzni → Yabancıların Çalışma İzinleri Tüzüğü",
  },
  {
    trigger: ["sirket", "limited", "ticaret"],
    expansion: ["sirketler", "fasil 113", "ortaklik"],
    label: "Şirketler → Şirketler Yasası (Fasıl 113)",
  },
];

export function expandCitizenQuery(rawQuery: string): {
  ftsQuery: string;
  matchedHints: string[];
  expandedTerms: string[];
} {
  const norm = trNormalize(rawQuery);
  const baseWords = norm.split(" ").filter((w) => w.length >= 2);
  const matchedHints: string[] = [];
  const extraOrGroups: string[][] = [];
  const expandedTerms: string[] = [];

  for (const syn of CITIZEN_SYNONYMS) {
    if (syn.trigger.some((t) => norm.includes(t))) {
      matchedHints.push(syn.label);
      const flatExp = syn.expansion.flatMap((e) => e.split(" ")).filter((w) => w.length >= 2);
      expandedTerms.push(...flatExp);
      extraOrGroups.push(flatExp);
    }
  }

  if (baseWords.length === 0) {
    return { ftsQuery: "", matchedHints: [], expandedTerms: [] };
  }

  // Build safe FTS5 query: wrap each token with prefix '*' for Turkish suffix matching!
  const sanitize = (w: string) => w.replace(/[^a-z0-9]/g, "");
  const primaryGroup = baseWords
    .map(sanitize)
    .filter((w) => w.length >= 2)
    .map((w) => `${w}*`)
    .join(" AND ");

  if (extraOrGroups.length === 0) {
    return { ftsQuery: primaryGroup, matchedHints, expandedTerms };
  }

  // Combine user words OR synonym-swapped query so BOTH exact matches and KKTC legal terms rank high
  const synonymParts = extraOrGroups
    .map((grp) =>
      grp
        .map(sanitize)
        .filter((w) => w.length >= 2)
        .map((w) => `${w}*`)
        .join(" OR ")
    )
    .filter(Boolean);

  const combined = primaryGroup
    ? `(${primaryGroup}) OR (${synonymParts.join(" OR ")})`
    : synonymParts.join(" OR ");

  return { ftsQuery: combined, matchedHints, expandedTerms };
}

export const CATEGORY_LABELS: Record<string, string> = {
  ANAYASA: "Anayasa",
  YASA: "Yasalar",
  FASIL: "Fasıllar (Bölüm Yasaları)",
  TUZUK: "Tüzükler",
  YONETMELIK: "Yönetmelikler",
  EMIRNAME: "Emirnameler",
  KARARNAME: "Kararnameler",
  ULUSLARARASI_ANDLASMA: "Uluslararası Andlaşmalar",
};
