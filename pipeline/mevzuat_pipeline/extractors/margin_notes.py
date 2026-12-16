"""Classifier for KKTC left-margin gutter tokens (Kenar Başlığı, Değişiklik Notları, Kenar Atıfları).

Handles every pattern observed in official KKTC statutes & regulations:
- Amendment Law:    2.52/2026, 3(1).42/2026, 3(2).42/2026, 2.21/2015, 2.3/2022
- Amendment Tüzük:  2.A.E.290/2014, 3(2).A.E.93/2017, 47(1).A.E.290/14, 2.A.E.660/07
- R.G. multi-line:  R.G. / 8.1.1988 / EK III / A.E.8  or  R.G.144 / 31.07.2026 / EK III / A.E.697
- Fasıl / Bölüm:    Fasıl 274, Fasıl 6, .Bölüm 287, Bölüm 100
- External Law Ref: 45/1988, 30/1989, 3/1975, 26/1975 (bare law numbers not in doc's amendment list)
- Schedule Ref:     CETVEL, EK I, EK II, CETVEL E
- Editorial Mark:   (+), (*)
- Marginal Heading: Everything else -> joined cleanly as Kenar Başlığı!
"""

from __future__ import annotations

import re
from typing import Optional

from mevzuat_pipeline.models.ast_schema import (
    MarginalAnnotation,
    MarginalAnnotationType,
)
from mevzuat_pipeline.utils.turkish import (
    clean_whitespace,
    dehyphenate_join,
    normalize_law_number,
    parse_turkish_date,
)

# 1) Tüzük / Amme Enstrümanı amendment: 3(2).A.E.93/2017, 2.A.E.290/14, A.E.290/2014
RE_AE_AMENDMENT = re.compile(
    r"^(?:(?P<clause>\d+[A-Za-z]?(?:\(\d+\))?)\s*\.\s*)?A\.?\s*E\.?\s*(?P<num>\d{1,4})\s*/\s*(?P<yr>\d{2,4})\.?$",
    re.I,
)

# 2) Law amendment with article/clause prefix: 2.52/2026, 3(1).42/2026, 12A(2).15/2018
RE_LAW_AMENDMENT_PREFIXED = re.compile(
    r"^(?P<clause>\d+[A-Za-z]?(?:\(\d+\))?)\s*\.\s*(?P<num>\d{1,3})\s*/\s*(?P<yr>\d{2,4})\.?$"
)

# 3) Bare law number: 45/1988, 09/1971, 3/1975
RE_BARE_LAW_NUM = re.compile(r"^(?P<num>\d{1,3})\s*/\s*(?P<yr>\d{4})\.?$")

# 4) Fasıl / Bölüm ref: Fasıl 274, .Bölüm 287, Fasıl 6, Cap. 154
RE_FASIL_REF = re.compile(
    r"^\.?\s*(?:FASIL|Fasıl|Fasil|BÖLÜM|Bölüm|Bolum|Cap\.?)\s*(?P<fasil>\d+)\.?$",
    re.I,
)

# 5) Schedule ref: CETVEL, EK I, EK II, CETVEL E
RE_SCHEDULE_REF = re.compile(
    r"^(?:CETVEL|Cetvel|EK|Ek)(?:\s+[IVX0-9A-ZÇĞİÖŞÜ]{1,4})?\.?$"
)

# 6) Editorial footnote markers: (+), (*)
RE_EDITORIAL = re.compile(r"^\(\s*[+*]\s*\)$")

# 7) Multi-line R.G. block fragments in margin: R.G. 144 / 31.07.2026 / EK III / A.E.697
RE_RG_FRAGMENT = re.compile(
    r"^(?:R\.?\s*G\.?\s*\d*|\d{1,2}\.\d{1,2}\.\d{2,4}|EK\s+[IVX0-9]+|A\.?\s*E\.?\s*\d+(?:/\d{2,4})?)$",
    re.I,
)


