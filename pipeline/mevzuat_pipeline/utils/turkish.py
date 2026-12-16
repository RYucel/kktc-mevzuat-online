"""Turkish legal text normalization, date parsing, and canonical KKTC instrument key utilities."""

from __future__ import annotations

import re
from typing import Optional

_TR_LOWER_MAP = str.maketrans({
    "I": "ı",
    "İ": "i",
    "Ç": "ç",
    "Ğ": "ğ",
    "Ö": "ö",
    "Ş": "ş",
    "Ü": "ü",
})

_TR_ASCII_MAP = str.maketrans({
    "ç": "c",
    "ğ": "g",
    "ı": "i",
    "ö": "o",
    "ş": "s",
    "ü": "u",
    "â": "a",
    "î": "i",
    "û": "u",
})

_TR_MONTHS = {
    "ocak": 1,
    "şubat": 2,
    "subat": 2,
    "mart": 3,
    "nisan": 4,
    "mayıs": 5,
    "mayis": 5,
    "haziran": 6,
    "temmuz": 7,
    "ağustos": 8,
    "agustos": 8,
    "eylül": 9,
    "eylul": 9,
    "ekim": 10,
    "kasım": 11,
    "kasim": 11,
    "aralık": 12,
    "aralik": 12,
}


def tr_lower(text: str) -> str:
    """Correct Turkish locale lowercase (I -> ı, İ -> i)."""
    return text.translate(_TR_LOWER_MAP).lower()


def tr_normalize(text: str) -> str:
    """Lowercase and fold Turkish diacritics to ASCII for fuzzy/typo-tolerant indexing."""
    s = tr_lower(text).translate(_TR_ASCII_MAP)
    s = re.sub(r"[^a-z0-9/.\-\s]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def slugify(text: str, max_len: int = 96) -> str:
    """Create a clean URL slug from Turkish legal title."""
    s = tr_lower(text).translate(_TR_ASCII_MAP)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    if len(s) > max_len:
        s = s[:max_len].rstrip("-")
    return s or "mevzuat"


def normalize_year(yr_str: str) -> int:
    """Convert 2-digit or 4-digit year string to 4-digit year (KKTC context: 1940-2049)."""
    y = int(yr_str)
    if y >= 100:
        return y
    return 2000 + y if y < 50 else 1900 + y


def normalize_law_number(num_str: str, yr_str: str) -> str:
    """Canonical law number without leading zero on law seq: '06/1979' -> '6/1979', '290/14' -> '290/2014'."""
    return f"{int(num_str)}/{normalize_year(yr_str)}"


def parse_turkish_date(text: str) -> Optional[str]:
    """Parse DD.MM.YYYY, DD_MM_YYYY, DD_MM_YY, or '22 Ocak 1948' into ISO YYYY-MM-DD."""
    if not text:
        return None
    m = re.search(r"\b(\d{1,2})[._/\-](\d{1,2})[._/\-](\d{2,4})\b", text)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), normalize_year(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31 and 1900 <= y <= 2100:
            return f"{y:04d}-{mo:02d}-{d:02d}"

    m2 = re.search(
        r"\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})\b",
        text,
    )
    if m2:
        d = int(m2.group(1))
        mo = _TR_MONTHS.get(tr_lower(m2.group(2)))
        y = int(m2.group(3))
        if mo and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    return None


def clean_whitespace(text: str) -> str:
    """Normalize irregular spaces and control chars while keeping Turkish punctuation intact."""
    text = text.replace("\u00a0", " ").replace("\ufeff", "").replace("\ufffd", "")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def dehyphenate_join(lines: list[str]) -> str:
    """Join wrapped lines, resolving end-of-line hyphenation cleanly."""
    result = ""
    for raw in lines:
        part = clean_whitespace(raw)
        if not part:
            continue
        if not result:
            result = part
        elif result.endswith("-") and not result.endswith(" -") and len(result) > 1 and result[-2].isalpha():
            # Join hyphenated word break (e.g. Yorumlandırıl- + masındaki -> Yorumlandırılmasındaki)
            result = result[:-1] + part
        else:
            result = result + " " + part
    return result


def parse_article_number(num_raw: str) -> tuple[int, str]:
    """Parse '20A' -> (20, 'A'), '161' -> (161, ''), 'Geçici 1' -> (1, '')."""
    m = re.search(r"(\d+)\s*([A-Za-zÇĞİÖŞÜçğıöşü]*)", num_raw)
    if not m:
        return (0, "")
    return (int(m.group(1)), m.group(2).upper())


def build_instrument_key(
    category: str,
    title: str,
    law_number: Optional[str] = None,
    fasil_number: Optional[int] = None,
) -> str:
    """Produce a deterministic canonical key for deduplication and cross-referencing."""
    cat = category.upper()
    if cat == "ANAYASA":
        t = tr_normalize(title)
        if "1960" in t:
            return "ANAYASA:1960"
        if "ktfd" in t:
            return "ANAYASA:KTFD-1975"
        if "temel kurallar" in t or "tcm" in t:
            return "ANAYASA:TCM-1967"
        return "ANAYASA:KKTC-1985"
    if fasil_number is not None:
        return f"FASIL:{fasil_number}"
    if law_number:
        parts = law_number.split("/")
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            return f"YASA:{normalize_law_number(parts[0], parts[1])}"
        return f"YASA:{law_number}"
    # Tüzük / Yönetmelik / unnumbered instrument: strip trailing consolidation dates/markers
    base_title = re.sub(r"\b\d{1,2}[._/\-]\d{1,2}[._/\-]\d{2,4}\b", "", title)
    base_title = re.sub(r"\b(?:birlestirilmis|birleştirilmiş|birls|son|guncel)\b", "", base_title, flags=re.I)
    return f"{cat}:{slugify(base_title, max_len=72)}"
