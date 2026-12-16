"""Polite async crawler for https://mevzuat.gov.ct.tr/ (Başbakanlık Merkezi Mevzuat Dairesi).

Handles real-world DNN CMS quirks discovered empirically:
- Merges split adjacent <a> tags sharing the same PDF href inside a <p> block.
- Handles Turkish non-ASCII URL paths safely.
- Deduplicates raw downloads by normalized URL and caches locally under data/raw/mevzuat_gov_ct_tr/.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import ssl
import urllib.parse
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Optional

import httpx
from bs4 import BeautifulSoup

from mevzuat_pipeline.models.ast_schema import InstrumentCategory
from mevzuat_pipeline.utils.turkish import clean_whitespace, slugify

BASE_URL = "https://mevzuat.gov.ct.tr"

# mevzuat.gov.ct.tr serves its leaf certificate without the Let's Encrypt
# intermediates (YR1 -> Root YR, cross-signed by ISRG Root X1). Windows fetches
# them via AIA automatically; OpenSSL on Linux (GitHub Actions) does not. We ship
# the two public intermediates and add them to the default trust store. They
# chain to ISRG Root X1, so verification stays strict. Refresh the PEM if
# Let's Encrypt rotates intermediates.
_INTERMEDIATES_PEM = Path(__file__).resolve().parents[1] / "certs" / "lets_encrypt_yr_intermediates.pem"


def build_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    if _INTERMEDIATES_PEM.exists():
        ctx.load_verify_locations(cafile=str(_INTERMEDIATES_PEM))
    return ctx


CATEGORY_PAGES: list[tuple[InstrumentCategory, str]] = [
    (InstrumentCategory.ANAYASA, "/MEVZUAT/ANAYASA"),
    (InstrumentCategory.YASA, "/MEVZUAT/YASALAR"),
    (InstrumentCategory.TUZUK, "/MEVZUAT/TÜZÜKLER"),
    (InstrumentCategory.YONETMELIK, "/MEVZUAT/YÖNETMELİKLER"),
    (InstrumentCategory.EMIRNAME, "/MEVZUAT/EMİRNAMELER"),
    (InstrumentCategory.KARARNAME, "/MEVZUAT/KARARNAMELER"),
    (InstrumentCategory.ULUSLARARASI_ANDLASMA, "/MEVZUAT/ULUSLARARASI-ANDLAŞMALAR"),
]


@dataclass
class CrawledDocRecord:
    source_url: str
    category: str
    link_title: str
    local_path: str
    sha256: str
    size_bytes: int
    etag: str = ""
    last_modified: str = ""
    # Homepage link had no usable text; link_title was derived from the file name
    title_from_filename: bool = False


def _safe_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    path = urllib.parse.quote(urllib.parse.unquote(parts.path), safe="/%:@!$&'()*+,;=-._~")
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, parts.query, parts.fragment))


def _extract_links_from_html(html_text: str, category: InstrumentCategory) -> list[tuple[str, str, InstrumentCategory]]:
    """Parse DNN page HTML and merge split <a> tags pointing to the same document."""
    soup = BeautifulSoup(html_text, "lxml")
    by_url: dict[str, list[str]] = {}
    order: list[str] = []

    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        low = href.lower().split("?")[0]
        if not any(low.endswith(ext) for ext in (".pdf", ".docx", ".doc", ".rtf")):
            continue
        full_url = _safe_url(urllib.parse.urljoin(BASE_URL + "/", href))
        txt = clean_whitespace(a.get_text(" ", strip=True))
        if full_url not in by_url:
            by_url[full_url] = []
            order.append(full_url)
        if txt and txt not in ("☑️", "✓") and txt not in by_url[full_url]:
            by_url[full_url].append(txt)

    results: list[tuple[str, str, InstrumentCategory]] = []
    for url in order:
        merged_title = clean_whitespace(" ".join(by_url[url]))
        cat = category
        if cat == InstrumentCategory.YASA and re.search(r"\b(?:FASIL|BÖLÜM)\s*\d+", merged_title, re.I):
            cat = InstrumentCategory.FASIL
        results.append((url, merged_title, cat))
    return results


async def crawl_mevzuat_gov(
    raw_dir: Path,
    limit: int = 0,
    concurrency: int = 6,
) -> list[CrawledDocRecord]:
    """Discover and download legislation files from mevzuat.gov.ct.tr."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = raw_dir / "manifest.json"
    existing: dict[str, dict] = {}
    if manifest_path.exists():
        try:
            for item in json.loads(manifest_path.read_text(encoding="utf-8")):
                existing[item["source_url"]] = item
        except Exception:
            existing = {}

    headers = {
        "User-Agent": "KKTC-Mevzuat-Online-Indexer/1.0 (+https://mevzuat.gov.ct.tr public archive)"
    }
    discovered: list[tuple[str, str, InstrumentCategory]] = []
    seen_urls: set[str] = set()
    filename_titled: set[str] = set()

    ssl_ctx = build_ssl_context()
    async with httpx.AsyncClient(headers=headers, timeout=30.0, follow_redirects=True, verify=ssl_ctx) as client:
        for cat, path in CATEGORY_PAGES:
            url = _safe_url(BASE_URL + path)
            try:
                resp = await client.get(url)
                resp.raise_for_status()
                items = _extract_links_from_html(resp.text, cat)
                for doc_url, title, resolved_cat in items:
                    if doc_url not in seen_urls:
                        seen_urls.add(doc_url)
                        discovered.append((doc_url, title, resolved_cat))
            except Exception as exc:
                print(f"[crawler] WARN failed category {url}: {exc}")

        # Also check Homepage recent updates for any newly consolidated PDFs not yet in category lists
        try:
            resp = await client.get(BASE_URL + "/")
            resp.raise_for_status()
            for doc_url, title, _ in _extract_links_from_html(resp.text, InstrumentCategory.YASA):
                if doc_url in seen_urls:
                    continue
                # Homepage links are sometimes icons/emoji with no text; fall back to
                # the file name so older consolidations listed only here are kept.
                if len(title) < 5:
                    title = clean_whitespace(
                        re.sub(r"[_\d]+$", "", Path(urllib.parse.unquote(urllib.parse.urlsplit(doc_url).path)).stem)
                    )
                    filename_titled.add(doc_url)
                if len(title) >= 5:
                    cat = InstrumentCategory.TUZUK if re.search(r"T[ÜU]Z[ÜU](?:[ĞG]|K)", title, re.I) else InstrumentCategory.YASA
                    if "ANAYASA" in title.upper():
                        cat = InstrumentCategory.ANAYASA
                    seen_urls.add(doc_url)
                    discovered.append((doc_url, title, cat))
        except Exception as exc:
            print(f"[crawler] WARN homepage fetch failed: {exc}")

        if limit > 0:
            discovered = discovered[:limit]

        print(f"[crawler] Discovered {len(discovered)} documents on mevzuat.gov.ct.tr")

        sem = asyncio.Semaphore(concurrency)
        records: list[CrawledDocRecord] = []
        stats = {"reused_304": 0, "downloaded": 0, "kept_after_error": 0}

        async def fetch_one(doc_url: str, title: str, cat: InstrumentCategory) -> Optional[CrawledDocRecord]:
            # Consolidated texts are often replaced in place at the same URL, so a
            # cached copy is only reused when the server confirms it is unchanged
            # (conditional GET -> 304). Without validators we re-download.
            cached: Optional[dict] = None
            cond_headers: dict[str, str] = {}
            if doc_url in existing:
                rec_d = existing[doc_url]
                lp = Path(rec_d["local_path"])
                if lp.exists() and lp.stat().st_size > 200:
                    cached = rec_d
                    if rec_d.get("etag"):
                        cond_headers["If-None-Match"] = rec_d["etag"]
                    if rec_d.get("last_modified"):
                        cond_headers["If-Modified-Since"] = rec_d["last_modified"]

            async with sem:
                try:
                    r = await client.get(doc_url, headers=cond_headers)
                    if r.status_code == 304 and cached is not None:
                        stats["reused_304"] += 1
                        lp = Path(cached["local_path"])
                        return CrawledDocRecord(
                            source_url=doc_url,
                            category=cat.value,
                            link_title=title or cached.get("link_title", ""),
                            local_path=str(lp),
                            sha256=cached["sha256"],
                            size_bytes=lp.stat().st_size,
                            etag=cached.get("etag", ""),
                            last_modified=cached.get("last_modified", ""),
                        )
                    r.raise_for_status()
                    data = r.content
                    if len(data) < 200:
                        return None
                    digest = hashlib.sha256(data).hexdigest()
                    ext = Path(urllib.parse.urlsplit(doc_url).path).suffix.lower() or ".pdf"
                    fname = f"{slugify(title or Path(urllib.parse.unquote(doc_url)).stem, max_len=64)}_{digest[:8]}{ext}"
                    dest = raw_dir / fname
                    dest.write_bytes(data)
                    stats["downloaded"] += 1
                    return CrawledDocRecord(
                        source_url=doc_url,
                        category=cat.value,
                        link_title=title,
                        local_path=str(dest),
                        sha256=digest,
                        size_bytes=len(data),
                        etag=r.headers.get("etag", ""),
                        last_modified=r.headers.get("last-modified", ""),
                    )
                except Exception as exc:
                    print(f"[crawler] WARN download failed {doc_url}: {exc}")
                    if cached is not None:
                        stats["kept_after_error"] += 1
                        # Keep serving the last good copy rather than dropping the law
                        lp = Path(cached["local_path"])
                        return CrawledDocRecord(
                            source_url=doc_url,
                            category=cat.value,
                            link_title=title or cached.get("link_title", ""),
                            local_path=str(lp),
                            sha256=cached["sha256"],
                            size_bytes=lp.stat().st_size,
                            etag=cached.get("etag", ""),
                            last_modified=cached.get("last_modified", ""),
                        )
                    return None

        tasks = [fetch_one(u, t, c) for u, t, c in discovered]
        for res in await asyncio.gather(*tasks):
            if res is not None:
                res.title_from_filename = res.source_url in filename_titled
                records.append(res)

    manifest_path.write_text(
        json.dumps([asdict(r) for r in records], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"[crawler] Downloaded/verified {len(records)} files -> {manifest_path}")
    print(
        f"[crawler] reused {stats['reused_304']} (304), downloaded {stats['downloaded']}, "
        f"kept cached after error {stats['kept_after_error']}"
    )
    return records
