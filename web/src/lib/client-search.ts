"use client";

import {
  CITIZEN_SYNONYMS,
  parseDirectCitationQuery,
  trNormalize,
} from "./turkish";

export interface StaticInstrumentItem {
  i: number;
  k: string; // instrument_key
  s: string; // slug
  c: string; // category
  ln: string | null; // law_number
  fn: number | null; // fasil_number
  y: number | null; // year
  t: string; // title
  tn: string; // title_normalized
  st: string | null; // short_title
  d: string | null; // last_amended_date
  ac: number; // article_count
  pc: number; // page_count
  cf: number; // parse_confidence
  u: string | null; // source_url
}

// Tuple: [instIdx, anchorId, numberRaw, marginalTitle, excerptText, normSearchText, isRepealed, pageStart]
type ArticleTuple = [number, string, string, string, string, string, number, number];

interface InstrumentsBundle {
  items: StaticInstrumentItem[];
  aeMap: Record<string, number>;
}

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

let _instPromise: Promise<InstrumentsBundle> | null = null;
let _artPromise: Promise<ArticleTuple[]> | null = null;

export function loadInstrumentsIndex(): Promise<InstrumentsBundle> {
  if (!_instPromise) {
    _instPromise = fetch(`${BASE_PATH}/data/instruments.json`).then((r) => {
      if (!r.ok) throw new Error("Mevzuat indeksi yüklenemedi");
      return r.json() as Promise<InstrumentsBundle>;
    });
  }
  return _instPromise;
}

export function loadArticlesIndex(): Promise<ArticleTuple[]> {
  if (!_artPromise) {
    _artPromise = fetch(`${BASE_PATH}/data/articles-index.json`).then((r) => {
      if (!r.ok) throw new Error("Madde arama indeksi yüklenemedi");
      return r.json() as Promise<ArticleTuple[]>;
    });
  }
  return _artPromise;
}

export interface ClientSearchResult {
  query: string;
  directJump: {
    instrument: StaticInstrumentItem;
    articleAnchor?: string;
    articleNumber?: string;
    articleTitle?: string | null;
    articleSnippet?: string;
  } | null;
  citizenHints: string[];
  instruments: StaticInstrumentItem[];
  articles: Array<{
    article_id: string;
    anchor_id: string;
    number_raw: string;
    marginal_title: string | null;
    snippet: string;
    is_repealed: boolean;
    instrument_slug: string;
    instrument_title: string;
    instrument_key: string;
    category: string;
    source_page_start: number;
  }>;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function highlightExcerpt(excerpt: string, tokens: string[]): string {
  let out = escapeHtml(excerpt);
  const uniq = Array.from(new Set(tokens.filter((t) => t.length >= 3))).slice(0, 6);
  for (const tok of uniq) {
    // Build Turkish diacritic-aware regex for clean highlighting
    const pattern = tok
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/c/gi, "[cçCÇ]")
      .replace(/g/gi, "[gğGĞ]")
      .replace(/i/gi, "[iıİI]")
      .replace(/o/gi, "[oöOÖ]")
      .replace(/s/gi, "[sşSŞ]")
      .replace(/u/gi, "[uüUÜ]");
    try {
      out = out.replace(new RegExp(`(${pattern}[A-Za-zÇĞİÖŞÜçğıöşü]*)`, "gi"), "<mark>$1</mark>");
    } catch {
      // ignore regex edge case
    }
  }
  return out;
}

