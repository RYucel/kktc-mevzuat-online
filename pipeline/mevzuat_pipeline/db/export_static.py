"""Export compact static JSON search/preview bundles from SQLite for GitHub Pages / Cloudflare Pages."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path


def export_static_bundles(db_path: Path, out_dir: Path) -> dict[str, int]:
    """Generate compact static JSON files under web/public/data/."""
    out_dir.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row

    # 1. instruments.json — metadata for instant Direct Citation Jump & title search
    inst_rows = conn.execute(
        """
        SELECT id, instrument_key, slug, category, law_number, fasil_number, year,
               title, title_normalized, short_title, last_amended_date,
               article_count, page_count, parse_confidence, source_url
        FROM instruments
        ORDER BY
          CASE category WHEN 'ANAYASA' THEN 1 WHEN 'YASA' THEN 2 WHEN 'FASIL' THEN 3 WHEN 'TUZUK' THEN 4 ELSE 5 END,
          COALESCE(fasil_number, 999999) ASC,
          COALESCE(year, 0) DESC,
          title ASC
        """
    ).fetchall()

    inst_index_by_id: dict[str, int] = {}
    instruments_payload = []
    for idx, r in enumerate(inst_rows):
        inst_index_by_id[r["id"]] = idx
        instruments_payload.append({
            "i": idx,
            "k": r["instrument_key"],
            "s": r["slug"],
            "c": r["category"],
            "ln": r["law_number"],
            "fn": r["fasil_number"],
            "y": r["year"],
            "t": r["title"],
            "tn": r["title_normalized"],
            "st": r["short_title"],
            "d": r["last_amended_date"],
            "ac": r["article_count"],
            "pc": r["page_count"],
            "cf": round(float(r["parse_confidence"] or 1.0), 3),
            "u": r["source_url"],
        })

    # Also build A.E. -> instrument index map for fast direct jump on "A.E. 290/2014"
    ae_rows = conn.execute(
        """
        SELECT DISTINCT amending_instrument_ref, instrument_id
        FROM marginal_annotations
        WHERE amending_instrument_ref LIKE 'AE:%'
        """
    ).fetchall()
    ae_map: dict[str, int] = {}
    for r in ae_rows:
        ref = r["amending_instrument_ref"]
        if ref not in ae_map and r["instrument_id"] in inst_index_by_id:
            ae_map[ref] = inst_index_by_id[r["instrument_id"]]

    (out_dir / "instruments.json").write_text(
        json.dumps({"items": instruments_payload, "aeMap": ae_map}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 2. articles-index.json — compact tuples for client-side BM25-like search + 0ms hover preview!
    # Tuple format: [instIdx, anchorId, numberRaw, marginalTitle, excerptText(420), normSearchText(480), isRepealed(0/1), pageStart]
    art_rows = conn.execute(
        """
        SELECT instrument_id, anchor_id, number_raw, marginal_title, marginal_title_normalized,
               plain_text, plain_text_normalized, is_repealed, source_page_start
        FROM articles
        ORDER BY instrument_id, order_index ASC
        """
    ).fetchall()

    articles_payload = []
    for r in art_rows:
        inst_idx = inst_index_by_id.get(r["instrument_id"])
        if inst_idx is None:
            continue
        plain = (r["plain_text"] or "").replace("\n", " ").strip()
        excerpt = plain[:420]
        # Keep normalized text compact (first 520 chars of article + marginal title covers 99% of legal search precision)
        m_norm = (r["marginal_title_normalized"] or "").strip()
        p_norm = (r["plain_text_normalized"] or "").strip()[:520]
        articles_payload.append([
            inst_idx,
            r["anchor_id"],
            r["number_raw"],
            r["marginal_title"] or "",
            excerpt,
            f"{m_norm} | {p_norm}" if m_norm else p_norm,
            1 if r["is_repealed"] else 0,
            int(r["source_page_start"] or 1),
        ])

    (out_dir / "articles-index.json").write_text(
        json.dumps(articles_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 3. sync-status.json — live automation & QA status for /yonetim
    totals = dict(
        conn.execute(
            """
            SELECT
              (SELECT COUNT(*) FROM instruments) as instruments,
              (SELECT COUNT(*) FROM articles) as articles,
              (SELECT COUNT(*) FROM marginal_annotations) as marginal_annotations,
              (SELECT COUNT(*) FROM citations) as citations,
              (SELECT COUNT(*) FROM citations WHERE target_instrument_id IS NOT NULL AND citation_scope='EXTERNAL') as linked_citations,
              (SELECT COUNT(*) FROM defined_terms) as defined_terms
            """
        ).fetchone()
    )
    low_conf = [
        dict(r)
        for r in conn.execute(
            """
            SELECT instrument_key, slug, title, category, article_count, parse_confidence, parse_warnings_json
            FROM instruments
            WHERE parse_confidence < 0.85
            ORDER BY parse_confidence ASC
            LIMIT 30
            """
        ).fetchall()
    ]
    recent = [
        dict(r)
        for r in conn.execute(
            """
            SELECT instrument_key, slug, title, category, last_amended_date, article_count
            FROM instruments
            WHERE last_amended_date IS NOT NULL
            ORDER BY last_amended_date DESC
            LIMIT 12
            """
        ).fetchall()
    ]

    status_payload = {
        "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_portal": "https://mevzuat.gov.ct.tr",
        "totals": totals,
        "low_confidence_count": len(low_conf),
        "low_confidence_items": low_conf,
        "recently_updated": recent,
    }
    (out_dir / "sync-status.json").write_text(
        json.dumps(status_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    conn.close()
    inst_kb = round((out_dir / "instruments.json").stat().st_size / 1024, 1)
    art_kb = round((out_dir / "articles-index.json").stat().st_size / 1024, 1)
    print(f"[export-static] instruments.json={inst_kb} KB, articles-index.json={art_kb} KB ({len(articles_payload)} articles)")
    return {"instruments": len(instruments_payload), "articles": len(articles_payload)}
