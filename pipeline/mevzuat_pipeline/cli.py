"""CLI for crawling mevzuat.gov.ct.tr, parsing PDF/Word files, and syncing SQLite+FTS5 DB."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from mevzuat_pipeline.crawler.mevzuat_gov import crawl_mevzuat_gov
from mevzuat_pipeline.db.export_static import export_static_bundles
from mevzuat_pipeline.db.sync_db import init_db, resolve_citation_graph, upsert_document
from mevzuat_pipeline.models.ast_schema import InstrumentCategory
from mevzuat_pipeline.parsers.docx_parser import parse_word_document
from mevzuat_pipeline.parsers.pdf_parser import parse_pdf_document
from mevzuat_pipeline.renderer.html_builder import render_document_html
from mevzuat_pipeline.validator.qa_checks import validate_ast


def parse_any_file(
    file_path: Path,
    title: str | None = None,
    category: InstrumentCategory | None = None,
    source_url: str | None = None,
):
    ext = file_path.suffix.lower()
    if ext == ".pdf":
        ast = parse_pdf_document(file_path, hint_title=title, hint_category=category, source_url=source_url)
    elif ext in (".docx", ".doc", ".rtf"):
        ast = parse_word_document(file_path, hint_title=title, hint_category=category, source_url=source_url)
    else:
        raise ValueError(f"Desteklenmeyen dosya formatı: {ext}")
    ast = render_document_html(ast)
    ast = validate_ast(ast)
    return ast


def cmd_ingest_gov(args):
    root = Path(args.data_dir)
    raw_dir = root / "raw" / "mevzuat_gov_ct_tr"
    ast_dir = root / "ast"
    ast_dir.mkdir(parents=True, exist_ok=True)
    db_path = Path(args.db)

    records = asyncio.run(crawl_mevzuat_gov(raw_dir=raw_dir, limit=args.limit, concurrency=args.concurrency))
    conn = init_db(db_path)

    ok_cnt = 0
    fail_cnt = 0
    low_conf = []

    for idx, rec in enumerate(records, start=1):
        try:
            cat = InstrumentCategory(rec.category)
            ast = parse_any_file(
                Path(rec.local_path),
                title=rec.link_title,
                category=cat,
                source_url=rec.source_url,
            )
            upsert_document(conn, ast)
            # Save lightweight AST JSON copy for inspection/backup
            (ast_dir / f"{ast.slug}.json").write_text(
                ast.model_dump_json(indent=2), encoding="utf-8"
            )
            ok_cnt += 1
            if ast.quality.confidence_score < 0.7:
                low_conf.append((ast.instrument_key, ast.quality.confidence_score, ast.quality.warnings[:1]))
            if idx % 25 == 0 or idx == len(records):
                print(f"[ingest] {idx}/{len(records)} processed (ok={ok_cnt}, fail={fail_cnt})")
        except Exception as exc:
            fail_cnt += 1
            print(f"[ingest] ERROR parsing {rec.local_path}: {exc}")

    graph_stats = resolve_citation_graph(conn)
    conn.close()
    print(f"[ingest] DONE! ok={ok_cnt}, fail={fail_cnt}, low_conf={len(low_conf)}")
    print(f"[ingest] Citation Graph: {graph_stats}")


def cmd_parse_file(args):
    fp = Path(args.file)
    cat = InstrumentCategory(args.category) if args.category else None
    ast = parse_any_file(fp, title=args.title, category=cat, source_url=args.source_url)
    if args.db:
        conn = init_db(Path(args.db))
        inst_id = upsert_document(conn, ast)
        graph_stats = resolve_citation_graph(conn)
        conn.close()
        out = {
            "status": "ok",
            "instrument_id": inst_id,
            "instrument_key": ast.instrument_key,
            "slug": ast.slug,
            "title": ast.title,
            "category": ast.category.value,
            "article_count": len(ast.articles),
            "defined_terms_count": len(ast.defined_terms),
            "confidence": ast.quality.confidence_score,
            "warnings": ast.quality.warnings,
            "graph": graph_stats,
        }
        print(json.dumps(out, ensure_ascii=False))
    else:
        print(ast.model_dump_json(indent=2))


def cmd_export_static(args):
    stats = export_static_bundles(Path(args.db), Path(args.out))
    print(json.dumps({"status": "ok", **stats}, ensure_ascii=False))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="KKTC Mevzuat Online Ingestion & Parser CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_ing = sub.add_parser("ingest-gov", help="Crawl mevzuat.gov.ct.tr and populate SQLite+FTS5 DB")
    p_ing.add_argument("--data-dir", default=str(Path(__file__).resolve().parents[2] / "data"))
    p_ing.add_argument("--db", default=str(Path(__file__).resolve().parents[2] / "data" / "mevzuat.db"))
    p_ing.add_argument("--limit", type=int, default=0, help="0 = ingest all documents on mevzuat.gov.ct.tr")
    p_ing.add_argument("--concurrency", type=int, default=6)
    p_ing.set_defaults(func=cmd_ingest_gov)

    p_file = sub.add_parser("parse-file", help="Parse a single PDF/DOCX/DOC/RTF file and optionally sync to DB")
    p_file.add_argument("file")
    p_file.add_argument("--title", default=None)
    p_file.add_argument("--category", default=None)
    p_file.add_argument("--source-url", default=None)
    p_file.add_argument("--db", default=None)
    p_file.set_defaults(func=cmd_parse_file)

    p_exp = sub.add_parser("export-static", help="Export compact static JSON search/preview bundles for static hosting")
    p_exp.add_argument("--db", default=str(Path(__file__).resolve().parents[2] / "data" / "mevzuat.db"))
    p_exp.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "web" / "public" / "data"))
    p_exp.set_defaults(func=cmd_export_static)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
