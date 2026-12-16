"""Golden unit & integration tests for KKTC Mevzuat Online parser & extractors."""

from __future__ import annotations

import tempfile
from pathlib import Path
import docx
import pytest

from mevzuat_pipeline.extractors.margin_notes import parse_margin_block
from mevzuat_pipeline.models.ast_schema import (
    ArticleType,
    InstrumentCategory,
    LayoutArchetype,
    MarginalAnnotationType,
)
from mevzuat_pipeline.parsers.docx_parser import parse_word_document
from mevzuat_pipeline.parsers.pdf_parser import parse_pdf_document
from mevzuat_pipeline.renderer.html_builder import render_document_html
from mevzuat_pipeline.validator.qa_checks import validate_ast
from mevzuat_pipeline.utils.turkish import build_instrument_key, normalize_law_number, tr_normalize

SAMPLE_DIR = Path(__file__).resolve().parent / "fixtures"


def test_turkish_normalization_and_keys():
    assert tr_normalize("İSTANBUL IĞDIR ÇAĞRI ŞİRİN") == "istanbul igdir cagri sirin"
    assert normalize_law_number("06", "1979") == "6/1979"
    assert normalize_law_number("290", "14") == "290/2014"
    assert build_instrument_key("FASIL", "BÖLÜM 100 AĞAÇ DİKİLMESİ", fasil_number=100) == "FASIL:100"
    assert build_instrument_key("YASA", "25/1993 YURTTAŞLIK", law_number="25/1993") == "YASA:25/1993"


def test_margin_block_classification():
    lines = [
        ("Evlat Edinme", 4),
        ("Yolu ile", 4),
        ("Yurttaşlığın", 4),
        ("Kazanılması", 4),
        ("Fasıl 274", 4),
        ("2.3/2022", 4),
    ]
    title, anns = parse_margin_block(lines, {"3/2022", "42/2026"})
    assert title == "Evlat Edinme Yolu ile Yurttaşlığın Kazanılması"
    assert len(anns) == 2
    assert anns[0].annotation_type == MarginalAnnotationType.MARGINAL_LAW_REF
    assert anns[0].target_instrument_key == "FASIL:274"
    assert anns[1].annotation_type == MarginalAnnotationType.AMENDMENT_LAW
    assert anns[1].amending_instrument_ref == "YASA:3/2022"
    assert anns[1].amending_clause_ref == "2"


def test_margin_tuzuk_ae_vs_external_laws():
    lines = [
        ("Gardiyanlar", 2),
        ("6.A.E.290/2014", 2),
        ("45/1988", 2),
        ("30/1989", 2),
    ]
    title, anns = parse_margin_block(lines, {"290/2014"})
    assert title == "Gardiyanlar"
    assert anns[0].annotation_type == MarginalAnnotationType.AMENDMENT_TUZUK_AE
    assert anns[0].amending_instrument_ref == "AE:290/2014"
    assert anns[1].annotation_type == MarginalAnnotationType.MARGINAL_LAW_REF
    assert anns[1].target_instrument_key == "YASA:45/1988"


def test_docx_w1_table_template():
    """Verify W1 borderless 3-col Word table template (multi-row split Kenar Başlığı)."""
    d = docx.Document()
    d.add_paragraph("Sayı: 99/2025")
    d.add_paragraph("ÖRNEK TABLO YASASI")
    tbl = d.add_table(rows=4, cols=3)
    tbl.rows[0].cells[0].text = "Kısa İsim\n53/1977"
    tbl.rows[0].cells[1].text = "1. Bu Yasa, Örnek Tablo Yasası olarak isimlendirilir."
    tbl.rows[0].cells[2].text = "1. Bu Yasa, Örnek Tablo Yasası olarak isimlendirilir."
    tbl.rows[1].cells[0].text = "Esas Yasanın"
    tbl.rows[1].cells[1].text = "2. Fasıl 154 Ceza Yasası uyarınca işlem yapılır."
    tbl.rows[2].cells[0].text = "Değiştirilmesi"
    tbl.rows[2].cells[1].text = "(2) İkinci fıkra metni."
    tbl.rows[3].cells[0].text = "Yürürlüğe Giriş"
    tbl.rows[3].cells[1].text = "3. Bu Yasa Resmi Gazete'de yayımlandığı tarihten başlayarak yürürlüğe girer."

    with tempfile.TemporaryDirectory() as td:
        fp = Path(td) / "test_w1.docx"
        d.save(str(fp))
        ast = validate_ast(render_document_html(parse_word_document(fp)))

    assert ast.layout_archetype == LayoutArchetype.W1_WORD_TABLE
    assert ast.instrument_key == "YASA:99/2025"
    assert len(ast.articles) == 3
    assert ast.articles[0].marginal_title == "Kısa İsim"
    assert ast.articles[0].marginal_annotations[0].target_instrument_key == "YASA:53/1977"
    assert ast.articles[1].marginal_title == "Esas Yasanın Değiştirilmesi"
    assert any(c.target_instrument_key == "FASIL:154" for c in ast.articles[1].citations)


