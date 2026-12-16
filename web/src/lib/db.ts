import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  expandCitizenQuery,
  parseDirectCitationQuery,
  trNormalize,
} from "./turkish";

export interface InstrumentSummary {
  id: string;
  instrument_key: string;
  slug: string;
  category: string;
  law_number: string | null;
  fasil_number: number | null;
  year: number | null;
  title: string;
  short_title: string | null;
  status: string;
  enacting_authority: string | null;
  enabling_clause_text: string | null;
  enabling_article_ref: string | null;
  consolidated_summary: string | null;
  last_amended_date: string | null;
  source_url: string | null;
  source_file_path: string | null;
  source_format: string;
  layout_archetype: string | null;
  page_count: number;
  article_count: number;
  parse_confidence: number;
  parse_warnings: string[];
  amendment_history: Array<{
    instrument_ref: string;
    label: string;
    resmi_gazete_date?: string | null;
    resmi_gazete_no?: string | null;
  }>;
}

export interface MarginalAnnotationRow {
  id: string;
  article_id: string;
  clause_path: string | null;
  annotation_type: string;
  raw_text: string;
  amending_instrument_ref: string | null;
  amending_clause_ref: string | null;
  target_instrument_key: string | null;
  target_instrument_id: string | null;
  target_slug?: string | null;
  target_title?: string | null;
  resmi_gazete_date: string | null;
  resmi_gazete_no: string | null;
  editorial_footnote: string | null;
  source_page: number | null;
}

export interface ClauseNodeDTO {
  node_type: string;
  label?: string | null;
  path: string;
  text: string;
  defined_term?: string | null;
  table_rows?: string[][] | null;
  marginal_annotations?: Array<{
    annotation_type: string;
    raw_text: string;
    clause_path?: string | null;
    amending_instrument_ref?: string | null;
    amending_clause_ref?: string | null;
    target_instrument_key?: string | null;
    editorial_footnote?: string | null;
  }>;
  children?: ClauseNodeDTO[];
  source_page?: number | null;
}

export interface ArticleRow {
  id: string;
  instrument_id: string;
  division_id_key: string | null;
  anchor_id: string;
  article_type: string;
  scoped_amendment_law: string | null;
  scoped_amendment_rg_date: string | null;
  number_raw: string;
  number_int: number;
  number_suffix: string;
  order_index: number;
  marginal_title: string | null;
  is_repealed: boolean;
  repealed_by_raw: string | null;
  clauses: ClauseNodeDTO[];
  html_content: string;
  plain_text: string;
  source_page_start: number;
  source_page_end: number;
  marginal_annotations: MarginalAnnotationRow[];
}

export interface DivisionRow {
  id: string;
  id_key: string;
  parent_id_key: string | null;
  division_type: string;
  number_label: string | null;
  title: string;
  order_index: number;
}

export interface DefinedTermRow {
  id: string;
  term: string;
  term_normalized: string;
  definition_text: string;
  amended_by_raw: string | null;
  source_page: number | null;
}

export interface CitationLinkRow {
  id: string;
  citation_origin: string;
  citation_scope: string;
  raw_match: string;
  source_article_anchor: string | null;
  target_instrument_key: string | null;
  target_title_hint: string | null;
  target_article_anchor: string | null;
  other_instrument_id: string | null;
  other_slug: string | null;
  other_title: string | null;
  other_category: string | null;
  other_key: string | null;
}

export function resolveDbPath(): string {
  const candidates = [
    process.env.MEVZUAT_DB_PATH,
    path.resolve(process.cwd(), "../data/mevzuat.db"),
    path.resolve(process.cwd(), "data/mevzuat.db"),
  ].filter(Boolean) as string[];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0] || path.resolve(process.cwd(), "../data/mevzuat.db");
}

let _db: DatabaseSync | null = null;
let _dbPathLoaded: string | null = null;

