"""Extractor for KKTC 'Tefsir' / 'Yorum' (Definitions) articles — usually Madde 2.

Extracts quoted legal terms like:
  "Çocuk", 18 (on sekiz) yaşında gün almamış ve/veya reşit olmamış bekar çocuğu anlatır.
  “Ağaç Dikme Bölgesi”, herhangi bir köyde bu Yasa kuralları uyarınca... anlatır;
Preserves any clause-level marginal amendment badge attached to a specific definition (e.g. 2.52/2026 on "Çocuk").
"""

from __future__ import annotations

import re

from mevzuat_pipeline.models.ast_schema import ArticleNode, ClauseNode, DefinedTerm
from mevzuat_pipeline.utils.turkish import clean_whitespace, tr_normalize

RE_DEF_LINE = re.compile(
    r'^\s*[“"«]\s*([^”"»]{2,80}?)\s*[”"»]\s*[,;:\-–]?\s*(.+)$',
    re.S,
)

RE_TEFSIR_TITLE = re.compile(r"\b(?:tefsir|yorum|tanım|tanımlar)\b", re.I)


def extract_defined_terms(articles: list[ArticleNode]) -> list[DefinedTerm]:
    """Scan Tefsir / Yorum articles and return structured DefinedTerm records."""
    terms: list[DefinedTerm] = []
    seen_terms: set[str] = set()

    for art in articles:
        is_tefsir = bool(art.marginal_title and RE_TEFSIR_TITLE.search(art.marginal_title))
        if not is_tefsir and art.number_int == 2:
            if re.search(r"metin\s+başka\s+türlü\s+gerektirmedikçe|bu\s+(?:yasada|tüzükte)\s*[:;\-]", art.plain_text, re.I):
                is_tefsir = True
        if not is_tefsir:
            continue

        def walk(nodes: list[ClauseNode]):
            for node in nodes:
                m = RE_DEF_LINE.match(node.text or "")
                if m:
                    raw_term = clean_whitespace(m.group(1)).rstrip(",;:")
                    defn_body = clean_whitespace(m.group(2))
                    norm = tr_normalize(raw_term)
                    if norm and len(defn_body) >= 8 and norm not in seen_terms:
                        seen_terms.add(norm)
                        amended = None
                        if node.marginal_annotations:
                            amended = ", ".join(a.raw_text for a in node.marginal_annotations)
                        node.node_type = "definition"
                        node.defined_term = raw_term
                        terms.append(
                            DefinedTerm(
                                term=raw_term,
                                term_normalized=norm,
                                definition_text=defn_body,
                                article_anchor=art.anchor_id,
                                amended_by_raw=amended,
                                source_page=node.source_page or art.source_page_start,
                            )
                        )
                if node.children:
                    walk(node.children)

        walk(art.clauses)

    return terms
