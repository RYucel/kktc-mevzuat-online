"""Dual-template Microsoft Word (.docx, .doc, .rtf) parser for KKTC legislation.

Handles both empirical Word authoring templates observed in KKTC civil service:
- W1_WORD_TABLE: Borderless 2- or 3-column layout table where Col 0 = Left Margin Gutter
  (often split across consecutive rows!) and Col 1/2 = Article Number + Body.
- W2_WORD_TAB_INDENT: Hanging-indent paragraphs separated by '\\t' ('Kısa İsim\\t1. Bu Yasa...').
- Legacy .doc/.rtf: Automatically attempts LibreOffice headless conversion to .docx when available.
"""

from __future__ import annotations

import hashlib
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

import docx

from mevzuat_pipeline.extractors.citations import (
    extract_article_citations,
    extract_enabling_laws,
)
from mevzuat_pipeline.extractors.definitions import extract_defined_terms
from mevzuat_pipeline.extractors.margin_notes import parse_margin_block
from mevzuat_pipeline.models.ast_schema import (
    AmendmentEvent,
    ArticleNode,
    ArticleType,
    Citation,
    CitationOrigin,
    CitationScope,
    ClauseNode,
    DivisionType,
    InstrumentCategory,
    LayoutArchetype,
    MevzuatDocumentAST,
    SourceFormat,
    StructuralDivision,
)
from mevzuat_pipeline.parsers.pdf_parser import (
    RE_KISIM_HEADING,
    RE_REPEALED_BODY,
    _append_body_line_to_article,
    _clauses_to_plain_text,
)
from mevzuat_pipeline.utils.turkish import (
    build_instrument_key,
    clean_whitespace,
    normalize_law_number,
    parse_article_number,
    parse_turkish_date,
    slugify,
    tr_normalize,
)

RE_BODY_ART_START = re.compile(r"^(?P<num>\d{1,4}[A-ZÇĞİÖŞÜ]?)\s*[.\-]\s*(?P<rest>.*)$", re.S)


def convert_legacy_doc_to_docx(src_path: Path) -> Path:
    """Convert .doc or .rtf to .docx using headless LibreOffice if installed."""
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise RuntimeError(
            "Eski .doc/.rtf dosyalarını dönüştürmek için LibreOffice (soffice) kurulu olmalıdır "
            "veya docker-compose içindeki doc-converter servisi kullanılmalıdır."
        )
    tmp_dir = Path(tempfile.mkdtemp(prefix="kktc_doc_"))
    subprocess.run(
        [soffice, "--headless", "--convert-to", "docx", "--outdir", str(tmp_dir), str(src_path)],
        check=True,
        capture_output=True,
        timeout=60,
    )
    out = tmp_dir / f"{src_path.stem}.docx"
    if not out.exists():
        raise RuntimeError(f"LibreOffice dönüşümü başarısız oldu: {src_path}")
    return out


def _detect_word_template(doc: docx.Document) -> LayoutArchetype:
    """Distinguish W1 (Entire law inside a 2-3 col layout table) vs W2 (Tab-indented paragraphs)."""
    non_empty_paras = [p for p in doc.paragraphs if p.text.strip()]
    layout_tables = [t for t in doc.tables if len(t.columns) in (2, 3) and len(t.rows) >= 3]
    if layout_tables and len(non_empty_paras) < 12:
        return LayoutArchetype.W1_WORD_TABLE
    # Also check if a single big 2/3-col table holds more text than paragraphs
    if layout_tables:
        tbl_chars = sum(len(c.text) for t in layout_tables for r in t.rows for c in r.cells)
        para_chars = sum(len(p.text) for p in non_empty_paras)
        if tbl_chars > para_chars * 1.5:
            return LayoutArchetype.W1_WORD_TABLE
    return LayoutArchetype.W2_WORD_TAB_INDENT