export function getDb(): DatabaseSync {
  const dbPath = resolveDbPath();
  if (_db && _dbPathLoaded === dbPath) {
    return _db;
  }
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Mevzuat veritabanı bulunamadı: ${dbPath}`);
  }
  _db = new DatabaseSync(dbPath, { readOnly: true });
  _dbPathLoaded = dbPath;
  return _db;
}

/** Force reconnect after an admin upload writes a new document via Python CLI. */
export function resetDbConnection() {
  if (_db) {
    try {
      _db.close();
    } catch {
      // ignore
    }
    _db = null;
    _dbPathLoaded = null;
  }
}

function mapInstrument(row: Record<string, unknown>): InstrumentSummary {
  return {
    id: String(row.id),
    instrument_key: String(row.instrument_key),
    slug: String(row.slug),
    category: String(row.category),
    law_number: row.law_number ? String(row.law_number) : null,
    fasil_number: row.fasil_number !== null && row.fasil_number !== undefined ? Number(row.fasil_number) : null,
    year: row.year !== null && row.year !== undefined ? Number(row.year) : null,
    title: String(row.title),
    short_title: row.short_title ? String(row.short_title) : null,
    status: String(row.status || "ACTIVE"),
    enacting_authority: row.enacting_authority ? String(row.enacting_authority) : null,
    enabling_clause_text: row.enabling_clause_text ? String(row.enabling_clause_text) : null,
    enabling_article_ref: row.enabling_article_ref ? String(row.enabling_article_ref) : null,
    consolidated_summary: row.consolidated_summary ? String(row.consolidated_summary) : null,
    last_amended_date: row.last_amended_date ? String(row.last_amended_date) : null,
    source_url: row.source_url ? String(row.source_url) : null,
    source_file_path: row.source_file_path ? String(row.source_file_path) : null,
    source_format: String(row.source_format || "PDF"),
    layout_archetype: row.layout_archetype ? String(row.layout_archetype) : null,
    page_count: Number(row.page_count || 0),
    article_count: Number(row.article_count || 0),
    parse_confidence: Number(row.parse_confidence || 1),
    parse_warnings: safeJsonParse<string[]>(row.parse_warnings_json, []),
    amendment_history: safeJsonParse(row.amendment_history_json, []),
  };
}

function safeJsonParse<T>(val: unknown, fallback: T): T {
  if (typeof val !== "string" || !val) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

/** Convert Node 22 node:sqlite null-prototype rows into plain objects for React 19 RSC serialization. */
function plainRows<T>(rows: unknown[]): T[] {
  return rows.map((r) => ({ ...(r as Record<string, unknown>) })) as T[];
}

export function getCorpusStats() {
  const db = getDb();
  const byCategory = plainRows<{ category: string; count: number }>(
    db
      .prepare("SELECT category, COUNT(*) as count FROM instruments GROUP BY category ORDER BY count DESC")
      .all()
  );

  const rawTotals = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM instruments) as instruments,
        (SELECT COUNT(*) FROM articles) as articles,
        (SELECT COUNT(*) FROM marginal_annotations) as marginal_annotations,
        (SELECT COUNT(*) FROM citations) as citations,
        (SELECT COUNT(*) FROM citations WHERE target_instrument_id IS NOT NULL AND citation_scope='EXTERNAL') as linked_citations,
        (SELECT COUNT(*) FROM defined_terms) as defined_terms`
    )
    .get() as Record<string, number>;
  const totals = { ...rawTotals };

  const recentRows = db
    .prepare(
      `SELECT * FROM instruments
       WHERE last_amended_date IS NOT NULL
       ORDER BY last_amended_date DESC, article_count DESC
       LIMIT 8`
    )
    .all() as Record<string, unknown>[];

  const featuredRows = db
    .prepare(
      `SELECT * FROM instruments
       WHERE instrument_key IN ('ANAYASA:KKTC-1985', 'YASA:25/1993', 'YASA:51/1995', 'TUZUK:cezaevi-tuzugu', 'FASIL:100')
       ORDER BY CASE category WHEN 'ANAYASA' THEN 1 WHEN 'YASA' THEN 2 WHEN 'FASIL' THEN 3 ELSE 4 END`
    )
    .all() as Record<string, unknown>[];

  return {
    totals,
    byCategory,
    recent: recentRows.map(mapInstrument),
    featured: featuredRows.map(mapInstrument),
  };
}

