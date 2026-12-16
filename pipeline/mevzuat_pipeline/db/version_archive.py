"""Durable archive of superseded consolidated texts ("eski sürümler").

CI rebuilds mevzuat.db from scratch on every run, so instrument_versions only
knows about files that mevzuat.gov.ct.tr lists *right now*. This module keeps a
manifest of every version ever seen (data/archive/versions.json, persisted via
the Actions cache) and a sha-named copy of every superseded file. Both are
published with the site (web/public/data/versions-archive.json and
web/public/arsiv/), so if the cache is evicted the archive is restored from the
live site on the next run.
"""

from __future__ import annotations

import json
import re
import shutil
import sqlite3
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

ARCHIVE_FORMAT = 1


def _date_from(label: Optional[str], source_url: Optional[str]) -> Optional[str]:
    """Consolidation date as YYYY-MM-DD, from the parser label or the gov filename."""
    if label:
        m = re.match(r"(\d{4}-\d{2}-\d{2})", label)
        if m:
            return m.group(1)
    if source_url:
        name = urllib.request.unquote(source_url.rsplit("/", 1)[-1])
        m = re.search(r"(\d{1,2})_(\d{1,2})_(\d{2,4})(?!\d)", name)
        if m:
            d, mo, y = (int(x) for x in m.groups())
            if y < 100:
                y += 2000
            if 1 <= d <= 31 and 1 <= mo <= 12:
                return f"{y:04d}-{mo:02d}-{d:02d}"
    return None


def _file_name(sha256: str, source_url: Optional[str], source_file_path: Optional[str]) -> str:
    ext = Path(source_file_path or source_url or "").suffix.lower() or ".pdf"
    if not re.fullmatch(r"\.[a-z0-9]{2,5}", ext):
        ext = ".pdf"
    return f"{sha256[:16]}{ext}"


def _fetch(url: str, timeout: float = 60.0) -> Optional[bytes]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "KKTC-Mevzuat-Online-Archive/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except Exception as exc:  # network/404: archive simply starts empty
        print(f"[archive] could not fetch {url}: {exc}")
        return None


def _restore_from_site(site_url: str, manifest_path: Path, files_dir: Path) -> None:
    """Cache was evicted: rebuild the local archive from the previously published site."""
    base = site_url.rstrip("/")
    data = _fetch(f"{base}/data/versions-archive.json")
    if not data:
        return
    try:
        published = json.loads(data)
    except ValueError:
        return
    entries = published.get("entries") or []
    restored = 0
    for e in entries:
        fname = e.get("file")
        if not fname or (files_dir / fname).exists():
            continue
        blob = _fetch(f"{base}/arsiv/{fname}")
        if blob:
            (files_dir / fname).write_bytes(blob)
            restored += 1
    manifest_path.write_text(json.dumps({"format": ARCHIVE_FORMAT, "entries": entries}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[archive] restored {len(entries)} manifest entries and {restored} files from {base}")


def update_version_archive(
    db_path: Path,
    archive_dir: Path,
    public_dir: Path,
    site_url: Optional[str] = None,
) -> dict[str, int]:
    """Merge the DB's versions into the archive and publish superseded texts.

    public_dir is web/public: writes public_dir/data/versions-archive.json and
    copies superseded files to public_dir/arsiv/.
    """
    files_dir = archive_dir / "files"
    files_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = archive_dir / "versions.json"
    if not manifest_path.exists() and site_url:
        _restore_from_site(site_url, manifest_path, files_dir)

    entries: dict[str, dict] = {}
    if manifest_path.exists():
        for e in json.loads(manifest_path.read_text(encoding="utf-8")).get("entries", []):
            entries[f"{e['instrument_key']}|{e['sha256']}"] = e

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    current: dict[str, dict] = {}  # instrument_key -> {sha256, slug, date}
    rows = conn.execute(
        """
        SELECT i.instrument_key, i.slug, i.last_amended_date, v.sha256, v.version_label,
               v.source_url, v.source_file_path, v.source_format, v.is_current
        FROM instrument_versions v JOIN instruments i ON i.id = v.instrument_id
        """
    ).fetchall()
    conn.close()

    for r in rows:
        key = f"{r['instrument_key']}|{r['sha256']}"
        e = entries.get(key) or {
            "instrument_key": r["instrument_key"],
            "sha256": r["sha256"],
            "first_seen": today,
        }
        e.update(
            {
                "slug": r["slug"],
                "label": r["version_label"],
                "date": _date_from(r["version_label"], r["source_url"]) or e.get("date"),
                "source_url": r["source_url"],
                "source_format": r["source_format"],
                "last_seen": today,
            }
        )
        # Keep the raw path so a later run can still archive this file once it is superseded.
        if r["source_file_path"]:
            e["raw_path"] = r["source_file_path"]
        entries[key] = e
        if r["is_current"]:
            current[r["instrument_key"]] = {
                "sha256": r["sha256"],
                "slug": r["slug"],
                "date": r["last_amended_date"] or e["date"],
            }

    # Copy every superseded version we can still find into the archive.
    archived_new = 0
    for e in entries.values():
        cur = current.get(e["instrument_key"])
        e["is_current"] = bool(cur and cur["sha256"] == e["sha256"])
        if cur:
            e["slug"] = cur["slug"]
        if e["is_current"] or e.get("file"):
            continue
        raw = Path(e.get("raw_path") or "")
        if raw.is_file():
            fname = _file_name(e["sha256"], e.get("source_url"), str(raw))
            dest = files_dir / fname
            if not dest.exists():
                shutil.copyfile(raw, dest)
                archived_new += 1
            e["file"] = fname

    ordered = sorted(entries.values(), key=lambda x: (x["instrument_key"], x.get("date") or "", x["sha256"]))
    manifest_path.write_text(
        json.dumps({"format": ARCHIVE_FORMAT, "entries": ordered}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    # Publish: only superseded versions that have a stored file and differ in date
    # from the current text (same-date files are duplicate uploads, not history).
    arsiv_dir = public_dir / "arsiv"
    if arsiv_dir.exists():
        shutil.rmtree(arsiv_dir)
    arsiv_dir.mkdir(parents=True, exist_ok=True)
    published: list[dict] = []
    for e in ordered:
        cur = current.get(e["instrument_key"])
        fname = e.get("file")
        if e["is_current"] or not fname or not (files_dir / fname).exists():
            continue
        if cur and e.get("date") and e["date"] == cur["date"]:
            continue
        shutil.copyfile(files_dir / fname, arsiv_dir / fname)
        published.append({k: e.get(k) for k in (
            "instrument_key", "slug", "sha256", "date", "label", "source_url",
            "source_format", "file", "first_seen", "last_seen",
        )})

    out = public_dir / "data" / "versions-archive.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(
            {"format": ARCHIVE_FORMAT, "generated_at_utc": datetime.now(timezone.utc).isoformat(), "entries": published},
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    stats = {"archive_entries": len(ordered), "archived_new_files": archived_new, "published_old_versions": len(published)}
    print(f"[archive] {stats}")
    return stats