def _extract_word_rows_w1(doc: docx.Document) -> tuple[list[str], list[tuple[list[str], list[str]]]]:
    """Extract (preamble_lines, [(margin_lines, body_lines), ...]) from W1 borderless table layout."""
    preamble: list[str] = []
    # Collect paragraphs and 1-col header tables first
    for p in doc.paragraphs:
        t = clean_whitespace(p.text)
        if t:
            preamble.append(t)

    article_rows: list[tuple[list[str], list[str]]] = []
    for tbl in doc.tables:
        if len(tbl.columns) == 1:
            for r in tbl.rows:
                t = clean_whitespace(r.cells[0].text)
                if t:
                    preamble.append(t)
            continue

        for r in tbl.rows:
            # Deduplicate merged Word cells by cell._tc identity
            unique_cells: list[tuple[int, str]] = []
            seen_tc = set()
            for ci, cell in enumerate(r.cells):
                if cell._tc in seen_tc:
                    continue
                seen_tc.add(cell._tc)
                unique_cells.append((ci, cell.text.strip()))

            if not any(txt for _, txt in unique_cells):
                continue

            # Full-width merged row -> title / preamble / enacting clause
            if len(unique_cells) == 1 and unique_cells[0][0] == 0:
                txt = clean_whitespace(unique_cells[0][1])
                if not article_rows:
                    preamble.append(txt)
                else:
                    article_rows.append(([], [txt]))
                continue

            col0_lines = [clean_whitespace(ln) for ln in r.cells[0].text.splitlines() if clean_whitespace(ln)]
            # Body is remaining unique cells after col 0
            body_texts: list[str] = []
            seen_body_tc = {r.cells[0]._tc}
            for cell in r.cells[1:]:
                if cell._tc in seen_body_tc:
                    continue
                seen_body_tc.add(cell._tc)
                for ln in cell.text.splitlines():
                    cln = clean_whitespace(ln)
                    if cln:
                        body_texts.append(cln)

            if not article_rows and not col0_lines and body_texts and not RE_BODY_ART_START.match(body_texts[0]):
                preamble.extend(body_texts)
            else:
                article_rows.append((col0_lines, body_texts))

    return preamble, article_rows


def _extract_word_rows_w2(doc: docx.Document) -> tuple[list[str], list[tuple[list[str], list[str]]], list[list[list[str]]]]:
    """Extract (preamble, rows, data_tables) from W2 tab-indented Word paragraphs."""
    preamble: list[str] = []
    article_rows: list[tuple[list[str], list[str]]] = []
    started = False

    for p in doc.paragraphs:
        raw = p.text
        if not raw.strip():
            continue
        if "\t" in raw:
            left, right = raw.split("\t", 1)
            left_c = clean_whitespace(left)
            right_c = clean_whitespace(right)
            if RE_BODY_ART_START.match(right_c):
                started = True
                article_rows.append(([left_c] if left_c else [], [right_c]))
                continue
            elif started:
                article_rows.append(([left_c] if left_c else [], [right_c] if right_c else []))
                continue

        txt = clean_whitespace(raw)
        if not started:
            if RE_BODY_ART_START.match(txt) and re.search(r"Bu\s+(?:Yasa|Tüzük)", txt):
                started = True
                article_rows.append(([], [txt]))
            else:
                preamble.append(txt)
        else:
            article_rows.append(([], [txt]))

    # Extract embedded data tables (e.g. Budget / Schedule tables)
    data_tables: list[list[list[str]]] = []
    for tbl in doc.tables:
        rows_data: list[list[str]] = []
        for r in tbl.rows:
            vals = [clean_whitespace(c.text) for c in r.cells]
            if any(vals):
                rows_data.append(vals)
        if rows_data:
            data_tables.append(rows_data)

    return preamble, article_rows, data_tables


