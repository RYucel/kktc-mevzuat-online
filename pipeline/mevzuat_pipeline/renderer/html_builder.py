"""Semantic HTML renderer for KKTC Mevzuat AST articles.

Generates clean, accessible, court-grade HTML with:
- Proper semantic lists/blocks for fıkra, bent, alt-bent, proviso ('Ancak...'), definitions, and tables.
- Inline interactive data-attributes for internal & external citations (data-cite-key, data-cite-anchor)
  and Tefsir defined terms (data-defined-term).
- Clause-level anchor IDs (e.g. id="madde-8-f1-bB") for deep linking.
"""

from __future__ import annotations

import html
import re
from typing import Optional

from mevzuat_pipeline.models.ast_schema import (
    ArticleNode,
    ClauseNode,
    DefinedTerm,
    MevzuatDocumentAST,
)


def _decorate_inline_html(
    text: str,
    article: ArticleNode,
    own_key: str,
    term_map: dict[str, DefinedTerm],
) -> str:
    """Escape text and wrap recognized internal/external citations and Tefsir terms in semantic markup."""
    escaped = html.escape(text)

    # 1. Highlight inline external numbered laws & Fasıls
    def repl_ext_law(m: re.Match) -> str:
        full = m.group(0)
        key = f"YASA:{int(m.group(1))}/{m.group(2)}"
        return f'<a class="kktc-cite kktc-cite-ext" data-cite-key="{key}" href="/arama?q={html.escape(key)}">{full}</a>'

    escaped = re.sub(
        r"\b(\d{1,3})/(\d{4})\s+[Ss]ayılı(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü\(\),\-\s]{2,70}?Yasas[ıi][a-zçğıöşü']*)?",
        repl_ext_law,
        escaped,
    )

    def repl_ext_fasil(m: re.Match) -> str:
        full = m.group(0)
        key = f"FASIL:{int(m.group(1))}"
        return f'<a class="kktc-cite kktc-cite-ext" data-cite-key="{key}" href="/arama?q={html.escape(key)}">{full}</a>'

    escaped = re.sub(r"\b(?:FASIL|Fasıl|BÖLÜM|Bölüm)\s*(\d{1,3})\b", repl_ext_fasil, escaped)

    # 2. Highlight Constitution refs
    def repl_anayasa(m: re.Match) -> str:
        full = m.group(0)
        art_no = m.group(1)
        return (
            f'<a class="kktc-cite kktc-cite-ext" data-cite-key="ANAYASA:KKTC-1985" '
            f'data-cite-anchor="madde-{art_no}" href="/arama?q=Anayasa+m.{art_no}">{full}</a>'
        )

    escaped = re.sub(
        r"Anayasa(?:&#x27;nın|&#x27;sı&#x27;nın|nın|’nın|’sı’nın)\s+(\d+)(?:&#x27;|’)?(?:[ıiuü]nc[ıiuü]|nc[ıiuü]|\.)\s+madde[a-zçğıöşü]*",
        repl_anayasa,
        escaped,
        flags=re.I,
    )

    # 3. Highlight internal article links ("8'inci maddesinin", "58. madde")
    def repl_internal(m: re.Match) -> str:
        full = m.group(0)
        num = m.group(1)
        target_anchor = f"madde-{num}"
        if target_anchor == article.anchor_id:
            return full
        return (
            f'<a class="kktc-cite kktc-cite-int" data-cite-key="{html.escape(own_key)}" '
            f'data-cite-anchor="{target_anchor}" href="#{target_anchor}">{full}</a>'
        )

    escaped = re.sub(
        r"(?<!Anayasa&#x27;nın\s)(?<!Anayasanın\s)\b(\d{1,4}[A-Z]?)(?:&#x27;|’)?(?:[ıiuü]nc[ıiuü]|nc[ıiuü]|\.)\s+madde(?:si|sinin|sinde|sine|sini|de|nin|ler|leri|lerinde)?\b",
        repl_internal,
        escaped,
        flags=re.I,
    )

    # 4. Highlight Tefsir defined terms (only in non-Tefsir articles, first match per term per clause to stay clean)
    if term_map and not (article.marginal_title and re.search(r"tefsir|yorum", article.marginal_title, re.I)):
        # Split HTML by tags so we never replace inside an <a ...> attribute or existing tag!
        tokens = re.split(r"(<[^>]+>)", escaped)
        inside_a = False
        for idx, tok in enumerate(tokens):
            if tok.startswith("<a "):
                inside_a = True
                continue
            if tok == "</a>":
                inside_a = False
                continue
            if tok.startswith("<") or inside_a or not tok.strip():
                continue
            for t_str, dt in term_map.items():
                if len(t_str) < 4:
                    continue
                pattern = re.compile(rf"(?<!\w)({re.escape(html.escape(t_str))})(?!\w)")
                if pattern.search(tok):
                    tok = pattern.sub(
                        rf'<span class="kktc-term" data-term="{html.escape(dt.term)}">\1</span>',
                        tok,
                        count=1,
                    )
            tokens[idx] = tok
        escaped = "".join(tokens)

    return escaped