def classify_margin_line(
    line: str,
    doc_amendment_nums: set[str],
    source_page: Optional[int] = None,
) -> tuple[str, Optional[MarginalAnnotation]]:
    """Classify a single left-margin line.

    Returns:
      ("ANNOTATION", MarginalAnnotation) | ("RG_FRAGMENT", None) | ("HEADING", None)
    """
    txt = clean_whitespace(line)
    if not txt:
        return ("EMPTY", None)

    m = RE_AE_AMENDMENT.match(txt)
    if m:
        ae_norm = normalize_law_number(m.group("num"), m.group("yr"))
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.AMENDMENT_TUZUK_AE,
                raw_text=txt,
                amending_instrument_ref=f"AE:{ae_norm}",
                amending_clause_ref=m.group("clause"),
                source_page=source_page,
            ),
        )

    m = RE_LAW_AMENDMENT_PREFIXED.match(txt)
    if m:
        law_norm = normalize_law_number(m.group("num"), m.group("yr"))
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.AMENDMENT_LAW,
                raw_text=txt,
                amending_instrument_ref=f"YASA:{law_norm}",
                amending_clause_ref=m.group("clause"),
                source_page=source_page,
            ),
        )

    m = RE_FASIL_REF.match(txt)
    if m:
        fasil_no = int(m.group("fasil"))
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.MARGINAL_LAW_REF,
                raw_text=txt,
                target_instrument_key=f"FASIL:{fasil_no}",
                source_page=source_page,
            ),
        )

    m = RE_BARE_LAW_NUM.match(txt)
    if m:
        law_norm = normalize_law_number(m.group("num"), m.group("yr"))
        # If this law is listed in this document's consolidation history, treat as AMENDMENT_LAW;
        # otherwise it is an external referenced/repealed law (e.g. 45/1988 in Cezaevi Tüzüğü m.7 or 3/1975 in Yurttaşlık m.26).
        if law_norm in doc_amendment_nums:
            return (
                "ANNOTATION",
                MarginalAnnotation(
                    annotation_type=MarginalAnnotationType.AMENDMENT_LAW,
                    raw_text=txt,
                    amending_instrument_ref=f"YASA:{law_norm}",
                    source_page=source_page,
                ),
            )
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.MARGINAL_LAW_REF,
                raw_text=txt,
                target_instrument_key=f"YASA:{law_norm}",
                source_page=source_page,
            ),
        )

    if RE_SCHEDULE_REF.match(txt):
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.MARGINAL_SCHEDULE_REF,
                raw_text=txt,
                source_page=source_page,
            ),
        )

    if RE_EDITORIAL.match(txt):
        return (
            "ANNOTATION",
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.EDITORIAL_NOTE,
                raw_text=txt,
                source_page=source_page,
            ),
        )

    if RE_RG_FRAGMENT.match(txt):
        return ("RG_FRAGMENT", None)

    return ("HEADING", None)


def parse_margin_block(
    lines: list[tuple[str, Optional[int]]],
    doc_amendment_nums: set[str],
) -> tuple[Optional[str], list[MarginalAnnotation]]:
    """Split a block of left-margin lines into (marginal_title, annotations).

    Merges multi-line R.G. blocks (e.g. 'R.G.144', '31.07.2026', 'EK III', 'A.E.697')
    into a single structured MarginalAnnotation.
    """
    heading_lines: list[str] = []
    annotations: list[MarginalAnnotation] = []
    rg_buf: list[tuple[str, Optional[int]]] = []

    def flush_rg():
        if not rg_buf:
            return
        combined = " ".join(clean_whitespace(x[0]) for x in rg_buf)
        page = rg_buf[0][1]
        rg_date = parse_turkish_date(combined)
        rg_no_m = re.search(r"R\.?\s*G\.?\s*(\d+)", combined, re.I)
        ae_m = re.search(r"A\.?\s*E\.?\s*(\d+)(?:/(\d{2,4}))?", combined, re.I)
        ae_ref = None
        if ae_m:
            yr = ae_m.group(2) or (rg_date[:4] if rg_date else None)
            if yr:
                ae_ref = f"AE:{normalize_law_number(ae_m.group(1), yr)}"
        annotations.append(
            MarginalAnnotation(
                annotation_type=MarginalAnnotationType.AMENDMENT_TUZUK_AE,
                raw_text=combined,
                amending_instrument_ref=ae_ref,
                resmi_gazete_date=rg_date,
                resmi_gazete_no=rg_no_m.group(1) if rg_no_m else None,
                source_page=page,
            )
        )
        rg_buf.clear()

    for txt, page in lines:
        kind, ann = classify_margin_line(txt, doc_amendment_nums, source_page=page)
        if kind == "EMPTY":
            continue
        if kind == "RG_FRAGMENT":
            rg_buf.append((txt, page))
            continue
        flush_rg()
        if kind == "ANNOTATION" and ann is not None:
            annotations.append(ann)
        elif kind == "HEADING":
            # Stop collecting heading lines if it's purely "Geçici Madde" prefix when followed by title
            heading_lines.append(txt)

    flush_rg()

    # Strip trailing period from marginal title if it's a single phrase (common in Colonial Fasıls like 'Toplantıdaki İşlemler.')
    marginal_title = dehyphenate_join(heading_lines) if heading_lines else None
    if marginal_title:
        marginal_title = re.sub(r"^Geçici\s+Madde\s+", "", marginal_title, flags=re.I).strip()
        if marginal_title.endswith(".") and not marginal_title.endswith("v.s.") and not marginal_title.endswith("v.b."):
            marginal_title = marginal_title[:-1].strip()
        if not marginal_title:
            marginal_title = None

    return marginal_title, annotations