def parse_word_document(
    file_path: str | Path,
    hint_title: Optional[str] = None,
    hint_category: Optional[InstrumentCategory] = None,
    source_url: Optional[str] = None,
) -> MevzuatDocumentAST:
    """Parse a KKTC .docx, .doc, or .rtf legislation document into MevzuatDocumentAST."""
    orig_path = Path(file_path)
    raw_bytes = orig_path.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    ext = orig_path.suffix.lower()
    src_format = SourceFormat.DOCX
    work_path = orig_path
    if ext == ".doc":
        src_format = SourceFormat.DOC
        work_path = convert_legacy_doc_to_docx(orig_path)
    elif ext == ".rtf":
        src_format = SourceFormat.RTF
        work_path = convert_legacy_doc_to_docx(orig_path)

    doc = docx.Document(str(work_path))
    archetype = _detect_word_template(doc)

    data_tables: list[list[list[str]]] = []
    if archetype == LayoutArchetype.W1_WORD_TABLE:
        preamble, structured_rows = _extract_word_rows_w1(doc)
    else:
        preamble, structured_rows, data_tables = _extract_word_rows_w2(doc)

    preamble_text = "\n".join(preamble)
    law_number: Optional[str] = None
    year: Optional[int] = None
    fasil_number: Optional[int] = None

    m_say = re.search(r"Sayı\s*[:.]?\s*(\d{1,3})\s*/\s*(\d{4})", preamble_text, re.I)
    if m_say:
        law_number = normalize_law_number(m_say.group(1), m_say.group(2))
        year = int(m_say.group(2))

    category = hint_category or InstrumentCategory.YASA
    if re.search(r"TÜZÜĞÜ|Altında\s+Yapılan\s+Tüzük", preamble_text, re.I):
        category = InstrumentCategory.TUZUK
    elif not law_number:
        m_f = re.search(r"\b(?:FASIL|Fasıl|BÖLÜM|Bölüm)\s*(\d{1,3})\b", preamble_text)
        if m_f:
            fasil_number = int(m_f.group(1))
            category = InstrumentCategory.FASIL

    # Determine Title
    title = clean_whitespace(hint_title or "")
    if len(title) < 6:
        for ln in preamble:
            if len(ln) >= 6 and not re.match(r"^(?:Sayı|Kuzey\s+Kıbrıs)", ln, re.I):
                title = ln
                break
        if not title:
            title = orig_path.stem.replace("_", " ").strip()

    # Build articles from structured (margin_lines, body_lines) rows
    divisions: list[StructuralDivision] = []
    articles: list[ArticleNode] = []
    current_art: Optional[ArticleNode] = None
    current_margin: list[tuple[str, Optional[int]]] = []
    current_div_id: Optional[str] = None
    seen_anchors: set[str] = set()

    def flush_art():
        nonlocal current_art, current_margin
        if current_art is None:
            return
        if current_margin:
            m_title, m_anns = parse_margin_block(current_margin, set())
            if m_title and not current_art.marginal_title:
                current_art.marginal_title = m_title
            current_art.marginal_annotations.extend(m_anns)
            current_margin = []
        current_art.plain_text = _clauses_to_plain_text(current_art.clauses)
        if not current_art.marginal_title and RE_REPEALED_BODY.search(current_art.plain_text):
            current_art.is_repealed = True
            current_art.repealed_by_raw = current_art.plain_text
        articles.append(current_art)
        current_art = None

    for m_lines, b_lines in structured_rows:
        # Check for KISIM/BÖLÜM heading
        if not m_lines and len(b_lines) == 1 and RE_KISIM_HEADING.match(b_lines[0]):
            flush_art()
            div_id = f"div-{len(divisions) + 1}"
            divisions.append(
                StructuralDivision(
                    id_key=div_id,
                    division_type=DivisionType.KISIM,
                    number_label=b_lines[0],
                    title=b_lines[0],
                    order_index=len(divisions),
                )
            )
            current_div_id = div_id
            continue

        # Check if first body line starts a new Article ("1. Bu Yasa...", "2. Esas Yasa...")
        m_art = RE_BODY_ART_START.match(b_lines[0]) if b_lines else None
        if m_art:
            flush_art()
            num_clean = m_art.group("num")
            num_int, num_suf = parse_article_number(num_clean)
            base_anchor = f"madde-{num_clean}"
            anchor = base_anchor
            k = 2
            while anchor in seen_anchors:
                anchor = f"{base_anchor}-{k}"
                k += 1
            seen_anchors.add(anchor)

            current_art = ArticleNode(
                anchor_id=anchor,
                article_type=ArticleType.STANDARD,
                division_id_key=current_div_id,
                number_raw=num_clean,
                number_int=num_int,
                number_suffix=num_suf,
                order_index=len(articles),
                source_page_start=1,
                source_page_end=1,
            )
            current_margin = [(ml, 1) for ml in m_lines]
            first_rest = m_art.group("rest").strip()
            if first_rest:
                _append_body_line_to_article(current_art, first_rest, 200.0, 1, [])
            for bl in b_lines[1:]:
                _append_body_line_to_article(current_art, bl, 200.0, 1, [])
            continue

        # Continuation row (notice in W1 Word tables, Col 0 can hold wrapped Kenar Başlığı lines on subsequent rows!)
        if current_art is not None:
            for ml in m_lines:
                current_margin.append((ml, 1))
            for bl in b_lines:
                _append_body_line_to_article(current_art, bl, 200.0, 1, [])

    flush_art()

    # Attach any standalone Word data tables as Schedules
    for ti, rows_data in enumerate(data_tables, start=1):
        anchor = f"cetvel-tablo-{ti}"
        articles.append(
            ArticleNode(
                anchor_id=anchor,
                article_type=ArticleType.SCHEDULE,
                number_raw=f"Tablo {ti}",
                number_int=len(articles) + 1,
                order_index=len(articles),
                marginal_title=f"Ek Tablo {ti}",
                clauses=[ClauseNode(node_type="table", path="tbl0", text="", table_rows=rows_data, source_page=1)],
                plain_text="\n".join(" | ".join(r) for r in rows_data),
            )
        )

    short_title: Optional[str] = None
    if articles:
        m_st = re.search(r"Bu\s+(?:Yasa|Tüzük),\s+[“\"]?([^.”\"]{4,120})[”\"]?\s+olarak\s+isimlendirilir", articles[0].plain_text)
        if m_st:
            short_title = clean_whitespace(m_st.group(1))

    enabling_keys, enabling_art, enabling_clause = (
        extract_enabling_laws(preamble_text)
        if category in (InstrumentCategory.TUZUK, InstrumentCategory.YONETMELIK)
        else ([], None, None)
    )

    instrument_key = build_instrument_key(category.value, title, law_number, fasil_number)
    slug = slugify(f"{law_number.replace('/', '-')}-{title}" if law_number else title)
    defined_terms = extract_defined_terms(articles)
    own_title_norm = tr_normalize(short_title or title)

    for art in articles:
        art.citations = extract_article_citations(art, instrument_key, own_title_norm)

    doc_citations = [
        Citation(
            citation_origin=CitationOrigin.ENABLING_CLAUSE,
            citation_scope=CitationScope.EXTERNAL,
            raw_match=enabling_clause or ek,
            target_instrument_key=ek,
            target_article_anchor=f"madde-{enabling_art}" if enabling_art else None,
        )
        for ek in enabling_keys
    ]

    return MevzuatDocumentAST(
        instrument_key=instrument_key,
        slug=slug,
        category=category,
        law_number=law_number,
        fasil_number=fasil_number,
        year=year,
        title=title,
        short_title=short_title,
        enabling_clause_text=enabling_clause,
        enabling_law_keys=enabling_keys,
        enabling_article_ref=enabling_art,
        last_amended_date=parse_turkish_date(orig_path.name),
        source_url=source_url,
        source_file_path=str(orig_path),
        source_format=src_format,
        layout_archetype=archetype,
        sha256=sha256,
        page_count=1,
        divisions=divisions,
        articles=articles,
        defined_terms=defined_terms,
        document_citations=doc_citations,
    )