def render_article_html(
    article: ArticleNode,
    own_key: str,
    term_map: dict[str, DefinedTerm],
) -> str:
    """Render an ArticleNode's clauses into clean semantic HTML."""

    def render_node(node: ClauseNode) -> str:
        anchor_id = f"{article.anchor_id}-{node.path.replace('.', '-').replace(':', '-')}"
        if node.table_rows:
            rows_html = []
            for ri, row in enumerate(node.table_rows):
                tag = "th" if ri == 0 and len(row) >= 2 else "td"
                cells = "".join(f"<{tag}>{html.escape(c)}</{tag}>" for c in row)
                rows_html.append(f"<tr>{cells}</tr>")
            return f'<div class="kktc-table-wrap"><table class="kktc-cetvel"><tbody>{"".join(rows_html)}</tbody></table></div>'

        body_html = _decorate_inline_html(node.text, article, own_key, term_map) if node.text else ""
        children_html = "".join(render_node(ch) for ch in node.children)

        # Inline sub-clause amendment pill (for standalone HTML consumers; React reader also renders them in the left rail!)
        badges = ""
        if node.marginal_annotations:
            pills = "".join(
                f'<span class="kktc-inline-amend" data-amend="{html.escape(a.amending_instrument_ref or a.raw_text)}">{html.escape(a.raw_text)}</span>'
                for a in node.marginal_annotations
            )
            badges = f'<span class="kktc-clause-badges">{pills}</span>'

        if node.node_type == "definition" and node.defined_term:
            return (
                f'<div id="{html.escape(anchor_id)}" class="kktc-clause kktc-definition">'
                f'{badges}<p>{body_html}</p>{children_html}</div>'
            )

        if node.node_type == "proviso":
            return (
                f'<div id="{html.escape(anchor_id)}" class="kktc-clause kktc-proviso">'
                f'{badges}<p>{body_html}</p>{children_html}</div>'
            )

        lbl_html = f'<span class="kktc-label">{html.escape(node.label)}</span> ' if node.label else ""
        return (
            f'<div id="{html.escape(anchor_id)}" class="kktc-clause kktc-{node.node_type}">'
            f'{badges}<div class="kktc-clause-line">{lbl_html}<div class="kktc-clause-body"><p>{body_html}</p>{children_html}</div></div>'
            f"</div>"
        )

    return "".join(render_node(c) for c in article.clauses)


def render_document_html(ast: MevzuatDocumentAST) -> MevzuatDocumentAST:
    """Populate html_content on every article of the AST."""
    # Sort terms longest-first so 'Bakanlar Kurulu' matches before 'Bakan'
    term_map = {
        dt.term: dt
        for dt in sorted(ast.defined_terms, key=lambda d: len(d.term), reverse=True)
    }
    for art in ast.articles:
        art.html_content = render_article_html(art, ast.instrument_key, term_map)
    return ast
