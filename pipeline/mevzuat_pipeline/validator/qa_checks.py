"""Quality Assurance (QA) validator for parsed KKTC Mevzuat AST documents.

Checks:
- Article numbering continuity (detects missing numbers in 1..N standard sequence).
- Contamination check: ensures no running footer ('Merkezi Mevzuat Dairesi') leaked into plain_text.
- Marginal title & annotation counts, citation counts, and confidence score calculation.
"""

from __future__ import annotations

import re

from mevzuat_pipeline.models.ast_schema import (
    ArticleType,
    LayoutArchetype,
    MevzuatDocumentAST,
)


def validate_ast(ast: MevzuatDocumentAST) -> MevzuatDocumentAST:
    """Run automated structural integrity checks and populate ast.quality."""
    warnings: list[str] = []
    score = 1.0

    std_articles = [a for a in ast.articles if a.article_type == ArticleType.STANDARD]
    std_nums = sorted({a.number_int for a in std_articles if a.number_int > 0 and not a.number_suffix})

    missing: list[int] = []
    if std_nums:
        max_n = max(std_nums)
        # Only check continuity if reasonable range
        if max_n <= 600:
            expected = set(range(1, max_n + 1))
            missing = sorted(expected - set(std_nums))
            if missing:
                ratio = len(missing) / max(1, max_n)
                warnings.append(
                    f"Eksik standart madde numaraları ({len(missing)} adet): {missing[:10]}"
                )
                score -= min(0.35, ratio * 0.6)

    if ast.layout_archetype == LayoutArchetype.P3_SCANNED_FALLBACK:
        warnings.append("Belge taranmış görüntü PDF olarak algılandı (OCR gerekli).")
        score = 0.25

    if len(ast.articles) == 0:
        warnings.append("Hiç madde ayrıştırılamadı.")
        score = 0.1

    # Footer contamination check
    footer_leaks = 0
    margin_count = 0
    cit_count = len(ast.document_citations)
    for a in ast.articles:
        if re.search(r"Merkezi\s+Mevzuat\s+Dairesi|mevzuat\.gov\.ct\.tr", a.plain_text, re.I):
            footer_leaks += 1
        margin_count += len(a.marginal_annotations)
        cit_count += len(a.citations)
        for cl in a.clauses:
            margin_count += len(cl.marginal_annotations)
            for ch in cl.children:
                margin_count += len(ch.marginal_annotations)

    if footer_leaks > 0:
        warnings.append(f"{footer_leaks} maddede altbilgi sızıntısı tespit edildi.")
        score -= min(0.2, footer_leaks * 0.05)

    if ast.quality.toc_expected_count and std_articles:
        diff = abs(ast.quality.toc_expected_count - len(std_articles))
        if diff > 3:
            warnings.append(
                f"İçdüzen madde sayısı ({ast.quality.toc_expected_count}) ile ayrıştırılan ({len(std_articles)}) arasında fark var."
            )
            score -= 0.08

    ast.quality.confidence_score = round(max(0.0, min(1.0, score)), 3)
    ast.quality.article_count = len(ast.articles)
    ast.quality.missing_article_numbers = missing
    ast.quality.marginal_annotations_count = margin_count
    ast.quality.citations_count = cit_count
    ast.quality.defined_terms_count = len(ast.defined_terms)
    ast.quality.warnings = warnings
    return ast
