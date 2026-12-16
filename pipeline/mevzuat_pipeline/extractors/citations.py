"""Cross-reference (Atıf) extractor for KKTC legislation.

Extracts:
1. Enabling law (Dayanak Yasa) from Tüzük preambles (e.g. 'Fasıl 286 ve 48/1995 Sayılı Yasalar 4. Madde Altında Yapılan Tüzük').
2. External inline references:
   - Numbered laws: '44/1977 sayılı Tartı ve Ölçüler Yasası'
   - Fasıl / Bölüm references: 'Fasıl 154 Ceza Yasası', 'Bölüm 287'
   - Constitution: 'Anayasa'nın 67'nci maddesi', 'Anayasanın 159'uncu maddesinin (1)'inci fıkrasının (b) bendi'
   - Named law references ('Evlat Edinme Yasası', 'Hukuk Muhakemeleri Usulü Yasası') correlated with marginal refs!
3. Internal inline references:
   - 'bu Yasanın 8'inci maddesinin (1)'inci fıkrasının yalnız (B) ve (C) bendlerindeki'
   - 'bu Tüzüğün 116'ncı, 117'nci ve 118'nci maddelerinde'
   - '58. madde kurallarına', '156'ncı ve 159'uncu maddeler'
   - 'bu Yasaya Ek'li CETVEL'de', 'bu Tüzüğe ekli EK I'de', 'E Cetvelinde'
"""

from __future__ import annotations

import re
from typing import Optional

from mevzuat_pipeline.models.ast_schema import (
    ArticleNode,
    Citation,
    CitationOrigin,
    CitationScope,
    MarginalAnnotationType,
)
from mevzuat_pipeline.utils.turkish import normalize_law_number, tr_normalize

# External numbered law: '44/1977 sayılı Tartı ve Ölçüler Yasası' or '48/1995 Sayılı Yasa'
RE_EXT_NUMBERED_LAW = re.compile(
    r"\b(?P<num>\d{1,3})\s*/\s*(?P<yr>\d{4})\s+[Ss]ayılı\s+(?P<title>(?:[A-ZÇĞİÖŞÜa-zçğıöşü\(\),\-\s]{2,90}?Yasas[ıi][a-zçğıöşü']*)?)",
)

# External Fasıl / Bölüm: 'Fasıl 286', 'Fasıl 154 Ceza Yasası', 'Bölüm 287'
RE_EXT_FASIL = re.compile(
    r"\b(?:FASIL|Fasıl|Fasil|BÖLÜM|Bölüm)\s*(?P<fasil>\d{1,3})\b(?:\s+(?P<title>[A-ZÇĞİÖŞÜ][A-Za-zÇĞİÖŞÜçğıöşü\(\)\s]{2,70}?Yasas[ıi][a-zçğıöşü']*))?",
)

# External Constitution ref: 'Anayasa'nın 67'nci maddesi' or 'Anayasanın 159'uncu maddesi'
RE_EXT_ANAYASA = re.compile(
    r"(?:Kuzey\s+Kıbrıs\s+Türk\s+Cumhuriyeti\s+)?Anayasa(?:'?nın|'?sı'?nın|nın)\s+(?P<art>\d+)['’]?(?:[ıiuü]nc[ıiuü]|nc[ıiuü]|\.)\s+madde",
    re.I,
)

# Named law mention without number: 'Evlat Edinme Yasasındaki', 'Destebanlar Yasası', 'Hukuk Muhakemeleri Usulü Yasasının'
RE_NAMED_LAW = re.compile(
    r"\b(?P<name>(?:[A-ZÇĞİÖŞÜ][a-zçğıöşü]+(?:\s+ve|\s+ile)?\s+){1,6}Yasas[ıi])(?:['’]?(?:n[ıiuü]n|nda|ndaki|na|n[ıiuü]|yla))?\b"
)

# Internal multi/single article reference:
# "116'ncı, 117'nci ve 118'nci maddelerinde" or "8'inci maddesinin (1)'inci fıkrasının (B) bendi" or "58. madde"
RE_INTERNAL_ARTICLE_CHAIN = re.compile(
    r"(?P<nums>(?:\d+[A-Z]?(?:['’]?(?:[ıiuü]nc[ıiuü]|nc[ıiuü])|\.)\s*(?:,\s*|\s+ve\s+)?)+)\s*madde(?:ler)?(?:si|sinde|sinin|sine|sini|de|nin|ye|yi|siyle|leriyle|lerinde|lerinin|leri)?",
    re.I,
)

