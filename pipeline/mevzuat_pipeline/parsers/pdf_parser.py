"""Coordinate-based PyMuPDF (fitz) parser for KKTC legislation PDFs.

Supports all three empirical KKTC PDF layout archetypes:
- P1_THREE_ZONE: Standard KKTC Yasa / Fasıl / Tüzük (left margin gutter, article no col, body hierarchy)
- P2_STACKED_HEADING: Constitution / stacked inline bold titles ('Hayat ve Vücut Bütünlüğü Hakkı' -> 'Madde 15')
- P3_SCANNED_FALLBACK: Low-text/scanned PDF detection with graceful fallback warning
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

import fitz  # PyMuPDF

from mevzuat_pipeline.extractors.citations import (
    extract_article_citations,
    extract_enabling_laws,
)
from mevzuat_pipeline.extractors.definitions import extract_defined_terms
from mevzuat_pipeline.extractors.margin_notes import (
    classify_margin_line,
    parse_margin_block,
)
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
    MarginalAnnotation,
    MevzuatDocumentAST,
    SourceFormat,
    StructuralDivision,
)
from mevzuat_pipeline.utils.turkish import (
    build_instrument_key,
    clean_whitespace,
    dehyphenate_join,
    normalize_law_number,
    parse_article_number,
    parse_turkish_date,
    slugify,
    tr_lower,
    tr_normalize,
)


@dataclass
class VisualSeg:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    bold: bool = False
    italic: bool = False
    font_size: float = 11.0


@dataclass
class VisualRow:
    page: int
    y0: float
    page_width: float
    segments: list[VisualSeg] = field(default_factory=list)


RE_FOOTER_TEXT = re.compile(
    r"merkezi\s+mevzuat\s+dairesi|mevzuat\.gov\.ct\.tr|tel\s*:\s*227\s*17\s*01",
    re.I,
)
RE_ART_NUM_TOKEN = re.compile(r"^(?P<num>\d{1,4}[A-ZÇĞİÖŞÜ]?)\s*[.\-]$")
RE_ART_NUM_INLINE = re.compile(r"^(?P<num>\d{1,4}[A-ZÇĞİÖŞÜ]?)\s*[.\-]\s+(?P<rest>.+)$")
RE_STACKED_MADDE = re.compile(
    r"^(?:(?P<gecici>Geçici)\s+)?Madde\s+(?P<num>\d{1,4}[A-ZÇĞİÖŞÜ]?)\s*[:.\-]?\s*(?P<rest>.*)$",
    re.I,
)
RE_FIKRA_PREFIX = re.compile(r"^\((?P<lbl>\d{1,2})\)\s*(?P<rest>.*)$")
RE_BENT_UPPER = re.compile(r"^\((?P<lbl>[A-ZÇĞİÖŞÜ]{1,2})\)\s*(?P<rest>.*)$")
RE_BENT_LOWER = re.compile(r"^\((?P<lbl>[a-zçğıöşü])\)\s*(?P<rest>.*)$")
RE_ALTBENT_ROMAN = re.compile(r"^\((?P<lbl>(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|ı|ıı|ııı|ıv))\)\s*(?P<rest>.*)$")
RE_PROVISO = re.compile(r"^(?:Ancak|Yine\s+ancak|Şu\s+kadar\s+ki)\b", re.I)
RE_KISIM_HEADING = re.compile(
    r"^(?:(?:BİRİNCİ|İKİNCİ|ÜÇÜNCÜ|DÖRDÜNCÜ|BEŞİNCİ|ALTINCI|YEDİNCİ|SEKİZİNCİ|DOKUZUNCU|ONUNCU|ONBİRİNCİ|ONİKİNCİ|ONÜÇÜNCÜ|ONDÖRDÜNCÜ|ONBEŞİNCİ|[IVX]+\.?|\d+['’.]?(?:[ıiuü]nc[ıiuü]|nc[ıiuü])?)\s+(?:KISIM|BÖLÜM))$",
    re.I,
)
RE_SCHEDULE_HEADING = re.compile(
    r"^[“\"]?(?:(?:BİRİNCİ|İKİNCİ|ÜÇÜNCÜ|[IVX0-9]+['’.]?\s*)?CETVEL(?:\s+[A-ZÇĞİÖŞÜ0-9IVX]+)?|EK\s+[IVX0-9A-ZÇĞİÖŞÜ]+)[”\"]?$",
    re.I,
)
RE_AMENDMENT_BLOCK_START = re.compile(
    r"\(DEĞİŞİKLİK\)\s+(?:YASALARINDA|TÜZÜKLERİNDE)|DEĞİŞİKLİK\s+(?:YASALARINDA|TÜZÜKLERİNDE).*?(?:GEÇİCİ|YÜRÜRLÜĞE)",
    re.I,
)
RE_AMENDMENT_SUBHEADER = re.compile(
    r"(?:(?P<law>\d{1,3}/\d{4})\s+Sayılı\s+Yasanın|(?P<dt>\d{1,2}\.\d{1,2}\.\d{4})\s*[–\-]\s*R\.?G\.?\s*(?P<rg>\d+)\s*[–\-]\s*EK\s*[IVX]+\s*[–\-]\s*A\.?E\.?\s*(?P<ae>\d+))",
    re.I,
)
RE_REPEALED_BODY = re.compile(
    r"(?:yürürlükten\s+kaldırıldı|kaldırılmıştır|mülga|ilga\s+edilmiştir)",
    re.I,
)
RE_TOC_TITLE = re.compile(r"(?:İÇDÜZENİ|MADDE\s+DİZİNİ|İÇİNDEKİLER)", re.I)
RE_ENACTING_CLAUSE = re.compile(
    r"(?:aşağıdaki\s+(?:Yasayı|Tüzüğü|Yönetmeliği|Emirnameyi|Kararnameyi)\s+yapar|olarak\s+isimlendirilir)",
    re.I,
)


def _extract_visual_rows(doc: fitz.Document) -> tuple[list[VisualRow], int]:
    """Extract cleaned visual rows across all pages, merging justified same-line word boxes."""
    all_rows: list[VisualRow] = []
    total_chars = 0

    for page_idx in range(len(doc)):
        page = doc[page_idx]
        pno = page_idx + 1
        pw = float(page.rect.width)
        ph = float(page.rect.height)
        raw_segs: list[VisualSeg] = []

        text_dict = page.get_text("dict")
        for b in text_dict.get("blocks", []):
            if b.get("type") != 0:
                continue
            for line in b.get("lines", []):
                spans = line.get("spans", [])
                txt = clean_whitespace("".join(sp.get("text", "") for sp in spans))
                if not txt:
                    continue
                x0, y0, x1, y1 = line["bbox"]

                # Strip top page number & bottom Merkezi Mevzuat Dairesi footer
                if y0 < 56 and re.match(r"^\d{1,4}$", txt):
                    continue
                if y0 > ph - 108 and RE_FOOTER_TEXT.search(txt):
                    continue
                if y0 > ph - 45 and re.match(r"^\d{1,4}$", txt):
                    continue

                bold = any("Bold" in sp.get("font", "") or (sp.get("flags", 0) & 16) for sp in spans)
                italic = any("Italic" in sp.get("font", "") or "Oblique" in sp.get("font", "") for sp in spans)
                fsize = float(spans[0].get("size", 11.0)) if spans else 11.0
                total_chars += len(txt)
                raw_segs.append(VisualSeg(pno, x0, y0, x1, y1, txt, bold, italic, fsize))

        # Sort by y0 then x0, cluster into rows (|Δy0| <= 3.6pt)
        raw_segs.sort(key=lambda s: (round(s.y0, 1), s.x0))
        page_rows: list[VisualRow] = []
        for seg in raw_segs:
            if page_rows and abs(seg.y0 - page_rows[-1].y0) <= 3.6:
                page_rows[-1].segments.append(seg)
            else:
                page_rows.append(VisualRow(page=pno, y0=seg.y0, page_width=pw, segments=[seg]))

        # Merge justified word fragments on the same row when gap < 20pt (preserving column gaps!)
        for row in page_rows:
            row.segments.sort(key=lambda s: s.x0)
            merged: list[VisualSeg] = []
            for seg in row.segments:
                if merged:
                    prev = merged[-1]
                    gap = seg.x0 - prev.x1
                    # Never merge across the left-margin -> article-number gap (around x=140..175)
                    crossing_margin = prev.x0 < 152 and seg.x0 >= 152
                    crossing_artnum = (150 <= prev.x0 <= 185 and RE_ART_NUM_TOKEN.match(prev.text) and seg.x0 >= 182)
                    if not crossing_margin and not crossing_artnum and gap < 22.0:
                        prev.text = clean_whitespace(prev.text + " " + seg.text)
                        prev.x1 = max(prev.x1, seg.x1)
                        prev.bold = prev.bold and seg.bold
                        continue
                merged.append(seg)
            row.segments = merged
            all_rows.append(row)

    return all_rows, total_chars


def _detect_archetype(rows: list[VisualRow], total_chars: int, page_count: int) -> tuple[LayoutArchetype, float]:
    """Classify PDF layout into P1 (3-Zone), P2 (Stacked), or P3 (Scanned) and find article number column X."""
    if page_count > 0 and (total_chars / page_count) < 40:
        return (LayoutArchetype.P3_SCANNED_FALLBACK, 162.0)

    art_col_xs: list[float] = []
    stacked_madde_count = 0
    gutter_lines = 0

    for row in rows:
        for seg in row.segments:
            if 130.0 <= seg.x0 <= 215.0 and (RE_ART_NUM_TOKEN.match(seg.text) or RE_ART_NUM_INLINE.match(seg.text)):
                art_col_xs.append(seg.x0)
            elif seg.x0 < 130.0 and RE_STACKED_MADDE.match(seg.text) and (seg.bold or len(seg.text) < 28):
                stacked_madde_count += 1
            if 45.0 <= seg.x0 <= 145.0 and seg.x1 <= 160.0 and len(row.segments) >= 2:
                gutter_lines += 1

    if len(art_col_xs) >= 3 and (len(art_col_xs) >= stacked_madde_count or gutter_lines >= 3):
        art_col_xs.sort()
        median_x = art_col_xs[len(art_col_xs) // 2]
        return (LayoutArchetype.P1_THREE_ZONE, median_x)

    if stacked_madde_count >= 3:
        return (LayoutArchetype.P2_STACKED_HEADING, 106.0)

    if art_col_xs:
        art_col_xs.sort()
        return (LayoutArchetype.P1_THREE_ZONE, art_col_xs[len(art_col_xs) // 2])

    return (LayoutArchetype.P2_STACKED_HEADING, 106.0)


def _extract_header_metadata(
    rows: list[VisualRow],
    hint_title: Optional[str],
    hint_category: Optional[InstrumentCategory],
    source_url: Optional[str],
    filename: str,
) -> dict:
    """Extract Law Number / Fasıl, Title, Category, Consolidation Summary, Amendment History, Enabling Laws."""
    # Gather text from first 4 pages (or up to first '1.' article body)
    preamble_lines: list[str] = []
    toc_expected = 0
    in_toc = False
    body_start_row_idx = 0

    for idx, row in enumerate(rows[:260]):
        full_line = clean_whitespace(" ".join(s.text for s in row.segments))
        if not full_line:
            continue

        if RE_TOC_TITLE.search(full_line) and row.page <= 4:
            in_toc = True
            continue

        if in_toc:
            if re.match(r"^(?:Geçici\s+)?Madde\s+\d+", full_line, re.I):
                toc_expected += 1
                continue
            # Detect end of TOC: 'Sayı:', 'BÖLÜM', 'Kısa İsim 1.', 'aşağıdaki Yasayı yapar'
            if (
                re.search(r"^(?:Sayı\s*:|KÖYLERDEKİ|Kuzey\s+Kıbrıs\s+Türk\s+Cumhuriyeti\s+Cumhuriyet\s+Meclisi)", full_line, re.I)
                or re.search(r"\b1\.\s+Bu\s+(?:Yasa|Tüzük|Yönetmelik)", full_line)
                or (row.page > 1 and re.match(r"^[A-ZÇĞİÖŞÜ\s\(\)\-]{10,}$", full_line) and "KISIM" not in full_line and "BÖLÜM" not in full_line and not re.search(r"\.\.\.\.", full_line))
            ):
                in_toc = False
                body_start_row_idx = idx
            else:
                # Could still be wrapped TOC line (e.g. dotted leader '..... 28' or KISIM in TOC)
                if re.search(r"\.{4,}\s*\d+$", full_line) or row.page <= 6 and "KISIM" in full_line.upper():
                    continue
                if re.match(r"^Madde\s+\d+", full_line, re.I):
                    toc_expected += 1
                    continue

        if not in_toc:
            # Stop collecting header once Article 1 starts
            if any(
                (130 <= s.x0 <= 215 and s.text in ("1.", "1-"))
                or re.match(r"^Madde\s+1\b", s.text, re.I)
                for s in row.segments
            ):
                if body_start_row_idx == 0:
                    body_start_row_idx = max(0, idx - 1)
                break
            preamble_lines.append(full_line)

    preamble_text = "\n".join(preamble_lines)

    # Detect law number (e.g. 'Sayı: 25/1993' or from hint_title '25/1993 SAYILI ...')
    law_number: Optional[str] = None
    year: Optional[int] = None
    fasil_number: Optional[int] = None

    m_say = re.search(r"Sayı\s*[:.]?\s*(\d{1,3})\s*/\s*(\d{4})", preamble_text, re.I)
    if m_say:
        law_number = normalize_law_number(m_say.group(1), m_say.group(2))
        year = int(m_say.group(2))
    elif hint_title:
        m_ht = re.search(r"\b(\d{1,3})\s*/\s*(\d{4})\b", hint_title)
        if m_ht:
            law_number = normalize_law_number(m_ht.group(1), m_ht.group(2))
            year = int(m_ht.group(2))

    # Detect Fasıl / Bölüm (only if NOT a Tüzük referencing its parent Fasıl!)
    is_tuzuk_hint = (
        hint_category == InstrumentCategory.TUZUK
        or (hint_title and re.search(r"TÜZÜ[ĞG]|TUZUK", hint_title, re.I))
        or re.search(r"TÜZÜĞÜ|Altında\s+Yapılan\s+Tüzük", preamble_text[:600], re.I)
    )
    if not is_tuzuk_hint:
        m_fas = re.search(r"\b(?:FASIL|Fasıl|BÖLÜM|Bölüm)\s*(\d{1,3})\b", (hint_title or "") + "\n" + preamble_text[:400])
        if m_fas:
            fasil_number = int(m_fas.group(1))

    # Category inference
    category = hint_category or InstrumentCategory.YASA
    if category == InstrumentCategory.YASA and fasil_number is not None and not law_number:
        category = InstrumentCategory.FASIL
    elif is_tuzuk_hint and not hint_category:
        category = InstrumentCategory.TUZUK

    # Extract consolidation summary & amendment history from preamble
    consolidated_summary: Optional[str] = None
    amendment_history: list[AmendmentEvent] = []
    seen_amends: set[str] = set()

    m_cons = re.search(
        r"\[([^\]]{10,6000}?(?:Birleştirilmiş|Değiştirilmiş|Değişiklik)[^\]]{0,150})\]",
        preamble_text,
        re.I | re.S,
    )
    if not m_cons:
        m_cons = re.search(
            r"\(([^)]{5,3500}?(?:Birleştirilmiş|Değiştirilmiş|Değişiklik)[^)]{0,150})\)",
            preamble_text,
            re.I | re.S,
        )
    if m_cons:
        consolidated_summary = clean_whitespace(m_cons.group(1))
        # Parse Tüzük A.E. history entries: (29.4.2014 – R.G. 105 – EK III – A.E.290)
        for ma in re.finditer(
            r"(\d{1,2}\.\d{1,2}\.\d{4})\s*[–\-]\s*R\.?G\.?\s*(\d*)\s*[–\-]\s*EK\s*[IVX]+\s*[–\-]\s*A\.?E\.?\s*(\d+)",
            consolidated_summary,
            re.I,
        ):
            dt_iso = parse_turkish_date(ma.group(1))
            yr = dt_iso[:4] if dt_iso else "2000"
            ae_norm = f"{int(ma.group(3))}/{yr}"
            ref = f"AE:{ae_norm}"
            if ref not in seen_amends:
                seen_amends.add(ref)
                amendment_history.append(
                    AmendmentEvent(
                        instrument_ref=ref,
                        label=f"A.E.{ae_norm}",
                        resmi_gazete_date=dt_iso,
                        resmi_gazete_no=ma.group(2) or None,
                    )
                )
        # Parse Law amendment numbers: 58/1995, 5/2006, 71/2026
        for ml in re.finditer(r"\b(\d{1,3})/(\d{4})\b", consolidated_summary):
            ln = normalize_law_number(ml.group(1), ml.group(2))
            if ln == law_number:
                continue
            ref = f"YASA:{ln}"
            if ref not in seen_amends:
                seen_amends.add(ref)
                amendment_history.append(AmendmentEvent(instrument_ref=ref, label=ln))

    # Determine canonical Title
    title = clean_whitespace(hint_title or "")
    # Reject broken DNN anchor titles like 'YASASI', '1', '☑️', ''
    if len(title) < 6 or re.match(r"^(?:YASASI|TÜZÜĞÜ|\d+|[^\w]+)$", title, re.I):
        # Extract from preamble uppercase title line
        for ln in preamble_lines[:15]:
            if len(ln) >= 6 and not RE_TOC_TITLE.search(ln) and not re.match(r"^Sayı\s*:", ln, re.I) and not ln.startswith("(") and not ln.startswith("["):
                title = ln
                break
        if not title:
            title = Path(filename).stem.replace("_", " ").replace("-", " ").strip()

    # Enabling laws for Tüzük / Yönetmelik
    enabling_keys, enabling_art, enabling_clause = ([], None, None)
    if category in (InstrumentCategory.TUZUK, InstrumentCategory.YONETMELIK, InstrumentCategory.EMIRNAME):
        enabling_keys, enabling_art, enabling_clause = extract_enabling_laws(preamble_text)

    # Consolidation date (latest R.G. date from history or filename date)
    dates = [ev.resmi_gazete_date for ev in amendment_history if ev.resmi_gazete_date]
    fn_date = parse_turkish_date(filename)
    if fn_date:
        dates.append(fn_date)
    last_amended_date = max(dates) if dates else None

    # Enacting authority
    enacting_authority = None
    if re.search(r"Cumhuriyet\s+Meclisi", preamble_text, re.I):
        enacting_authority = "KKTC Cumhuriyet Meclisi"
    elif re.search(r"Bakanlar\s+Kurulu", preamble_text, re.I):
        enacting_authority = "KKTC Bakanlar Kurulu"

    return {
        "title": title,
        "category": category,
        "law_number": law_number,
        "fasil_number": fasil_number,
        "year": year,
        "consolidated_summary": consolidated_summary,
        "amendment_history": amendment_history,
        "enabling_law_keys": enabling_keys,
        "enabling_article_ref": enabling_art,
        "enabling_clause_text": enabling_clause,
        "last_amended_date": last_amended_date,
        "enacting_authority": enacting_authority,
        "toc_expected": toc_expected if toc_expected > 0 else None,
        "body_start_row_idx": body_start_row_idx,
    }


def _append_body_line_to_article(
    art: ArticleNode,
    text: str,
    x0: float,
    page: int,
    pending_margin: list[MarginalAnnotation],
) -> None:
    """Append a structured body line into an ArticleNode's hierarchical ClauseNode tree."""
    txt = clean_whitespace(text)
    if not txt:
        return

    # Helper to attach any Y-aligned marginal annotations to the newly created/active node
    def attach_margin(node: ClauseNode):
        if pending_margin:
            for ann in pending_margin:
                ann.clause_path = node.path
                node.marginal_annotations.append(ann)
            pending_margin.clear()

    # Check Fıkra (1), (2), ...
    mf = RE_FIKRA_PREFIX.match(txt)
    if mf and x0 < 235:
        lbl = f"({mf.group('lbl')})"
        rest = mf.group("rest").strip()
        # Handle inline nested bent right after fıkra: e.g. "(1) (A) Kuzey Kıbrıs..." or "(1) (a) Bu Yasanın..."
        sub_child = None
        mb_u = RE_BENT_UPPER.match(rest)
        mb_l = RE_BENT_LOWER.match(rest) if not mb_u else None
        if mb_u:
            b_lbl = f"({mb_u.group('lbl')})"
            sub_child = ClauseNode(
                node_type="bent",
                label=b_lbl,
                path=f"f{mf.group('lbl')}.b{mb_u.group('lbl')}",
                text=mb_u.group("rest").strip(),
                source_page=page,
            )
            rest = ""
        elif mb_l:
            b_lbl = f"({mb_l.group('lbl')})"
            sub_child = ClauseNode(
                node_type="bent",
                label=b_lbl,
                path=f"f{mf.group('lbl')}.b{mb_l.group('lbl')}",
                text=mb_l.group("rest").strip(),
                source_page=page,
            )
            rest = ""

        node = ClauseNode(
            node_type="fikra",
            label=lbl,
            path=f"f{mf.group('lbl')}",
            text=rest,
            source_page=page,
        )
        attach_margin(node)
        if sub_child:
            node.children.append(sub_child)
        art.clauses.append(node)
        return

    # Check Alt-bent Roman (i), (ii), (iii), (ı), (ıı)
    mr = RE_ALTBENT_ROMAN.match(txt)
    if mr and x0 >= 220:
        lbl = f"({mr.group('lbl')})"
        rest = mr.group("rest").strip()
        parent = art.clauses[-1] if art.clauses else None
        target_parent = parent.children[-1] if (parent and parent.children and parent.children[-1].node_type == "bent") else parent
        prefix = target_parent.path if target_parent else "root"
        node = ClauseNode(
            node_type="alt_bent",
            label=lbl,
            path=f"{prefix}.a{mr.group('lbl')}",
            text=rest,
            source_page=page,
        )
        attach_margin(node)
        if target_parent:
            target_parent.children.append(node)
        else:
            art.clauses.append(node)
        return

    # Check Bent (A), (B), (Ç) or (a), (b), (ç)
    mb_u = RE_BENT_UPPER.match(txt)
    mb_l = RE_BENT_LOWER.match(txt) if not mb_u else None
    if (mb_u or mb_l) and x0 >= 195:
        m_b = mb_u or mb_l
        assert m_b is not None
        lbl_char = m_b.group("lbl")
        lbl = f"({lbl_char})"
        rest = m_b.group("rest").strip()
        # Handle inline alt-bent right after bent: "(c) (i) herhangi bir muhtarı..."
        sub_alt = None
        m_sub_r = RE_ALTBENT_ROMAN.match(rest)
        if m_sub_r:
            sub_alt = ClauseNode(
                node_type="alt_bent",
                label=f"({m_sub_r.group('lbl')})",
                path="",
                text=m_sub_r.group("rest").strip(),
                source_page=page,
            )
            rest = ""
        parent = art.clauses[-1] if (art.clauses and art.clauses[-1].node_type in ("fikra", "paragraph")) else None
        # Nested lowercase bent inside uppercase bent (e.g. Cezaevi Tüzüğü m.149(4)(A)(a))
        if mb_l and parent and parent.children and parent.children[-1].node_type == "bent" and parent.children[-1].label and parent.children[-1].label[1].isupper():
            grand = parent.children[-1]
            node = ClauseNode(
                node_type="alt_bent",
                label=lbl,
                path=f"{grand.path}.a{lbl_char}",
                text=rest,
                source_page=page,
            )
            attach_margin(node)
            grand.children.append(node)
            return

        prefix = parent.path if parent else "root"
        node = ClauseNode(
            node_type="bent",
            label=lbl,
            path=f"{prefix}.b{lbl_char}",
            text=rest,
            source_page=page,
        )
        attach_margin(node)
        if sub_alt:
            sub_alt.path = f"{node.path}.a{m_sub_r.group('lbl')}"
            node.children.append(sub_alt)
        if parent:
            parent.children.append(node)
        else:
            art.clauses.append(node)
        return

    # Check Tefsir definition line starting with quotes ("Çocuk", ...)
    if re.match(r'^[“"«][^”"»]{2,70}[”"»]\s*[,;:\-–]', txt):
        term_m = re.match(r'^[“"«]([^”"»]+)[”"»]', txt)
        t_key = slugify(term_m.group(1), max_len=32) if term_m else f"d{len(art.clauses)}"
        parent = art.clauses[-1] if (art.clauses and art.clauses[-1].node_type == "fikra") else None
        prefix = parent.path if parent else "root"
        node = ClauseNode(
            node_type="definition",
            path=f"{prefix}.def:{t_key}",
            text=txt,
            defined_term=term_m.group(1).strip() if term_m else None,
            source_page=page,
        )
        attach_margin(node)
        if parent:
            parent.children.append(node)
        else:
            art.clauses.append(node)
        return

    # Check Proviso ("Ancak, ...", "Yine ancak, ...")
    if RE_PROVISO.match(txt):
        parent = art.clauses[-1] if art.clauses else None
        idx = len(parent.children) if parent else len(art.clauses)
        node = ClauseNode(
            node_type="proviso",
            path=f"{parent.path}.prov{idx}" if parent else f"prov{idx}",
            text=txt,
            source_page=page,
        )
        attach_margin(node)
        if parent:
            parent.children.append(node)
        else:
            art.clauses.append(node)
        return

    # Continuation line -> append cleanly to the deepest open leaf clause!
    if not art.clauses:
        node = ClauseNode(node_type="paragraph", path="p0", text=txt, source_page=page)
        attach_margin(node)
        art.clauses.append(node)
        return

    target = art.clauses[-1]
    if target.children:
        last_ch = target.children[-1]
        if last_ch.children:
            target = last_ch.children[-1]
        else:
            target = last_ch

    # If a pending marginal amendment landed on a non-prefix paragraph line, attach to current leaf
    attach_margin(target)
    target.text = dehyphenate_join([target.text, txt]) if target.text else txt