export async function clientSearch(
  rawQuery: string,
  options?: { category?: string; includeRepealed?: boolean; limit?: number }
): Promise<ClientSearchResult> {
  const q = rawQuery.trim();
  const limit = options?.limit ?? 30;
  const catFilter = options?.category && options.category !== "ALL" ? options.category.toUpperCase() : null;
  const includeRepealed = Boolean(options?.includeRepealed);

  if (!q) {
    return { query: "", directJump: null, citizenHints: [], instruments: [], articles: [] };
  }

  const [instBundle, artIndex] = await Promise.all([loadInstrumentsIndex(), loadArticlesIndex()]);
  const { items: allInstruments, aeMap } = instBundle;

  // Layer 1: Direct Legal Citation Jump
  let directJump: ClientSearchResult["directJump"] = null;
  const intent = parseDirectCitationQuery(q);
  if (intent) {
    let foundInst: StaticInstrumentItem | undefined;
    if (intent.instrumentKey) {
      foundInst = allInstruments.find((x) => x.k === intent.instrumentKey);
    } else if (intent.aeNumber && aeMap[intent.aeNumber] !== undefined) {
      foundInst = allInstruments[aeMap[intent.aeNumber]];
    }
    if (foundInst) {
      let resolvedAnchor = intent.articleAnchor;
      let artTitle: string | null = null;
      let artSnippet: string | undefined;
      if (intent.articleNumber) {
        const targetUpper = intent.articleNumber.toUpperCase();
        const matchArt = artIndex.find(
          (a) =>
            a[0] === foundInst!.i &&
            (a[1].toUpperCase() === `MADDE-${targetUpper}` || a[2].toUpperCase() === targetUpper)
        );
        if (matchArt) {
          resolvedAnchor = matchArt[1];
          artTitle = matchArt[3] || null;
          artSnippet = matchArt[4].slice(0, 260);
        }
      }
      directJump = {
        instrument: foundInst,
        articleAnchor: resolvedAnchor,
        articleNumber: intent.articleNumber,
        articleTitle: artTitle,
        articleSnippet: artSnippet,
      };
    }
  }

  // Layer 2 & 3: Citizen Synonym Expansion + Ranked Matching
  const norm = trNormalize(q);
  const baseWords = norm.split(" ").filter((w) => w.length >= 2);
  const citizenHints: string[] = [];
  const expandedTokens: string[] = [];

  for (const syn of CITIZEN_SYNONYMS) {
    if (syn.trigger.some((t) => norm.includes(t))) {
      citizenHints.push(syn.label);
      for (const exp of syn.expansion) {
        for (const w of exp.split(" ")) {
          if (w.length >= 2 && !expandedTokens.includes(w)) expandedTokens.push(w);
        }
      }
    }
  }

  const allTokens = Array.from(new Set([...baseWords, ...expandedTokens]));

  // Score Instruments
  const scoredInst: Array<{ item: StaticInstrumentItem; score: number }> = [];
  for (const inst of allInstruments) {
    if (catFilter && inst.c !== catFilter) continue;
    const hay = `${inst.k.toLowerCase()} ${inst.tn} ${trNormalize(inst.st || "")}`;
    let score = 0;
    if (norm.length >= 3 && hay.includes(norm)) score += 40;
    let baseHits = 0;
    for (const w of baseWords) {
      if (hay.includes(w)) {
        score += 12;
        baseHits++;
      }
    }
    if (baseWords.length > 1 && baseHits === baseWords.length) score += 20;
    for (const w of expandedTokens) {
      if (hay.includes(w)) score += 9;
    }
    if (score > 0) scoredInst.push({ item: inst, score });
  }
  scoredInst.sort((a, b) => b.score - a.score);
  const matchedInstruments = scoredInst.slice(0, 10).map((x) => x.item);

  // Score Articles
  const scoredArts: Array<{ tup: ArticleTuple; inst: StaticInstrumentItem; score: number }> = [];
  for (let i = 0; i < artIndex.length; i++) {
    const tup = artIndex[i];
    if (!includeRepealed && tup[6] === 1) continue;
    const inst = allInstruments[tup[0]];
    if (!inst) continue;
    if (catFilter && inst.c !== catFilter) continue;

    const searchBlob = tup[5]; // "marginal_norm | plain_norm"
    const sepIdx = searchBlob.indexOf(" | ");
    const mNorm = sepIdx >= 0 ? searchBlob.slice(0, sepIdx) : "";
    let score = 0;
    let baseHits = 0;

    if (norm.length >= 4 && searchBlob.includes(norm)) score += 35;

    for (const w of baseWords) {
      if (mNorm && mNorm.includes(w)) {
        score += 18;
        baseHits++;
      } else if (searchBlob.includes(w)) {
        score += 7;
        baseHits++;
      }
    }

    if (baseWords.length > 1 && baseHits === baseWords.length) {
      score += 22;
    }

    if (expandedTokens.length > 0) {
      let expHits = 0;
      for (const w of expandedTokens) {
        if (mNorm && mNorm.includes(w)) {
          score += 14;
          expHits++;
        } else if (searchBlob.includes(w)) {
          score += 6;
          expHits++;
        }
      }
      if (expHits >= 2) score += 16;
    }

    if (score > 0) {
      // Slight boost if instrument title also matches
      if (inst.tn.includes(baseWords[0] || "")) score += 4;
      scoredArts.push({ tup, inst, score });
    }
  }

  scoredArts.sort((a, b) => b.score - a.score);
  const matchedArticles = scoredArts.slice(0, limit).map(({ tup, inst }) => ({
    article_id: `${inst.i}-${tup[1]}`,
    anchor_id: tup[1],
    number_raw: tup[2],
    marginal_title: tup[3] || null,
    snippet: highlightExcerpt(tup[4], allTokens),
    is_repealed: tup[6] === 1,
    instrument_slug: inst.s,
    instrument_title: inst.t,
    instrument_key: inst.k,
    category: inst.c,
    source_page_start: tup[7],
  }));

  return {
    query: q,
    directJump,
    citizenHints,
    instruments: matchedInstruments,
    articles: matchedArticles,
  };
}

export async function clientArticlePreview(keyOrSlug: string, anchorId?: string) {
  const [instBundle, artIndex] = await Promise.all([loadInstrumentsIndex(), loadArticlesIndex()]);
  const inst = instBundle.items.find((x) => x.k === keyOrSlug || x.s === keyOrSlug);
  if (!inst) return null;

  let art = anchorId
    ? artIndex.find((a) => a[0] === inst.i && a[1] === anchorId)
    : undefined;
  if (!art) {
    art = artIndex.find((a) => a[0] === inst.i);
  }

  return {
    found: true,
    instrument: {
      instrument_key: inst.k,
      slug: inst.s,
      title: inst.t,
      category: inst.c,
      last_amended_date: inst.d,
    },
    article: art
      ? {
          anchor_id: art[1],
          number_raw: art[2],
          marginal_title: art[3] || null,
          plain_text: art[4],
          is_repealed: art[6] === 1,
          source_page_start: art[7],
        }
      : null,
  };
}