# Internal schedule ref: "CETVEL'de", "EK I'de", "EK II'de", "E Cetvelinde"
RE_INTERNAL_SCHEDULE = re.compile(
    r"\b(?:(?:bu\s+(?:Yasaya|Tüzüğe)\s+[Ee]k['’]?li\s+)?(?:EK\s+[IVX0-9]+|CETVEL(?:\s+[A-Z])?)|[A-Z]\s+Cetvel(?:i|inde|inin)?)\b"
)

# Enabling law pattern in Tüzük preamble
RE_ENABLING_ARTICLE = re.compile(
    r"(?P<art>\d+)['’.]?\s*(?:[ıiuü]nc[ıiuü]|nc[ıiuü])?\s*[Mm]adde(?:si|sinin)?\s+(?:[Aa]ltında|[Tt]ahtında|[Uu]yarınca|.*?yetkiye\s+dayanarak)",
    re.I,
)

_STOP_NAMED_LAWS = {
    "bu yasa",
    "esas yasa",
    "degisiklik yasasi",
    "değişiklik yasası",
    "isbu yasa",
    "işbu yasa",
    "ilgili yasa",
    "ozel yasa",
    "özel yasa",
    "yeni yasa",
    "eski yasa",
}


def extract_enabling_laws(preamble_text: str) -> tuple[list[str], Optional[str], Optional[str]]:
    """Extract enabling laws & article from a Tüzük/Yönetmelik header/preamble."""
    if not preamble_text:
        return ([], None, None)
    law_keys: list[str] = []
    for m in RE_EXT_FASIL.finditer(preamble_text):
        key = f"FASIL:{int(m.group('fasil'))}"
        if key not in law_keys:
            law_keys.append(key)
    for m in re.finditer(r"\b(\d{1,3})/(\d{4})\s+[Ss]ayılı\s+[Yy]asa", preamble_text):
        key = f"YASA:{normalize_law_number(m.group(1), m.group(2))}"
        if key not in law_keys:
            law_keys.append(key)

    art_m = RE_ENABLING_ARTICLE.search(preamble_text)
    art_ref = art_m.group("art") if art_m else None

    # Extract concise enabling sentence
    clause_line = None
    for line in preamble_text.splitlines():
        if re.search(r"(?:altında\s+yapılan|yetkiye\s+dayanarak|tahtında\s+yapılan)", line, re.I):
            clause_line = line.strip()
            break
    return (law_keys, art_ref, clause_line)


