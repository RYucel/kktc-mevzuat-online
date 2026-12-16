-- KKTC Mevzuat Online - SQLite + FTS5 Schema (PostgreSQL/Supabase parity)
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS instruments (
    id TEXT PRIMARY KEY,
    instrument_key TEXT NOT NULL UNIQUE,       -- e.g. YASA:25/1993, FASIL:100, TUZUK:cezaevi-tuzugu
    slug TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,                    -- ANAYASA, YASA, FASIL, TUZUK, YONETMELIK, EMIRNAME, KARARNAME, ULUSLARARASI_ANDLASMA
    law_number TEXT,                           -- e.g. 25/1993
    fasil_number INTEGER,                      -- e.g. 100 (normalized from both Fasıl and Bölüm)
    year INTEGER,
    title TEXT NOT NULL,
    title_normalized TEXT NOT NULL,            -- Turkish lowercase + ASCII-folded for typo-tolerant matching
    short_title TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',     -- ACTIVE, REPEALED, HISTORICAL
    enacting_authority TEXT,
    enabling_clause_text TEXT,
    enabling_article_ref TEXT,
    consolidated_summary TEXT,
    last_amended_date TEXT,                    -- YYYY-MM-DD
    source_url TEXT,
    source_file_path TEXT,
    source_format TEXT NOT NULL DEFAULT 'PDF',
    layout_archetype TEXT,
    page_count INTEGER NOT NULL DEFAULT 0,
    article_count INTEGER NOT NULL DEFAULT 0,
    parse_confidence REAL NOT NULL DEFAULT 1.0,
    parse_warnings_json TEXT DEFAULT '[]',
    amendment_history_json TEXT DEFAULT '[]',
    current_version_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_instruments_category ON instruments(category);
CREATE INDEX IF NOT EXISTS idx_instruments_law_number ON instruments(law_number);
CREATE INDEX IF NOT EXISTS idx_instruments_fasil_number ON instruments(fasil_number);
CREATE INDEX IF NOT EXISTS idx_instruments_year ON instruments(year);
CREATE INDEX IF NOT EXISTS idx_instruments_title_norm ON instruments(title_normalized);

CREATE TABLE IF NOT EXISTS instrument_versions (
    id TEXT PRIMARY KEY,
    instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    version_label TEXT,
    source_url TEXT,
    source_file_path TEXT,
    source_format TEXT NOT NULL DEFAULT 'PDF',
    sha256 TEXT NOT NULL,
    parse_confidence REAL NOT NULL DEFAULT 1.0,
    parse_warnings_json TEXT DEFAULT '[]',
    is_current INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(instrument_id, sha256)
);

CREATE TABLE IF NOT EXISTS structural_divisions (
    id TEXT PRIMARY KEY,
    instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    id_key TEXT NOT NULL,
    parent_id_key TEXT,
    division_type TEXT NOT NULL,
    number_label TEXT,
    title TEXT NOT NULL,
    order_index INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_divisions_instrument ON structural_divisions(instrument_id, order_index);

CREATE TABLE IF NOT EXISTS articles (
    id TEXT PRIMARY KEY,
    instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    division_id_key TEXT,
    anchor_id TEXT NOT NULL,                   -- madde-20A, gecici-madde-1, cetvel-1
    article_type TEXT NOT NULL DEFAULT 'STANDARD',
    scoped_amendment_law TEXT,
    scoped_amendment_rg_date TEXT,
    number_raw TEXT NOT NULL,
    number_int INTEGER NOT NULL DEFAULT 0,
    number_suffix TEXT NOT NULL DEFAULT '',
    order_index INTEGER NOT NULL DEFAULT 0,
    marginal_title TEXT,                       -- Kenar Başlığı
    marginal_title_normalized TEXT,
    is_repealed INTEGER NOT NULL DEFAULT 0,
    repealed_by_raw TEXT,
    clauses_json TEXT NOT NULL DEFAULT '[]',
    html_content TEXT NOT NULL DEFAULT '',
    plain_text TEXT NOT NULL DEFAULT '',
    plain_text_normalized TEXT NOT NULL DEFAULT '',
    source_page_start INTEGER NOT NULL DEFAULT 1,
    source_page_end INTEGER NOT NULL DEFAULT 1,
    UNIQUE(instrument_id, anchor_id)
);

CREATE INDEX IF NOT EXISTS idx_articles_instrument_order ON articles(instrument_id, order_index);
CREATE INDEX IF NOT EXISTS idx_articles_number ON articles(instrument_id, number_int, number_suffix);

CREATE TABLE IF NOT EXISTS marginal_annotations (
    id TEXT PRIMARY KEY,
    instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    clause_path TEXT,
    annotation_type TEXT NOT NULL,             -- AMENDMENT_LAW, AMENDMENT_TUZUK_AE, MARGINAL_LAW_REF, MARGINAL_SCHEDULE_REF, EDITORIAL_NOTE
    raw_text TEXT NOT NULL,
    amending_instrument_ref TEXT,
    amending_clause_ref TEXT,
    target_instrument_key TEXT,
    target_instrument_id TEXT REFERENCES instruments(id) ON DELETE SET NULL,
    resmi_gazete_date TEXT,
    resmi_gazete_no TEXT,
    editorial_footnote TEXT,
    source_page INTEGER
);

CREATE INDEX IF NOT EXISTS idx_margin_article ON marginal_annotations(article_id);
CREATE INDEX IF NOT EXISTS idx_margin_amending ON marginal_annotations(amending_instrument_ref);
CREATE INDEX IF NOT EXISTS idx_margin_target ON marginal_annotations(target_instrument_id);

CREATE TABLE IF NOT EXISTS citations (
    id TEXT PRIMARY KEY,
    source_instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    source_article_id TEXT REFERENCES articles(id) ON DELETE CASCADE,
    source_article_anchor TEXT,
    source_clause_path TEXT,
    citation_origin TEXT NOT NULL,             -- INLINE_TEXT, MARGINAL_GUTTER, ENABLING_CLAUSE, REPEAL_CLAUSE
    citation_scope TEXT NOT NULL,              -- INTERNAL, EXTERNAL
    raw_match TEXT NOT NULL,
    target_instrument_key TEXT,
    target_title_hint TEXT,
    target_instrument_id TEXT REFERENCES instruments(id) ON DELETE SET NULL,
    target_article_anchor TEXT,
    target_clause_path TEXT
);

CREATE INDEX IF NOT EXISTS idx_citations_source ON citations(source_instrument_id);
CREATE INDEX IF NOT EXISTS idx_citations_target ON citations(target_instrument_id);
CREATE INDEX IF NOT EXISTS idx_citations_target_key ON citations(target_instrument_key);

CREATE TABLE IF NOT EXISTS defined_terms (
    id TEXT PRIMARY KEY,
    instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
    article_id TEXT REFERENCES articles(id) ON DELETE CASCADE,
    term TEXT NOT NULL,
    term_normalized TEXT NOT NULL,
    definition_text TEXT NOT NULL,
    amended_by_raw TEXT,
    source_page INTEGER
);

CREATE INDEX IF NOT EXISTS idx_terms_instrument ON defined_terms(instrument_id);
CREATE INDEX IF NOT EXISTS idx_terms_norm ON defined_terms(term_normalized);

-- FTS5 Full-Text Search Index over Articles + Instrument Metadata + Marginal Titles
-- Supports BM25 ranking with custom column weights and Turkish ASCII-folded fallback!
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
    article_id UNINDEXED,
    instrument_id UNINDEXED,
    instrument_title,
    marginal_title,
    plain_text,
    normalized_blob,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE IF NOT EXISTS instruments_fts USING fts5(
    instrument_id UNINDEXED,
    instrument_key,
    title,
    short_title,
    normalized_blob,
    tokenize = 'unicode61 remove_diacritics 2'
);
