"""Canonical Legal AST (Abstract Syntax Tree) models for KKTC Legislation.

Captures every structural element discovered empirically in TRNC laws,
Fasıls (Chapters), Tüzüks (Regulations), and the Constitution:
- Left-margin gutter: Kenar Başlığı, Marginal Amendments (2.52/2026, 3(2).A.E.93/2017),
  Marginal External Refs (Fasıl 274, .Bölüm 287, 45/1988), Editorial markers ((+), (*)).
- Clause-level Y-bound amendment attachment (attaching 2.52/2026 directly to "Çocuk" or fıkra (5)).
- Hierarchical clauses: Fıkra (1) -> Bent (A)/(a) -> Alt-bent (i)/(ii) -> Koşul Fıkrası (Ancak...).
- Repealed articles (Mülga), Alphanumeric articles (20A, 97A), Schedules (CETVEL/EK I),
  Tefsir (Definitions dictionary), Enabling Law (Dayanak Yasa), and Amendment Transitional blocks.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal, Optional
from pydantic import BaseModel, Field


class InstrumentCategory(str, Enum):
    ANAYASA = "ANAYASA"
    YASA = "YASA"
    FASIL = "FASIL"
    TUZUK = "TUZUK"
    YONETMELIK = "YONETMELIK"
    EMIRNAME = "EMIRNAME"
    KARARNAME = "KARARNAME"
    ULUSLARARASI_ANDLASMA = "ULUSLARARASI_ANDLASMA"


class InstrumentStatus(str, Enum):
    ACTIVE = "ACTIVE"
    REPEALED = "REPEALED"
    HISTORICAL = "HISTORICAL"


class SourceFormat(str, Enum):
    PDF = "PDF"
    DOCX = "DOCX"
    DOC = "DOC"
    RTF = "RTF"


class LayoutArchetype(str, Enum):
    P1_THREE_ZONE = "P1_THREE_ZONE"
    P2_STACKED_HEADING = "P2_STACKED_HEADING"
    P3_SCANNED_FALLBACK = "P3_SCANNED_FALLBACK"
    W1_WORD_TABLE = "W1_WORD_TABLE"
    W2_WORD_TAB_INDENT = "W2_WORD_TAB_INDENT"


class MarginalAnnotationType(str, Enum):
    AMENDMENT_LAW = "AMENDMENT_LAW"              # e.g. 2.52/2026, 3(2).42/2026
    AMENDMENT_TUZUK_AE = "AMENDMENT_TUZUK_AE"    # e.g. 3(2).A.E.93/2017, 47(1).A.E.290/14
    MARGINAL_LAW_REF = "MARGINAL_LAW_REF"        # e.g. Fasıl 274, .Bölüm 287, 45/1988
    MARGINAL_SCHEDULE_REF = "MARGINAL_SCHEDULE_REF"  # e.g. CETVEL, EK I
    EDITORIAL_NOTE = "EDITORIAL_NOTE"            # e.g. (+), (*)


class CitationOrigin(str, Enum):
    INLINE_TEXT = "INLINE_TEXT"
    MARGINAL_GUTTER = "MARGINAL_GUTTER"
    ENABLING_CLAUSE = "ENABLING_CLAUSE"
    REPEAL_CLAUSE = "REPEAL_CLAUSE"


class CitationScope(str, Enum):
    INTERNAL = "INTERNAL"
    EXTERNAL = "EXTERNAL"


class ArticleType(str, Enum):
    STANDARD = "STANDARD"
    PROVISIONAL = "PROVISIONAL"                              # Geçici Madde in main law
    AMENDMENT_PROVISIONAL = "AMENDMENT_PROVISIONAL"          # Geçici Madde inside end-of-doc amendment block
    AMENDMENT_ENTRY_INTO_FORCE = "AMENDMENT_ENTRY_INTO_FORCE"  # Yürürlüğe Giriş inside amendment block
    SCHEDULE = "SCHEDULE"                                    # CETVEL, EK I, EK II, CETVEL E


class DivisionType(str, Enum):
    KISIM = "KISIM"
    BOLUM = "BOLUM"
    ALT_BOLUM = "ALT_BOLUM"
    EK_BLOK = "EK_BLOK"
    DEGISIKLIK_GECICI_BLOK = "DEGISIKLIK_GECICI_BLOK"


class MarginalAnnotation(BaseModel):
    annotation_type: MarginalAnnotationType
    raw_text: str
    clause_path: Optional[str] = None           # e.g. "f5", "f1.def:Çocuk", "f1.bh"
    amending_instrument_ref: Optional[str] = None  # e.g. "YASA:42/2026", "AE:93/2017"
    amending_clause_ref: Optional[str] = None      # e.g. "3(2)", "2"
    target_instrument_key: Optional[str] = None    # e.g. "FASIL:274", "YASA:45/1988"
    resmi_gazete_date: Optional[str] = None        # ISO YYYY-MM-DD
    resmi_gazete_no: Optional[str] = None
    editorial_footnote: Optional[str] = None
    source_page: Optional[int] = None


class Citation(BaseModel):
    citation_origin: CitationOrigin
    citation_scope: CitationScope
    raw_match: str
    source_article_anchor: Optional[str] = None
    source_clause_path: Optional[str] = None
    target_instrument_key: Optional[str] = None    # e.g. "FASIL:274", "YASA:44/1977", "ANAYASA:KKTC-1985"
    target_title_hint: Optional[str] = None        # e.g. "Evlat Edinme Yasası"
    target_article_anchor: Optional[str] = None    # e.g. "madde-8"
    target_clause_path: Optional[str] = None       # e.g. "f1.bB"


class DefinedTerm(BaseModel):
    term: str
    term_normalized: str
    definition_text: str
    article_anchor: str = "madde-2"
    amended_by_raw: Optional[str] = None
    source_page: Optional[int] = None


class ClauseNode(BaseModel):
    """Recursive clause structure: paragraph, fıkra (1), bent (A)/(a), alt-bent (i), proviso (Ancak...), definition, table."""
    node_type: Literal["paragraph", "fikra", "bent", "alt_bent", "proviso", "definition", "table", "heading"]
    label: Optional[str] = None                 # e.g. "(1)", "(A)", "(a)", "(ii)"
    path: str                                   # e.g. "f1", "f1.bB", "f1.bB.ai", "p0", "def:Çocuk"
    text: str = ""
    defined_term: Optional[str] = None
    table_rows: Optional[list[list[str]]] = None
    marginal_annotations: list[MarginalAnnotation] = Field(default_factory=list)
    children: list[ClauseNode] = Field(default_factory=list)
    source_page: Optional[int] = None


class AmendmentEvent(BaseModel):
    instrument_ref: str                         # e.g. "YASA:42/2026" or "AE:290/2014"
    label: str                                  # e.g. "42/2026" or "A.E.290/2014"
    resmi_gazete_date: Optional[str] = None     # ISO YYYY-MM-DD
    resmi_gazete_no: Optional[str] = None       # e.g. "R.G. 203"
    raw_heading: Optional[str] = None


class StructuralDivision(BaseModel):
    id_key: str                                 # deterministic key e.g. "div-1"
    parent_id_key: Optional[str] = None
    division_type: DivisionType
    number_label: Optional[str] = None          # e.g. "BİRİNCİ KISIM", "I. KISIM"
    title: str                                  # e.g. "Genel Kurallar"
    order_index: int


class ArticleNode(BaseModel):
    anchor_id: str                              # e.g. "madde-20A", "gecici-madde-1", "degisiklik-52-2026-gecici-madde-1"
    article_type: ArticleType = ArticleType.STANDARD
    division_id_key: Optional[str] = None
    scoped_amendment_law: Optional[str] = None  # e.g. "52/2026" for end-of-doc amendment block
    scoped_amendment_rg_date: Optional[str] = None
    number_raw: str                             # e.g. "1", "20A", "Geçici 1", "CETVEL"
    number_int: int = 0
    number_suffix: str = ""
    order_index: int = 0
    marginal_title: Optional[str] = None        # Kenar Başlığı!
    is_repealed: bool = False
    repealed_by_raw: Optional[str] = None
    clauses: list[ClauseNode] = Field(default_factory=list)
    marginal_annotations: list[MarginalAnnotation] = Field(default_factory=list)
    citations: list[Citation] = Field(default_factory=list)
    plain_text: str = ""
    html_content: str = ""
    source_page_start: int = 1
    source_page_end: int = 1


class ParseQualityReport(BaseModel):
    confidence_score: float = Field(ge=0.0, le=1.0, default=1.0)
    article_count: int = 0
    toc_expected_count: Optional[int] = None
    missing_article_numbers: list[int] = Field(default_factory=list)
    marginal_annotations_count: int = 0
    citations_count: int = 0
    defined_terms_count: int = 0
    warnings: list[str] = Field(default_factory=list)


class MevzuatDocumentAST(BaseModel):
    instrument_key: str                         # e.g. "YASA:25/1993", "FASIL:100", "TUZUK:cezaevi-tuzugu"
    slug: str
    category: InstrumentCategory
    law_number: Optional[str] = None            # e.g. "25/1993"
    fasil_number: Optional[int] = None          # e.g. 100
    year: Optional[int] = None                  # e.g. 1993
    title: str
    short_title: Optional[str] = None
    status: InstrumentStatus = InstrumentStatus.ACTIVE
    enacting_authority: Optional[str] = None
    enabling_clause_text: Optional[str] = None
    enabling_law_keys: list[str] = Field(default_factory=list)
    enabling_article_ref: Optional[str] = None
    consolidated_summary: Optional[str] = None
    last_amended_date: Optional[str] = None     # ISO YYYY-MM-DD
    version_label: Optional[str] = None
    source_url: Optional[str] = None
    source_file_path: Optional[str] = None
    source_format: SourceFormat = SourceFormat.PDF
    layout_archetype: LayoutArchetype = LayoutArchetype.P1_THREE_ZONE
    sha256: str = ""
    page_count: int = 0

    amendment_history: list[AmendmentEvent] = Field(default_factory=list)
    divisions: list[StructuralDivision] = Field(default_factory=list)
    articles: list[ArticleNode] = Field(default_factory=list)
    defined_terms: list[DefinedTerm] = Field(default_factory=list)
    document_citations: list[Citation] = Field(default_factory=list)
    quality: ParseQualityReport = Field(default_factory=ParseQualityReport)
