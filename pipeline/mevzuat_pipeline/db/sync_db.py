"""SQLite + FTS5 synchronization loader and second-pass cross-reference citation graph linker."""

from __future__ import annotations

import json
import re
import sqlite3
import uuid
from pathlib import Path
from typing import Optional

from mevzuat_pipeline.models.ast_schema import MevzuatDocumentAST
from mevzuat_pipeline.utils.turkish import tr_normalize

SCHEMA_PATH = Path(__file__).parent / "schema.sql"


def init_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    return conn


def upsert_document(conn: sqlite3.Connection, ast: MevzuatDocumentAST) -> str:
    """Insert or update a parsed MevzuatDocumentAST, keeping version history & FTS5 synchronized."""
    cur = conn.cursor()

    existing = cur.execute(
        "SELECT id, slug, last_amended_date FROM instruments WHERE instrument_key = ?",
        (ast.instrument_key,),
    ).fetchone()

    # Check if an older version is already in DB and whether incoming AST is newer
    if existing:
        inst_id = existing["id"]
        old_date = existing["last_amended_date"] or ""
        new_date = ast.last_amended_date or ""
        # Always store version snapshot
        ver_id = str(uuid.uuid4())
        cur.execute(
            """
            INSERT OR IGNORE INTO instrument_versions
            (id, instrument_id, version_label, source_url, source_file_path, source_format, sha256, parse_confidence, parse_warnings_json, is_current)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (
                ver_id,
                inst_id,
                ast.version_label,
                ast.source_url,
                ast.source_file_path,
                ast.source_format.value,
                ast.sha256,
                ast.quality.confidence_score,
                json.dumps(ast.quality.warnings, ensure_ascii=False),
            ),
        )
        if old_date and new_date and new_date < old_date:
            # Older consolidation snapshot -> keep in version history, don't overwrite current!
            conn.commit()
            return inst_id
        # Clear current children before re-populating latest consolidation
        cur.execute("DELETE FROM structural_divisions WHERE instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM marginal_annotations WHERE instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM citations WHERE source_instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM defined_terms WHERE instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM articles_fts WHERE instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM instruments_fts WHERE instrument_id = ?", (inst_id,))
        cur.execute("DELETE FROM articles WHERE instrument_id = ?", (inst_id,))
        slug = existing["slug"]
    else:
        inst_id = str(uuid.uuid4())
        # Ensure unique slug
        slug = ast.slug
        k = 2
        while cur.execute("SELECT 1 FROM instruments WHERE slug = ?", (slug,)).fetchone():
            slug = f"{ast.slug}-{k}"
            k += 1

    ver_id = str(uuid.uuid4())
    title_norm = tr_normalize(ast.title)
    amend_json = json.dumps([e.model_dump() for e in ast.amendment_history], ensure_ascii=False)
    warns_json = json.dumps(ast.quality.warnings, ensure_ascii=False)

    if existing:
        cur.execute(
            """
            UPDATE instruments SET
                category=?, law_number=?, fasil_number=?, year=?, title=?, title_normalized=?,
                short_title=?, status=?, enacting_authority=?, enabling_clause_text=?,
                enabling_article_ref=?, consolidated_summary=?, last_amended_date=?,
                source_url=?, source_file_path=?, source_format=?, layout_archetype=?,
                page_count=?, article_count=?, parse_confidence=?, parse_warnings_json=?,
                amendment_history_json=?, current_version_id=?, updated_at=datetime('now')
            WHERE id=?
            """,
            (
                ast.category.value,
                ast.law_number,
                ast.fasil_number,
                ast.year,
                ast.title,
                title_norm,
                ast.short_title,
                ast.status.value,
                ast.enacting_authority,
                ast.enabling_clause_text,
                ast.enabling_article_ref,
                ast.consolidated_summary,
                ast.last_amended_date,
                ast.source_url,
                ast.source_file_path,
                ast.source_format.value,
                ast.layout_archetype.value,
                ast.page_count,
                len(ast.articles),
                ast.quality.confidence_score,
                warns_json,
                amend_json,
                ver_id,
                inst_id,
            ),
        )
    else:
        cur.execute(
            """
            INSERT INTO instruments (
                id, instrument_key, slug, category, law_number, fasil_number, year,
                title, title_normalized, short_title, status, enacting_authority,
                enabling_clause_text, enabling_article_ref, consolidated_summary,
                last_amended_date, source_url, source_file_path, source_format,
                layout_archetype, page_count, article_count, parse_confidence,
                parse_warnings_json, amendment_history_json, current_version_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                inst_id,
                ast.instrument_key,
                slug,
                ast.category.value,
                ast.law_number,
                ast.fasil_number,
                ast.year,
                ast.title,
                title_norm,
                ast.short_title,
                ast.status.value,
                ast.enacting_authority,
                ast.enabling_clause_text,
                ast.enabling_article_ref,
                ast.consolidated_summary,
                ast.last_amended_date,
                ast.source_url,
                ast.source_file_path,
                ast.source_format.value,
                ast.layout_archetype.value,
                ast.page_count,
                len(ast.articles),
                ast.quality.confidence_score,
                warns_json,
                amend_json,
                ver_id,
            ),
        )

    # Record current version
    cur.execute("UPDATE instrument_versions SET is_current = 0 WHERE instrument_id = ?", (inst_id,))
    cur.execute(
        """
        INSERT INTO instrument_versions
        (id, instrument_id, version_label, source_url, source_file_path, source_format, sha256, parse_confidence, parse_warnings_json, is_current)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        ON CONFLICT(instrument_id, sha256) DO UPDATE SET is_current = 1, version_label = excluded.version_label
        """,
        (
            ver_id,
            inst_id,
            ast.version_label,
            ast.source_url,
            ast.source_file_path,
            ast.source_format.value,
            ast.sha256,
            ast.quality.confidence_score,
            warns_json,
        ),
    )

    # Insert instruments_fts
    inst_norm_blob = tr_normalize(
        f"{ast.instrument_key} {ast.law_number or ''} fasil {ast.fasil_number or ''} bolum {ast.fasil_number or ''} {ast.title} {ast.short_title or ''}"
    )
    cur.execute(
        "INSERT INTO instruments_fts (instrument_id, instrument_key, title, short_title, normalized_blob) VALUES (?, ?, ?, ?, ?)",
        (inst_id, ast.instrument_key, ast.title, ast.short_title or "", inst_norm_blob),
    )

    # Insert divisions
    for div in ast.divisions:
        cur.execute(
            """
            INSERT INTO structural_divisions (id, instrument_id, id_key, parent_id_key, division_type, number_label, title, order_index)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                inst_id,
                div.id_key,
                div.parent_id_key,
                div.division_type.value,
                div.number_label,
                div.title,
                div.order_index,
            ),
        )

    # Document-level citations (e.g. Enabling law of a Tüzük)
    for cit in ast.document_citations:
        cur.execute(
            """
            INSERT INTO citations (
                id, source_instrument_id, source_article_id, source_article_anchor, source_clause_path,
                citation_origin, citation_scope, raw_match, target_instrument_key, target_title_hint,
                target_article_anchor, target_clause_path
            ) VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                inst_id,
                cit.citation_origin.value,
                cit.citation_scope.value,
                cit.raw_match,
                cit.target_instrument_key,
                cit.target_title_hint,
                cit.target_article_anchor,
                cit.target_clause_path,
            ),
        )

    # Insert articles, marginal annotations, article citations, and FTS5 rows
    article_id_by_anchor: dict[str, str] = {}
    for art in ast.articles:
        art_id = str(uuid.uuid4())
        article_id_by_anchor[art.anchor_id] = art_id
        m_title_norm = tr_normalize(art.marginal_title or "")
        plain_norm = tr_normalize(art.plain_text)

        cur.execute(
            """
            INSERT INTO articles (
                id, instrument_id, division_id_key, anchor_id, article_type,
                scoped_amendment_law, scoped_amendment_rg_date, number_raw, number_int,
                number_suffix, order_index, marginal_title, marginal_title_normalized,
                is_repealed, repealed_by_raw, clauses_json, html_content, plain_text,
                plain_text_normalized, source_page_start, source_page_end
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                art_id,
                inst_id,
                art.division_id_key,
                art.anchor_id,
                art.article_type.value,
                art.scoped_amendment_law,
                art.scoped_amendment_rg_date,
                art.number_raw,
                art.number_int,
                art.number_suffix,
                art.order_index,
                art.marginal_title,
                m_title_norm,
                1 if art.is_repealed else 0,
                art.repealed_by_raw,
                json.dumps([c.model_dump() for c in art.clauses], ensure_ascii=False),
                art.html_content,
                art.plain_text,
                plain_norm,
                art.source_page_start,
                art.source_page_end,
            ),
        )

        # Insert into FTS5
        cur.execute(
            """
            INSERT INTO articles_fts (article_id, instrument_id, instrument_title, marginal_title, plain_text, normalized_blob)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                art_id,
                inst_id,
                ast.title,
                art.marginal_title or "",
                art.plain_text,
                f"{title_norm} {m_title_norm} {plain_norm}",
            ),
        )

        # Flatten article + clause-level marginal annotations
        all_margin = list(art.marginal_annotations)
        for cl in art.clauses:
            all_margin.extend(cl.marginal_annotations)
            for ch in cl.children:
                all_margin.extend(ch.marginal_annotations)
                for gch in ch.children:
                    all_margin.extend(gch.marginal_annotations)

        for ann in all_margin:
            cur.execute(
                """
                INSERT INTO marginal_annotations (
                    id, instrument_id, article_id, clause_path, annotation_type,
                    raw_text, amending_instrument_ref, amending_clause_ref,
                    target_instrument_key, resmi_gazete_date, resmi_gazete_no,
                    editorial_footnote, source_page
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    inst_id,
                    art_id,
                    ann.clause_path,
                    ann.annotation_type.value,
                    ann.raw_text,
                    ann.amending_instrument_ref,
                    ann.amending_clause_ref,
                    ann.target_instrument_key,
                    ann.resmi_gazete_date,
                    ann.resmi_gazete_no,
                    ann.editorial_footnote,
                    ann.source_page,
                ),
            )

        for cit in art.citations:
            cur.execute(
                """
                INSERT INTO citations (
                    id, source_instrument_id, source_article_id, source_article_anchor, source_clause_path,
                    citation_origin, citation_scope, raw_match, target_instrument_key, target_title_hint,
                    target_article_anchor, target_clause_path
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    inst_id,
                    art_id,
                    art.anchor_id,
                    cit.source_clause_path,
                    cit.citation_origin.value,
                    cit.citation_scope.value,
                    cit.raw_match,
                    cit.target_instrument_key,
                    cit.target_title_hint,
                    cit.target_article_anchor,
                    cit.target_clause_path,
                ),
            )

    # Insert Tefsir defined terms
    for dt in ast.defined_terms:
        cur.execute(
            """
            INSERT INTO defined_terms (id, instrument_id, article_id, term, term_normalized, definition_text, amended_by_raw, source_page)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                inst_id,
                article_id_by_anchor.get(dt.article_anchor),
                dt.term,
                dt.term_normalized,
                dt.definition_text,
                dt.amended_by_raw,
                dt.source_page,
            ),
        )

    conn.commit()
    return inst_id


def resolve_citation_graph(conn: sqlite3.Connection) -> dict[str, int]:
    """Second-pass linker: connect target_instrument_id across all citations and marginal_annotations,
    and upgrade inline HTML hrefs to direct /mevzuat/<slug> links."""
    cur = conn.cursor()
    rows = cur.execute(
        "SELECT id, instrument_key, slug, title_normalized, short_title FROM instruments"
    ).fetchall()

    key_to_id: dict[str, str] = {}
    key_to_slug: dict[str, str] = {}
    title_to_id: dict[str, str] = {}

    for r in rows:
        key_to_id[r["instrument_key"]] = r["id"]
        key_to_slug[r["instrument_key"]] = r["slug"]
        title_to_id[r["title_normalized"]] = r["id"]
        if r["short_title"]:
            st_norm = tr_normalize(r["short_title"])
            if len(st_norm) >= 6:
                title_to_id[st_norm] = r["id"]
        # Strip leading '25/1993 sayili ' or 'fasil 100 ' from title_normalized for named-law lookup
        stripped = re.sub(r"^(?:\d+/\d{4}\s+sayili\s+|fasil\s+\d+\s+|bolum\s+\d+\s+)", "", r["title_normalized"]).strip()
        if len(stripped) >= 8:
            title_to_id[stripped] = r["id"]

    # 1. Resolve citations by target_instrument_key
    resolved_by_key = 0
    for key, tid in key_to_id.items():
        res = cur.execute(
            "UPDATE citations SET target_instrument_id = ? WHERE target_instrument_key = ? AND target_instrument_id IS NULL",
            (tid, key),
        )
        resolved_by_key += res.rowcount
        cur.execute(
            "UPDATE marginal_annotations SET target_instrument_id = ? WHERE target_instrument_key = ? AND target_instrument_id IS NULL",
            (tid, key),
        )

    # 2. Resolve remaining external citations by normalized title hint
    unresolved = cur.execute(
        "SELECT id, target_title_hint FROM citations WHERE target_instrument_id IS NULL AND target_title_hint IS NOT NULL"
    ).fetchall()
    resolved_by_title = 0
    for u in unresolved:
        hint_norm = tr_normalize(u["target_title_hint"])
        tid = title_to_id.get(hint_norm)
        if tid:
            cur.execute("UPDATE citations SET target_instrument_id = ? WHERE id = ?", (tid, u["id"]))
            resolved_by_title += 1

    # 3. Upgrade inline HTML links where target instrument exists in DB
    art_rows = cur.execute(
        "SELECT id, html_content FROM articles WHERE html_content LIKE '%/arama?q=%'"
    ).fetchall()
    upgraded_html = 0
    for ar in art_rows:
        html_str = ar["html_content"]
        changed = False

        def repl_link(m: re.Match) -> str:
            nonlocal changed
            key = m.group(1)
            slug = key_to_slug.get(key)
            if slug:
                changed = True
                return f'href="/mevzuat/{slug}"'
            return m.group(0)

        new_html = re.sub(r'href="/arama\?q=([A-Z]+:[^"]+)"', repl_link, html_str)
        if changed:
            cur.execute("UPDATE articles SET html_content = ? WHERE id = ?", (new_html, ar["id"]))
            upgraded_html += 1

    conn.commit()
    return {
        "instruments": len(rows),
        "resolved_by_key": resolved_by_key,
        "resolved_by_title": resolved_by_title,
        "upgraded_html_articles": upgraded_html,
    }