@pytest.mark.skipif(not (SAMPLE_DIR / "yurttaslik_25_1993.pdf").exists(), reason="Local sample PDF not present")
def test_golden_yurttaslik_25_1993():
    ast = validate_ast(
        render_document_html(
            parse_pdf_document(
                SAMPLE_DIR / "yurttaslik_25_1993.pdf",
                "25/1993 SAYILI YURTTAŞLIK YASASI",
                InstrumentCategory.YASA,
            )
        )
    )
    assert ast.instrument_key == "YASA:25/1993"
    assert ast.quality.confidence_score == 1.0
    assert ast.quality.missing_article_numbers == []
    assert ast.last_amended_date == "2026-10-13"
    assert len(ast.defined_terms) >= 6

    by_anchor = {a.anchor_id: a for a in ast.articles}
    # Check Madde 2 Tefsir -> "Çocuk" has Y-aligned marginal amendment 2.52/2026
    m2 = by_anchor["madde-2"]
    assert m2.marginal_title == "Tefsir"
    cocuk_nodes = [ch for cl in m2.clauses for ch in cl.children if ch.defined_term == "Çocuk"]
    assert len(cocuk_nodes) == 1
    assert any(a.raw_text == "2.52/2026" for a in cocuk_nodes[0].marginal_annotations)

    # Check Madde 5 has marginal ref Fasıl 274 & amendment 2.3/2022
    m5 = by_anchor["madde-5"]
    assert any(a.target_instrument_key == "FASIL:274" for a in m5.marginal_annotations)
    assert any(a.amending_instrument_ref == "YASA:3/2022" for a in m5.marginal_annotations)

    # Check Madde 20A, CETVEL, and Scoped Amendment Geçici Maddeleri exist without collision
    assert "madde-20A" in by_anchor
    assert "gecici-madde-1" in by_anchor
    assert "cetvel-cetvel" in by_anchor
    assert "degisiklik-52-2026-gecici-madde-1" in by_anchor
    assert "degisiklik-52-2026-gecici-madde-2" in by_anchor
    # Verify zero footer leak
    assert all("Merkezi Mevzuat Dairesi" not in a.plain_text for a in ast.articles)


@pytest.mark.skipif(not (SAMPLE_DIR / "cezaevi_tuzugu.pdf").exists(), reason="Local sample PDF not present")
def test_golden_cezaevi_tuzugu():
    ast = validate_ast(
        render_document_html(
            parse_pdf_document(
                SAMPLE_DIR / "cezaevi_tuzugu.pdf",
                "CEZAEVİ TÜZÜĞÜ",
                InstrumentCategory.TUZUK,
            )
        )
    )
    assert ast.category == InstrumentCategory.TUZUK
    assert "FASIL:286" in ast.enabling_law_keys
    assert "YASA:48/1995" in ast.enabling_law_keys
    assert ast.enabling_article_ref == "4"
    assert ast.last_amended_date == "2026-11-19"
    assert len(ast.amendment_history) >= 45
    assert ast.quality.confidence_score >= 0.95
    repealed = [a for a in ast.articles if a.is_repealed]
    assert len(repealed) >= 15


@pytest.mark.skipif(not (SAMPLE_DIR / "anayasa.pdf").exists(), reason="Local sample PDF not present")
def test_golden_kktc_anayasasi():
    ast = validate_ast(
        render_document_html(
            parse_pdf_document(SAMPLE_DIR / "anayasa.pdf", "KKTC ANAYASASI", InstrumentCategory.ANAYASA)
        )
    )
    assert ast.layout_archetype == LayoutArchetype.P2_STACKED_HEADING
    assert ast.instrument_key == "ANAYASA:KKTC-1985"
    assert ast.quality.confidence_score == 1.0
    assert len(ast.articles) >= 164