def _clauses_to_plain_text(clauses: list[ClauseNode]) -> str:
    parts: list[str] = []

    def walk(nodes: list[ClauseNode]):
        for n in nodes:
            if n.table_rows:
                for r in n.table_rows:
                    parts.append(" | ".join(r))
            else:
                prefix = f"{n.label} " if n.label else ""
                if prefix or n.text:
                    parts.append(f"{prefix}{n.text}".strip())
            if n.children:
                walk(n.children)

    walk(clauses)
    return "\n".join(parts)


def _parse_p1_three_zone(
    rows: list[VisualRow],
    art_col_x: float,
    meta: dict,
) -> tuple[list[StructuralDivision], list[ArticleNode], list[AmendmentEvent]]:
    """Parse P1 3-Zone KKTC Statutes/Regulations with Y-aligned marginal notes and scoped amendment blocks."""
    divisions: list[StructuralDivision] = []
    articles: list[ArticleNode] = []
    amendment_history: list[AmendmentEvent] = list(meta["amendment_history"])
    doc_amend_nums: set[str] = {
        ev.label.replace("A.E.", "") for ev in amendment_history
    }

    margin_max_x = min(158.0, art_col_x - 8.0)
    body_min_x = art_col_x + 22.0

    current_div_id: Optional[str] = None
    mode = "MAIN"  # MAIN | SCHEDULE | AMENDMENT_BLOCK
    current_amend_scope: Optional[str] = None
    current_amend_rg_date: Optional[str] = None

    current_art: Optional[ArticleNode] = None
    current_art_margin_lines: list[tuple[str, Optional[int]]] = []
    art_started_clauses_count = 0
    seen_anchors: set[str] = set()

    def unique_anchor(base: str) -> str:
        if base not in seen_anchors:
            seen_anchors.add(base)
            return base
        k = 2
        while f"{base}-{k}" in seen_anchors:
            k += 1
        ans = f"{base}-{k}"
        seen_anchors.add(ans)
        return ans

    def finalize_current_article():
        nonlocal current_art, current_art_margin_lines
        if current_art is None:
            return
        if current_art_margin_lines:
            m_title, m_anns = parse_margin_block(current_art_margin_lines, doc_amend_nums)
            if m_title and not current_art.marginal_title:
                current_art.marginal_title = m_title
            current_art.marginal_annotations.extend(m_anns)
            current_art_margin_lines = []

        current_art.plain_text = _clauses_to_plain_text(current_art.clauses)
        # Detect repealed article (Mülga)
        if not current_art.marginal_title and len(current_art.plain_text) < 220 and RE_REPEALED_BODY.search(current_art.plain_text):
            current_art.is_repealed = True
            current_art.repealed_by_raw = current_art.plain_text.strip()
        # Check Geçici Madde label from marginal lines
        if current_art.article_type == ArticleType.STANDARD and current_art.marginal_title:
            if re.search(r"Geçici\s+Kurallar|Geçici\s+Madde", current_art.marginal_title, re.I) and current_art.number_int <= 10 and len(articles) > 5:
                current_art.article_type = ArticleType.PROVISIONAL
        articles.append(current_art)
        current_art = None

    start_idx = meta.get("body_start_row_idx", 0)
    # Find the exact row where Article 1 begins (skipping TOC)
    for i in range(start_idx, len(rows)):
        row = rows[i]
        has_art1 = any(
            135.0 <= s.x0 <= 215.0 and (s.text in ("1.", "1-") or re.match(r"^1[.\-]\s+", s.text))
            for s in row.segments
        )
        if has_art1:
            start_idx = max(0, i - 3)
            break

    editorial_footnotes: dict[str, str] = {}

    for row in rows[start_idx:]:
        row_text = clean_whitespace(" ".join(s.text for s in row.segments))
        if not row_text:
            continue

        # Detect editorial footnote definition line: "(+) 10'uncu maddenin..." or "NOT: (*) işareti..."
        if re.match(r"^(?:\(\+\)|\(\*\)|NOT\s*:\s*\(\*\))", row_text):
            if re.search(r"dönüştürülmüştür|güncelleştirme\s+önerisi", row_text, re.I):
                key = "(+)" if "(+)" in row_text[:8] else "(*)"
                editorial_footnotes[key] = row_text
                continue
        if re.match(r"^-{10,}$", row_text):
            continue

        # Detect End-of-Document Amendment Transitional/Entry Block
        if RE_AMENDMENT_BLOCK_START.search(row_text) and len(articles) >= 2:
            finalize_current_article()
            mode = "AMENDMENT_BLOCK"
            div_id = f"div-{len(divisions) + 1}"
            divisions.append(
                StructuralDivision(
                    id_key=div_id,
                    division_type=DivisionType.DEGISIKLIK_GECICI_BLOK,
                    title=row_text.rstrip(":"),
                    order_index=len(divisions),
                )
            )
            current_div_id = div_id
            continue

        # Inside AMENDMENT_BLOCK, detect each amending law sub-header
        if mode == "AMENDMENT_BLOCK":
            m_sub = RE_AMENDMENT_SUBHEADER.search(row_text)
            if m_sub and (any(s.bold for s in row.segments) or "Maddesi" in row_text):
                finalize_current_article()
                rg_dt = parse_turkish_date(row_text)
                if m_sub.group("law"):
                    current_amend_scope = m_sub.group("law")
                elif m_sub.group("ae"):
                    yr = rg_dt[:4] if rg_dt else "2000"
                    current_amend_scope = f"A.E.{int(m_sub.group('ae'))}/{yr}"
                current_amend_rg_date = rg_dt
                # Enrich amendment_history with R.G. date if found!
                for ev in amendment_history:
                    if ev.label == current_amend_scope and rg_dt and not ev.resmi_gazete_date:
                        ev.resmi_gazete_date = rg_dt
                continue

        # Detect Schedule / CETVEL / EK I heading (centered, after main articles started)
        if mode != "AMENDMENT_BLOCK" and len(articles) >= 2:
            first_seg = row.segments[0]
            centered_segs = [s for s in row.segments if s.x0 >= 180 and RE_SCHEDULE_HEADING.match(s.text)]
            if centered_segs and len(row_text) < 48:
                finalize_current_article()
                mode = "SCHEDULE"
                sched_title = clean_whitespace(" ".join(s.text for s in centered_segs)).strip('“”"')
                anchor = unique_anchor(f"cetvel-{slugify(sched_title, max_len=24)}")
                margin_pre = [s for s in row.segments if s.x0 < margin_max_x]
                _, m_anns = parse_margin_block([(s.text, row.page) for s in margin_pre], doc_amend_nums)
                current_art = ArticleNode(
                    anchor_id=anchor,
                    article_type=ArticleType.SCHEDULE,
                    division_id_key=current_div_id,
                    number_raw=sched_title,
                    number_int=len(articles) + 1,
                    order_index=len(articles),
                    marginal_title=sched_title,
                    marginal_annotations=m_anns,
                    clauses=[ClauseNode(node_type="table", path="tbl0", text="", table_rows=[], source_page=row.page)],
                    source_page_start=row.page,
                    source_page_end=row.page,
                )
                continue

        # Handle rows inside SCHEDULE mode
        if mode == "SCHEDULE" and current_art is not None:
            current_art.source_page_end = row.page
            # Check if a new sub-schedule like 'Ek C', 'CETVEL E' starts
            if any(s.x0 >= 180 and RE_SCHEDULE_HEADING.match(s.text) for s in row.segments) and len(row_text) < 48:
                finalize_current_article()
                sched_title = row_text.strip('“”"')
                anchor = unique_anchor(f"cetvel-{slugify(sched_title, max_len=24)}")
                current_art = ArticleNode(
                    anchor_id=anchor,
                    article_type=ArticleType.SCHEDULE,
                    division_id_key=current_div_id,
                    number_raw=sched_title,
                    number_int=len(articles) + 1,
                    order_index=len(articles),
                    marginal_title=sched_title,
                    clauses=[ClauseNode(node_type="table", path="tbl0", text="", table_rows=[], source_page=row.page)],
                    source_page_start=row.page,
                    source_page_end=row.page,
                )
                continue

            # Extract row cells by X segments (excluding margin amendment note)
            row_cells: list[str] = []
            for s in row.segments:
                if s.x0 < margin_max_x and classify_margin_line(s.text, doc_amend_nums, row.page)[0] == "ANNOTATION":
                    _, m_anns = parse_margin_block([(s.text, row.page)], doc_amend_nums)
                    current_art.marginal_annotations.extend(m_anns)
                else:
                    row_cells.append(s.text)
            if row_cells and current_art.clauses and current_art.clauses[0].table_rows is not None:
                current_art.clauses[0].table_rows.append(row_cells)
            continue

        # Partition segments on this row into Left Margin, Article No, and Body
        margin_segs: list[VisualSeg] = []
        art_num_seg: Optional[VisualSeg] = None
        art_num_override: Optional[str] = None
        body_segs: list[VisualSeg] = []

        for seg in row.segments:
            if seg.x0 < margin_max_x and seg.x1 <= max(art_col_x, 162.0) + 6:
                margin_segs.append(seg)
            elif margin_max_x <= seg.x0 <= body_min_x + 12 and art_num_seg is None and RE_ART_NUM_TOKEN.match(seg.text):
                art_num_seg = seg
                art_num_override = seg.text.rstrip(".-").strip()
            elif margin_max_x <= seg.x0 <= body_min_x + 12 and art_num_seg is None and RE_ART_NUM_INLINE.match(seg.text):
                m_in = RE_ART_NUM_INLINE.match(seg.text)
                assert m_in is not None
                cand_num, _ = parse_article_number(m_in.group("num").strip())
                # Guard against body numbers like '500.- TL' or '1995-' jumping wildly past current sequence
                last_std = max((a.number_int for a in articles if a.article_type == ArticleType.STANDARD), default=0)
                if mode == "MAIN" and last_std > 0 and cand_num > last_std + 25:
                    body_segs.append(seg)
                    continue
                art_num_seg = seg
                art_num_override = m_in.group("num").strip()
                rest_txt = m_in.group("rest").strip()
                if rest_txt:
                    body_segs.append(
                        VisualSeg(
                            page=seg.page,
                            x0=max(seg.x0 + 22.0, body_min_x),
                            y0=seg.y0,
                            x1=seg.x1,
                            y1=seg.y1,
                            text=rest_txt,
                            bold=seg.bold,
                            italic=seg.italic,
                            font_size=seg.font_size,
                        )
                    )
            else:
                body_segs.append(seg)

        # Detect Centered Structural Division Headings (BİRİNCİ KISIM, I. KISIM, CEZAEVİ TABİBİ, (a) Yargılama...)
        if not margin_segs and not art_num_seg and len(body_segs) == 1:
            bseg = body_segs[0]
            center_x = (bseg.x0 + bseg.x1) / 2.0
            is_centered = abs(center_x - row.page_width / 2.0) < 70.0 and bseg.x0 > 180.0
            if is_centered and (
                RE_KISIM_HEADING.match(bseg.text)
                or (bseg.text.isupper() and len(bseg.text) >= 5 and len(bseg.text) < 75 and not bseg.text.endswith("."))
                or re.match(r"^\([a-z]\)\s+[A-ZÇĞİÖŞÜ]", bseg.text)
            ):
                # Merge subtitle line right under KISIM heading (e.g. 'BİRİNCİ KISIM' -> 'Genel Kurallar')
                if RE_KISIM_HEADING.match(bseg.text):
                    finalize_current_article()
                    div_id = f"div-{len(divisions) + 1}"
                    divisions.append(
                        StructuralDivision(
                            id_key=div_id,
                            division_type=DivisionType.KISIM if "KISIM" in bseg.text.upper() else DivisionType.BOLUM,
                            number_label=bseg.text,
                            title=bseg.text,
                            order_index=len(divisions),
                        )
                    )
                    current_div_id = div_id
                    continue
                elif divisions and current_art is None and divisions[-1].title == divisions[-1].number_label:
                    divisions[-1].title = bseg.text
                    continue
                else:
                    finalize_current_article()
                    div_id = f"div-{len(divisions) + 1}"
                    divisions.append(
                        StructuralDivision(
                            id_key=div_id,
                            division_type=DivisionType.ALT_BOLUM,
                            title=bseg.text,
                            order_index=len(divisions),
                        )
                    )
                    current_div_id = div_id
                    continue
            # Also catch centered title-case subtitle immediately following KISIM (e.g. 'Genel Kurallar', 'Yasa Yolu ile Yurttaşlığın Kazanılması')
            if is_centered and current_art is None and divisions:
                if divisions[-1].title == divisions[-1].number_label:
                    divisions[-1].title = bseg.text
                elif len(divisions[-1].title) < 80:
                    divisions[-1].title = f"{divisions[-1].title} {bseg.text}"
                continue

        # NEW ARTICLE DETECTED!
        if art_num_seg is not None:
            finalize_current_article()
            num_clean = art_num_override or art_num_seg.text.rstrip(".-").strip()
            num_int, num_suf = parse_article_number(num_clean)

            # Determine ArticleType & Scoped Anchor
            margin_preview = " ".join(s.text for s in margin_segs)
            is_provisional = bool(re.search(r"Geçici\s+Madde", margin_preview, re.I))
            is_entry = bool(re.search(r"Yürürlüğe\s+Giriş", margin_preview, re.I))

            if mode == "AMENDMENT_BLOCK":
                a_type = ArticleType.AMENDMENT_PROVISIONAL if is_provisional else ArticleType.AMENDMENT_ENTRY_INTO_FORCE
                scope_slug = slugify(current_amend_scope or "degisiklik", max_len=24)
                kind_slug = "gecici-madde" if is_provisional else "yururluk-madde"
                anchor = unique_anchor(f"degisiklik-{scope_slug}-{kind_slug}-{num_clean}")
            elif is_provisional:
                a_type = ArticleType.PROVISIONAL
                anchor = unique_anchor(f"gecici-madde-{num_clean}")
            else:
                a_type = ArticleType.STANDARD
                anchor = unique_anchor(f"madde-{num_clean}")

            current_art = ArticleNode(
                anchor_id=anchor,
                article_type=a_type,
                division_id_key=current_div_id,
                scoped_amendment_law=current_amend_scope if mode == "AMENDMENT_BLOCK" else None,
                scoped_amendment_rg_date=current_amend_rg_date if mode == "AMENDMENT_BLOCK" else None,
                number_raw=f"Geçici Madde {num_clean}" if is_provisional else num_clean,
                number_int=num_int,
                number_suffix=num_suf,
                order_index=len(articles),
                source_page_start=row.page,
                source_page_end=row.page,
            )
            current_art_margin_lines = [(s.text, row.page) for s in margin_segs]
            art_started_clauses_count = 0

            if body_segs:
                body_txt = clean_whitespace(" ".join(s.text for s in body_segs))
                _append_body_line_to_article(current_art, body_txt, body_segs[0].x0, row.page, [])
                art_started_clauses_count = len(current_art.clauses)
            continue

        # CONTINUATION OF CURRENT ARTICLE
        if current_art is not None:
            current_art.source_page_end = row.page

            # Classify left-margin segments on continuation rows:
            # Are they still part of the article's top marginal title/annotations, OR a Y-bound sub-clause amendment?
            subclause_margin_anns: list[MarginalAnnotation] = []
            if margin_segs:
                # Check if body on this row starts a NEW sub-clause ((2), (A), (a), "Çocuk", etc.)
                body_txt_preview = clean_whitespace(" ".join(s.text for s in body_segs))
                is_new_subclause = bool(
                    body_segs
                    and (
                        RE_FIKRA_PREFIX.match(body_txt_preview)
                        or RE_BENT_UPPER.match(body_txt_preview)
                        or RE_BENT_LOWER.match(body_txt_preview)
                        or RE_ALTBENT_ROMAN.match(body_txt_preview)
                        or re.match(r'^[“"«][^”"»]{2,70}[”"»]\s*[,;:\-–]', body_txt_preview)
                    )
                )
                for mseg in margin_segs:
                    kind, ann = classify_margin_line(mseg.text, doc_amend_nums, source_page=row.page)
                    if kind == "ANNOTATION" and ann is not None and (is_new_subclause or len(current_art.clauses) >= 2 or (current_art.clauses and len(current_art.clauses[0].children) >= 1)):
                        subclause_margin_anns.append(ann)
                    else:
                        current_art_margin_lines.append((mseg.text, row.page))

            if body_segs:
                body_txt = clean_whitespace(" ".join(s.text for s in body_segs))
                _append_body_line_to_article(current_art, body_txt, body_segs[0].x0, row.page, subclause_margin_anns)
            elif subclause_margin_anns:
                current_art.marginal_annotations.extend(subclause_margin_anns)

    finalize_current_article()

    # Bind editorial footnote explanations ((+), (*)) to matching annotations
    if editorial_footnotes:
        for art in articles:
            for ann in art.marginal_annotations:
                if ann.raw_text in editorial_footnotes:
                    ann.editorial_footnote = editorial_footnotes[ann.raw_text]
            for cl in art.clauses:
                for ann in cl.marginal_annotations:
                    if ann.raw_text in editorial_footnotes:
                        ann.editorial_footnote = editorial_footnotes[ann.raw_text]

    return divisions, articles, amendment_history