export function listInstruments(params: {
  category?: string;
  q?: string;
  letter?: string;
  limit?: number;
  offset?: number;
}) {
  const db = getDb();
  const where: string[] = [];
  const binds: (string | number)[] = [];

  if (params.category && params.category !== "ALL") {
    where.push("category = ?");
    binds.push(params.category.toUpperCase());
  }
  if (params.q && params.q.trim()) {
    const norm = trNormalize(params.q);
    where.push("(title_normalized LIKE ? OR instrument_key LIKE ? OR COALESCE(law_number, '') LIKE ?)");
    binds.push(`%${norm}%`, `%${params.q.trim().toUpperCase()}%`, `%${params.q.trim()}%`);
  }
  if (params.letter && params.letter.length === 1) {
    where.push("title_normalized LIKE ?");
    binds.push(`${trNormalize(params.letter)}%`);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = db.prepare(`SELECT COUNT(*) as c FROM instruments ${whereSql}`).get(...binds) as { c: number };
  const rows = db
    .prepare(
      `SELECT * FROM instruments ${whereSql}
       ORDER BY
         CASE category WHEN 'ANAYASA' THEN 1 WHEN 'YASA' THEN 2 WHEN 'FASIL' THEN 3 WHEN 'TUZUK' THEN 4 ELSE 5 END,
         COALESCE(fasil_number, 999999) ASC,
         COALESCE(year, 0) DESC,
         title ASC
       LIMIT ? OFFSET ?`
    )
    .all(...binds, params.limit ?? 100, params.offset ?? 0) as Record<string, unknown>[];

  return {
    total: Number(totalRow?.c || 0),
    items: rows.map(mapInstrument),
  };
}

export interface SearchResultBundle {
  query: string;
  directJump: {
    instrument: InstrumentSummary;
    articleAnchor?: string;
    articleNumber?: string;
    articleTitle?: string | null;
    articleSnippet?: string;
  } | null;
  citizenHints: string[];
  instruments: InstrumentSummary[];
  articles: Array<{
    article_id: string;
    anchor_id: string;
    number_raw: string;
    marginal_title: string | null;
    snippet: string;
    is_repealed: boolean;
    instrument_id: string;
    instrument_slug: string;
    instrument_title: string;
    instrument_key: string;
    category: string;
    source_page_start: number;
  }>;
}

export function searchLegislation(
  rawQuery: string,
  options?: { category?: string; includeRepealed?: boolean; limit?: number }
): SearchResultBundle {
  const db = getDb();
  const q = rawQuery.trim();
  const limit = options?.limit ?? 30;
  if (!q) {
    return { query: "", directJump: null, citizenHints: [], instruments: [], articles: [] };
  }

  // Layer 1: Direct Legal Citation Jump ("25/1993 m.8", "Fasıl 100", "Anayasa 159", "A.E. 290/2014")
  let directJump: SearchResultBundle["directJump"] = null;
  const intent = parseDirectCitationQuery(q);
  if (intent) {
    let instRow: Record<string, unknown> | undefined;
    if (intent.instrumentKey) {
      instRow = db
        .prepare("SELECT * FROM instruments WHERE instrument_key = ?")
        .get(intent.instrumentKey) as Record<string, unknown> | undefined;
    } else if (intent.aeNumber) {
      instRow = db
        .prepare(
          `SELECT i.* FROM instruments i
           JOIN marginal_annotations m ON m.instrument_id = i.id
           WHERE m.amending_instrument_ref = ?
           LIMIT 1`
        )
        .get(intent.aeNumber) as Record<string, unknown> | undefined;
    }
    if (instRow) {
      const inst = mapInstrument(instRow);
      let artTitle: string | null = null;
      let artSnippet: string | undefined;
      let resolvedAnchor = intent.articleAnchor;
      if (intent.articleNumber) {
        const art = db
          .prepare(
            `SELECT anchor_id, marginal_title, plain_text FROM articles
             WHERE instrument_id = ? AND (anchor_id = ? OR UPPER(number_raw) = ?)
             LIMIT 1`
          )
          .get(inst.id, `madde-${intent.articleNumber}`, intent.articleNumber) as
          | { anchor_id: string; marginal_title: string | null; plain_text: string }
          | undefined;
        if (art) {
          resolvedAnchor = art.anchor_id;
          artTitle = art.marginal_title;
          artSnippet = art.plain_text.slice(0, 260);
        }
      }
      directJump = {
        instrument: inst,
        articleAnchor: resolvedAnchor,
        articleNumber: intent.articleNumber,
        articleTitle: artTitle,
        articleSnippet: artSnippet,
      };
    }
  }

  // Layer 2 & 3: FTS5 with Citizen Synonym Expansion + Turkish Normalization
  const { ftsQuery, matchedHints } = expandCitizenQuery(q);
  const norm = trNormalize(q);

  let matchedInstruments: InstrumentSummary[] = [];
  if (ftsQuery) {
    try {
      const catFilter = options?.category && options.category !== "ALL" ? options.category.toUpperCase() : null;
      const catClause = catFilter ? "AND i.category = ?" : "";
      const binds: (string | number)[] = [ftsQuery];
      if (catFilter) binds.push(catFilter);
      binds.push(10);

      const instRows = db
        .prepare(
          `SELECT i.* FROM instruments_fts f
           JOIN instruments i ON i.id = f.instrument_id
           WHERE instruments_fts MATCH ? ${catClause}
           ORDER BY bm25(instruments_fts, 1.0, 8.0, 12.0, 10.0, 4.0)
           LIMIT ?`
        )
        .all(...binds) as Record<string, unknown>[];
      matchedInstruments = instRows.map(mapInstrument);
    } catch {
      // Fallback LIKE search if user entered special FTS syntax characters
      const instRows = db
        .prepare("SELECT * FROM instruments WHERE title_normalized LIKE ? OR instrument_key LIKE ? LIMIT 10")
        .all(`%${norm}%`, `%${q.toUpperCase()}%`) as Record<string, unknown>[];
      matchedInstruments = instRows.map(mapInstrument);
    }
  }

  let matchedArticles: SearchResultBundle["articles"] = [];
  if (ftsQuery) {
    try {
      const conds = ["articles_fts MATCH ?"];
      const binds: (string | number)[] = [ftsQuery];
      if (options?.category && options.category !== "ALL") {
        conds.push("i.category = ?");
        binds.push(options.category.toUpperCase());
      }
      if (!options?.includeRepealed) {
        conds.push("a.is_repealed = 0");
      }
      binds.push(limit);

      const artRows = db
        .prepare(
          `SELECT
             a.id as article_id,
             a.anchor_id,
             a.number_raw,
             a.marginal_title,
             a.is_repealed,
             a.source_page_start,
             i.id as instrument_id,
             i.slug as instrument_slug,
             i.title as instrument_title,
             i.instrument_key,
             i.category,
             snippet(articles_fts, 4, '<mark>', '</mark>', ' … ', 28) as snip_text,
             a.plain_text
           FROM articles_fts
           JOIN articles a ON a.id = articles_fts.article_id
           JOIN instruments i ON i.id = articles_fts.instrument_id
           WHERE ${conds.join(" AND ")}
           ORDER BY bm25(articles_fts, 1.0, 1.0, 4.0, 12.0, 3.0, 2.0)
           LIMIT ?`
        )
        .all(...binds) as Array<Record<string, unknown>>;

      matchedArticles = artRows.map((r) => ({
        article_id: String(r.article_id),
        anchor_id: String(r.anchor_id),
        number_raw: String(r.number_raw),
        marginal_title: r.marginal_title ? String(r.marginal_title) : null,
        snippet: String(r.snip_text || "").trim() || String(r.plain_text || "").slice(0, 220),
        is_repealed: Boolean(r.is_repealed),
        instrument_id: String(r.instrument_id),
        instrument_slug: String(r.instrument_slug),
        instrument_title: String(r.instrument_title),
        instrument_key: String(r.instrument_key),
        category: String(r.category),
        source_page_start: Number(r.source_page_start || 1),
      }));
    } catch {
      // Safe fallback LIKE query
      const artRows = db
        .prepare(
          `SELECT a.id as article_id, a.anchor_id, a.number_raw, a.marginal_title, a.is_repealed,
                  a.source_page_start, a.plain_text, i.id as instrument_id, i.slug as instrument_slug,
                  i.title as instrument_title, i.instrument_key, i.category
           FROM articles a
           JOIN instruments i ON i.id = a.instrument_id
           WHERE a.plain_text_normalized LIKE ? OR COALESCE(a.marginal_title_normalized, '') LIKE ?
           LIMIT ?`
        )
        .all(`%${norm}%`, `%${norm}%`, limit) as Array<Record<string, unknown>>;
      matchedArticles = artRows.map((r) => ({
        article_id: String(r.article_id),
        anchor_id: String(r.anchor_id),
        number_raw: String(r.number_raw),
        marginal_title: r.marginal_title ? String(r.marginal_title) : null,
        snippet: String(r.plain_text || "").slice(0, 220),
        is_repealed: Boolean(r.is_repealed),
        instrument_id: String(r.instrument_id),
        instrument_slug: String(r.instrument_slug),
        instrument_title: String(r.instrument_title),
        instrument_key: String(r.instrument_key),
        category: String(r.category),
        source_page_start: Number(r.source_page_start || 1),
      }));
    }
  }

  return {
    query: q,
    directJump,
    citizenHints: matchedHints,
    instruments: matchedInstruments,
    articles: matchedArticles,
  };
}

export function getInstrumentDetail(slug: string) {
  const db = getDb();
  const instRow = db.prepare("SELECT * FROM instruments WHERE slug = ?").get(slug) as
    | Record<string, unknown>
    | undefined;
  if (!instRow) return null;

  const instrument = mapInstrument(instRow);

  const divisions = plainRows<DivisionRow>(
    db
      .prepare("SELECT * FROM structural_divisions WHERE instrument_id = ? ORDER BY order_index ASC")
      .all(instrument.id)
  );

  const marginRows = plainRows<MarginalAnnotationRow>(
    db
      .prepare(
        `SELECT m.*, ti.slug as target_slug, ti.title as target_title
         FROM marginal_annotations m
         LEFT JOIN instruments ti ON ti.id = m.target_instrument_id
         WHERE m.instrument_id = ?`
      )
      .all(instrument.id)
  );

  const marginByArticle = new Map<string, MarginalAnnotationRow[]>();
  for (const m of marginRows) {
    const arr = marginByArticle.get(m.article_id) || [];
    arr.push(m);
    marginByArticle.set(m.article_id, arr);
  }

  const rawArticles = db
    .prepare("SELECT * FROM articles WHERE instrument_id = ? ORDER BY order_index ASC")
    .all(instrument.id) as Array<Record<string, unknown>>;

  const articles: ArticleRow[] = rawArticles.map((r) => ({
    id: String(r.id),
    instrument_id: String(r.instrument_id),
    division_id_key: r.division_id_key ? String(r.division_id_key) : null,
    anchor_id: String(r.anchor_id),
    article_type: String(r.article_type),
    scoped_amendment_law: r.scoped_amendment_law ? String(r.scoped_amendment_law) : null,
    scoped_amendment_rg_date: r.scoped_amendment_rg_date ? String(r.scoped_amendment_rg_date) : null,
    number_raw: String(r.number_raw),
    number_int: Number(r.number_int || 0),
    number_suffix: String(r.number_suffix || ""),
    order_index: Number(r.order_index || 0),
    marginal_title: r.marginal_title ? String(r.marginal_title) : null,
    is_repealed: Boolean(r.is_repealed),
    repealed_by_raw: r.repealed_by_raw ? String(r.repealed_by_raw) : null,
    clauses: safeJsonParse<ClauseNodeDTO[]>(r.clauses_json, []),
    html_content: String(r.html_content || ""),
    plain_text: String(r.plain_text || ""),
    source_page_start: Number(r.source_page_start || 1),
    source_page_end: Number(r.source_page_end || 1),
    marginal_annotations: marginByArticle.get(String(r.id)) || [],
  }));

  const definedTerms = plainRows<DefinedTermRow>(
    db
      .prepare("SELECT * FROM defined_terms WHERE instrument_id = ? ORDER BY LENGTH(term) DESC")
      .all(instrument.id)
  );

  // Outgoing external citations (deduplicated per target)
  const outgoingCitations = plainRows<CitationLinkRow>(
    db
      .prepare(
        `SELECT c.id, c.citation_origin, c.citation_scope, c.raw_match, c.source_article_anchor,
                c.target_instrument_key, c.target_title_hint, c.target_article_anchor,
                ti.id as other_instrument_id, ti.slug as other_slug, ti.title as other_title,
                ti.category as other_category, ti.instrument_key as other_key
         FROM citations c
         LEFT JOIN instruments ti ON ti.id = c.target_instrument_id
         WHERE c.source_instrument_id = ? AND c.citation_scope = 'EXTERNAL'
         GROUP BY COALESCE(c.target_instrument_key, c.target_title_hint, c.raw_match)
         ORDER BY (ti.id IS NOT NULL) DESC, c.citation_origin ASC
         LIMIT 60`
      )
      .all(instrument.id)
  );

  // Incoming citations (Shepardizing: other laws/tüzüks citing THIS instrument!)
  const incomingCitations = plainRows<CitationLinkRow>(
    db
      .prepare(
        `SELECT c.id, c.citation_origin, c.citation_scope, c.raw_match, c.source_article_anchor,
                c.target_instrument_key, c.target_title_hint, c.target_article_anchor,
                si.id as other_instrument_id, si.slug as other_slug, si.title as other_title,
                si.category as other_category, si.instrument_key as other_key
         FROM citations c
         JOIN instruments si ON si.id = c.source_instrument_id
         WHERE c.target_instrument_id = ? AND c.source_instrument_id != ?
         GROUP BY si.id, c.citation_origin
         ORDER BY CASE c.citation_origin WHEN 'ENABLING_CLAUSE' THEN 1 ELSE 2 END, si.title ASC
         LIMIT 60`
      )
      .all(instrument.id, instrument.id)
  );

  const versions = plainRows<Record<string, unknown>>(
    db
      .prepare(
        "SELECT id, version_label, source_format, parse_confidence, is_current, created_at FROM instrument_versions WHERE instrument_id = ? ORDER BY created_at DESC"
      )
      .all(instrument.id)
  );

  return {
    instrument,
    divisions,
    articles,
    definedTerms,
    outgoingCitations,
    incomingCitations,
    versions,
  };
}

export function getArticlePreview(keyOrSlug: string, anchorId?: string) {
  const db = getDb();
  const instRow = db
    .prepare("SELECT * FROM instruments WHERE instrument_key = ? OR slug = ? LIMIT 1")
    .get(keyOrSlug, keyOrSlug) as Record<string, unknown> | undefined;
  if (!instRow) return null;
  const inst = mapInstrument(instRow);

  let artRow: Record<string, unknown> | undefined;
  if (anchorId) {
    artRow = db
      .prepare("SELECT * FROM articles WHERE instrument_id = ? AND anchor_id = ? LIMIT 1")
      .get(inst.id, anchorId) as Record<string, unknown> | undefined;
  }
  if (!artRow) {
    artRow = db
      .prepare("SELECT * FROM articles WHERE instrument_id = ? ORDER BY order_index ASC LIMIT 1")
      .get(inst.id) as Record<string, unknown> | undefined;
  }

  return {
    instrument: {
      instrument_key: inst.instrument_key,
      slug: inst.slug,
      title: inst.title,
      category: inst.category,
      last_amended_date: inst.last_amended_date,
    },
    article: artRow
      ? {
          anchor_id: String(artRow.anchor_id),
          number_raw: String(artRow.number_raw),
          marginal_title: artRow.marginal_title ? String(artRow.marginal_title) : null,
          plain_text: String(artRow.plain_text || "").slice(0, 700),
          is_repealed: Boolean(artRow.is_repealed),
          source_page_start: Number(artRow.source_page_start || 1),
        }
      : null,
  };
}

export function getCitationGraphOverview() {
  const db = getDb();
  const edges = plainRows<Record<string, unknown>>(
    db
      .prepare(
        `SELECT
           si.id as source_id, si.slug as source_slug, si.title as source_title, si.category as source_category, si.instrument_key as source_key,
           ti.id as target_id, ti.slug as target_slug, ti.title as target_title, ti.category as target_category, ti.instrument_key as target_key,
           c.citation_origin,
           COUNT(*) as weight
         FROM citations c
         JOIN instruments si ON si.id = c.source_instrument_id
         JOIN instruments ti ON ti.id = c.target_instrument_id
         WHERE c.citation_scope = 'EXTERNAL' AND si.id != ti.id
         GROUP BY si.id, ti.id, c.citation_origin
         ORDER BY weight DESC
         LIMIT 120`
      )
      .all()
  );

  const mostCited = plainRows<Record<string, unknown>>(
    db
      .prepare(
        `SELECT ti.id, ti.slug, ti.title, ti.category, ti.instrument_key,
                COUNT(DISTINCT c.source_instrument_id) as cited_by_count,
                COUNT(*) as total_mentions
         FROM citations c
         JOIN instruments ti ON ti.id = c.target_instrument_id
         WHERE c.citation_scope = 'EXTERNAL' AND c.source_instrument_id != ti.id
         GROUP BY ti.id
         ORDER BY cited_by_count DESC, total_mentions DESC
         LIMIT 20`
      )
      .all()
  );

  return { edges, mostCited };
}

// ---------------------------------------------------------------------------
// Superseded consolidated texts ("eski sürümler"), published by the pipeline's
// version archive to public/data/versions-archive.json + public/arsiv/<file>.
// ---------------------------------------------------------------------------

export interface ArchivedVersion {
  instrument_key: string;
  slug: string;
  sha256: string;
  date: string | null;
  label: string | null;
  source_url: string | null;
  source_format: string | null;
  file: string;
  first_seen: string | null;
  last_seen: string | null;
}

let versionArchiveCache: Map<string, ArchivedVersion[]> | null = null;

export function getArchivedVersions(slug: string): ArchivedVersion[] {
  if (!versionArchiveCache) {
    versionArchiveCache = new Map();
    try {
      const p = path.join(process.cwd(), "public", "data", "versions-archive.json");
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, "utf-8")) as { entries?: ArchivedVersion[] };
        for (const e of parsed.entries ?? []) {
          if (!e.file || !e.slug) continue;
          const list = versionArchiveCache.get(e.slug) ?? [];
          list.push(e);
          versionArchiveCache.set(e.slug, list);
        }
        for (const list of versionArchiveCache.values()) {
          list.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
        }
      }
    } catch {
      // A missing or malformed archive only hides the version panel.
    }
  }
  return versionArchiveCache.get(slug) ?? [];
}