def extract_article_citations(
    article: ArticleNode,
    own_instrument_key: str,
    own_title_norm: str,
) -> list[Citation]:
    """Extract both marginal and inline internal/external citations for an article."""
    citations: list[Citation] = []
    seen: set[tuple[str, str, Optional[str], Optional[str]]] = set()

    def add_cit(c: Citation):
        sig = (c.citation_scope.value, c.raw_match, c.target_instrument_key, c.target_article_anchor)
        if sig not in seen:
            seen.add(sig)
            citations.append(c)

    # 1. Collect marginal external law references (e.g. Fasıl 274, Fasıl 6, 45/1988, 3/1975)
    marginal_ext_keys: list[str] = []
    all_margin = list(article.marginal_annotations)
    for cl in article.clauses:
        all_margin.extend(cl.marginal_annotations)
        for sub in cl.children:
            all_margin.extend(sub.marginal_annotations)

    for ann in all_margin:
        if ann.annotation_type == MarginalAnnotationType.MARGINAL_LAW_REF and ann.target_instrument_key:
            marginal_ext_keys.append(ann.target_instrument_key)
            add_cit(
                Citation(
                    citation_origin=CitationOrigin.MARGINAL_GUTTER,
                    citation_scope=CitationScope.EXTERNAL,
                    raw_match=ann.raw_text,
                    source_article_anchor=article.anchor_id,
                    source_clause_path=ann.clause_path,
                    target_instrument_key=ann.target_instrument_key,
                )
            )

    text = article.plain_text or ""
    if not text:
        return citations

    # 2. Inline Constitution citations
    for m in RE_EXT_ANAYASA.finditer(text):
        art_no = m.group("art")
        add_cit(
            Citation(
                citation_origin=CitationOrigin.INLINE_TEXT,
                citation_scope=CitationScope.EXTERNAL,
                raw_match=m.group(0),
                source_article_anchor=article.anchor_id,
                target_instrument_key="ANAYASA:KKTC-1985",
                target_article_anchor=f"madde-{art_no}",
            )
        )

    # 3. Inline numbered external laws
    for m in RE_EXT_NUMBERED_LAW.finditer(text):
        key = f"YASA:{normalize_law_number(m.group('num'), m.group('yr'))}"
        if key == own_instrument_key:
            continue
        add_cit(
            Citation(
                citation_origin=CitationOrigin.INLINE_TEXT,
                citation_scope=CitationScope.EXTERNAL,
                raw_match=m.group(0).strip(),
                source_article_anchor=article.anchor_id,
                target_instrument_key=key,
                target_title_hint=(m.group("title") or "").strip() or None,
            )
        )

    # 4. Inline Fasıl / Bölüm references
    for m in RE_EXT_FASIL.finditer(text):
        key = f"FASIL:{int(m.group('fasil'))}"
        if key == own_instrument_key:
            continue
        add_cit(
            Citation(
                citation_origin=CitationOrigin.INLINE_TEXT,
                citation_scope=CitationScope.EXTERNAL,
                raw_match=m.group(0).strip(),
                source_article_anchor=article.anchor_id,
                target_instrument_key=key,
                target_title_hint=(m.group("title") or "").strip() or None,
            )
        )

    # 5. Inline named laws correlated with marginal gutter ref (e.g. 'Evlat Edinme Yasası' + margin 'Fasıl 274')
    for m in RE_NAMED_LAW.finditer(text):
        name = m.group("name").strip()
        norm_name = tr_normalize(name)
        if norm_name in _STOP_NAMED_LAWS or len(norm_name) < 8:
            continue
        if own_title_norm and (norm_name in own_title_norm or own_title_norm in norm_name):
            continue
        # If there's exactly one Fasıl or primary marginal law ref on this article, associate it!
        inferred_key = marginal_ext_keys[0] if len(marginal_ext_keys) >= 1 else None
        add_cit(
            Citation(
                citation_origin=CitationOrigin.INLINE_TEXT,
                citation_scope=CitationScope.EXTERNAL,
                raw_match=name,
                source_article_anchor=article.anchor_id,
                target_instrument_key=inferred_key,
                target_title_hint=name,
            )
        )

    # 6. Internal article cross-references (skip those immediately preceded by 'Anayasa' or another law's name)
    for m in RE_INTERNAL_ARTICLE_CHAIN.finditer(text):
        prefix_window = text[max(0, m.start() - 45):m.start()]
        if re.search(r"Anayasa|Sayılı\s+Yasa|Yasası['’]?nın\s*$", prefix_window, re.I):
            continue
        nums = re.findall(r"\b(\d+[A-Z]?)\b", m.group("nums"))
        for n in nums:
            target_anchor = f"madde-{n}"
            if target_anchor == article.anchor_id:
                continue
            add_cit(
                Citation(
                    citation_origin=CitationOrigin.INLINE_TEXT,
                    citation_scope=CitationScope.INTERNAL,
                    raw_match=m.group(0).strip(),
                    source_article_anchor=article.anchor_id,
                    target_instrument_key=own_instrument_key,
                    target_article_anchor=target_anchor,
                )
            )

    # 7. Internal schedule references
    for m in RE_INTERNAL_SCHEDULE.finditer(text):
        add_cit(
            Citation(
                citation_origin=CitationOrigin.INLINE_TEXT,
                citation_scope=CitationScope.INTERNAL,
                raw_match=m.group(0).strip(),
                source_article_anchor=article.anchor_id,
                target_instrument_key=own_instrument_key,
                target_article_anchor="cetvel-1",
            )
        )

    return citations