def _parse_p2_stacked(rows: list[VisualRow], meta: dict) -> tuple[list[StructuralDivision], list[ArticleNode]]:
    """Parse Archetype P2 stacked inline heading layout (e.g. KKTC Anayasası)."""
    divisions: list[StructuralDivision] = []
    articles: list[ArticleNode] = []
    current_div_id: Optional[str] = None
    current_art: Optional[ArticleNode] = None
    pending_heading_lines: list[str] = []
    seen_anchors: set[str] = set()

    # Skip TOC pages (dotted leaders '........ 28')
    body_rows = [
        r for r in rows
        if not re.search(r"\.{5,}\s*\d+$", " ".join(s.text for s in r.segments))
    ]

    def flush_art():
        nonlocal current_art
        if current_art is not None:
            current_art.plain_text = _clauses_to_plain_text(current_art.clauses)
            articles.append(current_art)
            current_art = None

    for row in body_rows:
        txt = clean_whitespace(" ".join(s.text for s in row.segments))
        if not txt:
            continue
        is_bold = all(s.bold for s in row.segments)
        x0 = row.segments[0].x0
        center_x = (row.segments[0].x0 + row.segments[-1].x1) / 2.0
        is_centered = abs(center_x - row.page_width / 2.0) < 75.0

        # Detect 'Madde 15' or 'Geçici Madde 1'
        m_art = RE_STACKED_MADDE.match(txt)
        if m_art and (is_bold or len(txt) < 35) and not re.search(r"\.{3,}", txt):
            flush_art()
            is_prov = bool(m_art.group("gecici"))
            num_clean = m_art.group("num")
            num_int, num_suf = parse_article_number(num_clean)
            base_anchor = f"gecici-madde-{num_clean}" if is_prov else f"madde-{num_clean}"
            anchor = base_anchor
            k = 2
            while anchor in seen_anchors:
                anchor = f"{base_anchor}-{k}"
                k += 1
            seen_anchors.add(anchor)

            m_title = dehyphenate_join(pending_heading_lines) if pending_heading_lines else None
            pending_heading_lines = []

            current_art = ArticleNode(
                anchor_id=anchor,
                article_type=ArticleType.PROVISIONAL if is_prov else ArticleType.STANDARD,
                division_id_key=current_div_id,
                number_raw=f"Geçici Madde {num_clean}" if is_prov else num_clean,
                number_int=num_int,
                number_suffix=num_suf,
                order_index=len(articles),
                marginal_title=m_title,
                source_page_start=row.page,
                source_page_end=row.page,
            )
            rest = m_art.group("rest").strip()
            if rest:
                _append_body_line_to_article(current_art, rest, x0 + 90, row.page, [])
            continue

        # Detect centered Kısım / Bölüm heading
        if is_centered and is_bold and (RE_KISIM_HEADING.match(txt) or (txt.startswith("(") and txt.endswith(")"))):
            flush_art()
            pending_heading_lines = []
            if txt.startswith("(") and divisions:
                divisions[-1].title = f"{divisions[-1].title} {txt}"
            else:
                div_id = f"div-{len(divisions) + 1}"
                divisions.append(
                    StructuralDivision(
                        id_key=div_id,
                        division_type=DivisionType.KISIM if "KISIM" in txt.upper() else DivisionType.BOLUM,
                        number_label=txt,
                        title=txt,
                        order_index=len(divisions),
                    )
                )
                current_div_id = div_id
            continue

        # Bold non-clause heading right before 'Madde X'
        if is_bold and not RE_FIKRA_PREFIX.match(txt) and not RE_BENT_LOWER.match(txt) and not RE_BENT_UPPER.match(txt) and len(txt) < 110 and not txt.endswith("."):
            pending_heading_lines.append(txt)
            continue

        if current_art is not None:
            pending_heading_lines = []
            current_art.source_page_end = row.page
            # Shift x0 slightly for P2 so _append_body_line_to_article's indent heuristics align cleanly
            _append_body_line_to_article(current_art, txt, x0 + 90.0, row.page, [])

    flush_art()
    return divisions, articles


def parse_pdf_document(
    file_path: str | Path,
    hint_title: Optional[str] = None,
    hint_category: Optional[InstrumentCategory] = None,
    source_url: Optional[str] = None,
) -> MevzuatDocumentAST:
    """Parse a KKTC legislation PDF into a validated canonical MevzuatDocumentAST."""
    path = Path(file_path)
    raw_bytes = path.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    doc = fitz.open(str(path))
    page_count = len(doc)
    rows, total_chars = _extract_visual_rows(doc)
    doc.close()

    archetype, art_col_x = _detect_archetype(rows, total_chars, page_count)
    meta = _extract_header_metadata(rows, hint_title, hint_category, source_url, path.name)

    divisions: list[StructuralDivision] = []
    articles: list[ArticleNode] = []
    amendment_history = list(meta["amendment_history"])

    if archetype == LayoutArchetype.P1_THREE_ZONE:
        divisions, articles, amendment_history = _parse_p1_three_zone(rows, art_col_x, meta)
    elif archetype == LayoutArchetype.P2_STACKED_HEADING:
        divisions, articles = _parse_p2_stacked(rows, meta)
    else:
        # P3 Scanned PDF fallback: preserve raw page placeholder so it's flagged in QA queue
        articles = [
            ArticleNode(
                anchor_id="taranmis-belge",
                number_raw="1",
                number_int=1,
                order_index=0,
                marginal_title="Taranmış Belge (OCR Gerekli)",
                clauses=[
                    ClauseNode(
                        node_type="paragraph",
                        path="p0",
                        text="Bu belge taranmış görüntü PDF formatındadır. Orijinal PDF görüntüleyicisinden inceleyebilirsiniz.",
                        source_page=1,
                    )
                ],
                plain_text="Bu belge taranmış görüntü PDF formatındadır.",
                source_page_start=1,
                source_page_end=max(1, page_count),
            )
        ]

    # Fallback: If P1 yielded 0 articles, retry with P2 stacked parser
    if archetype == LayoutArchetype.P1_THREE_ZONE and len(articles) == 0:
        archetype = LayoutArchetype.P2_STACKED_HEADING
        divisions, articles = _parse_p2_stacked(rows, meta)

    # Extract short title from Article 1 ('Kısa İsim')
    short_title: Optional[str] = None
    if articles:
        a1 = articles[0]
        m_st = re.search(r'[“"]([^”"]{4,120})[”"]\s+olarak\s+isimlendirilir', a1.plain_text)
        if not m_st:
            m_st = re.search(r"Bu\s+(?:Yasa|Tüzük|Yönetmelik),\s+([^.]{4,120}?)\s+olarak\s+isimlendirilir", a1.plain_text)
        if m_st:
            short_title = clean_whitespace(m_st.group(1))

    instrument_key = build_instrument_key(
        category=meta["category"].value,
        title=meta["title"],
        law_number=meta["law_number"],
        fasil_number=meta["fasil_number"],
    )
    slug_base = (
        f"{meta['law_number'].replace('/', '-')}-{meta['title']}"
        if meta["law_number"]
        else (f"fasil-{meta['fasil_number']}-{meta['title']}" if meta["fasil_number"] else meta["title"])
    )
    slug = slugify(slug_base)

    # Extract Tefsir definitions
    defined_terms = extract_defined_terms(articles)

    # Extract citations per article + enabling law citations at document level
    own_title_norm = tr_normalize(short_title or meta["title"])
    doc_citations: list[Citation] = []
    for ek in meta["enabling_law_keys"]:
        doc_citations.append(
            Citation(
                citation_origin=CitationOrigin.ENABLING_CLAUSE,
                citation_scope=CitationScope.EXTERNAL,
                raw_match=meta["enabling_clause_text"] or ek,
                target_instrument_key=ek,
                target_article_anchor=f"madde-{meta['enabling_article_ref']}" if meta["enabling_article_ref"] else None,
            )
        )

    for art in articles:
        art.citations = extract_article_citations(art, instrument_key, own_title_norm)

    # Recompute last_amended_date after amendment_history was enriched from end-of-doc blocks
    all_dates = [ev.resmi_gazete_date for ev in amendment_history if ev.resmi_gazete_date]
    if meta["last_amended_date"]:
        all_dates.append(meta["last_amended_date"])
    last_amended_date = max(all_dates) if all_dates else None

    ast = MevzuatDocumentAST(
        instrument_key=instrument_key,
        slug=slug,
        category=meta["category"],
        law_number=meta["law_number"],
        fasil_number=meta["fasil_number"],
        year=meta["year"],
        title=meta["title"],
        short_title=short_title,
        enacting_authority=meta["enacting_authority"],
        enabling_clause_text=meta["enabling_clause_text"],
        enabling_law_keys=meta["enabling_law_keys"],
        enabling_article_ref=meta["enabling_article_ref"],
        consolidated_summary=meta["consolidated_summary"],
        last_amended_date=last_amended_date,
        version_label=f"{last_amended_date} Birleştirilmiş Metin" if last_amended_date else None,
        source_url=source_url,
        source_file_path=str(path),
        source_format=SourceFormat.PDF,
        layout_archetype=archetype,
        sha256=sha256,
        page_count=page_count,
        amendment_history=amendment_history,
        divisions=divisions,
        articles=articles,
        defined_terms=defined_terms,
        document_citations=doc_citations,
    )
    ast.quality.toc_expected_count = meta.get("toc_expected")
    return ast
