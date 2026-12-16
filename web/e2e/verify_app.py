"""Phase 5 Closed-Loop Playwright E2E Verification Suite for KKTC Mevzuat Online."""

from __future__ import annotations

import os
import re
import sys
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")

# E2E_BASE_PATH mirrors NEXT_PUBLIC_BASE_PATH (e.g. "/kktc-mevzuat-online" on GitHub Pages).
BASE_PATH = os.environ.get("E2E_BASE_PATH", "").rstrip("/")
BASE_URL = f"http://127.0.0.1:3000{BASE_PATH}"


def run_e2e():
    console_errors: list[str] = []
    page_errors: list[str] = []

    with sync_playwright() as p:
        browser = None
        for ch in ("msedge", "chrome", None):
            try:
                browser = p.chromium.launch(headless=True, channel=ch) if ch else p.chromium.launch(headless=True)
                break
            except Exception:
                continue
        assert browser is not None, "No Chromium/Edge/Chrome browser available for Playwright"
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on("response", lambda res: print(f"  [HTTP {res.status}] {res.url}") if res.status >= 400 else None)

        # 1. Homepage check
        print("[E2E 1] Loading Homepage...")
        resp = page.goto(BASE_URL, wait_until="networkidle")
        assert resp is not None and resp.status == 200, f"Homepage status {resp}"
        body_text = page.locator("body").inner_text()
        assert "KKTC Mevzuat" in body_text
        assert "Mevzuat Metni" in body_text
        assert "328" in body_text or "32" in body_text
        print("  -> Homepage OK (live corpus stats visible)")

        # 2. Citizen Search Flow: "evlilikle vatandaşlık"
        print("[E2E 2] Testing Citizen Search ('evlilikle vatandaşlık')...")
        page.locator('[data-testid="hero-search-input"]').fill("evlilikle vatandaşlık")
        page.locator('[data-testid="hero-search-submit"]').click()
        page.wait_for_url(re.compile(r"/arama"), timeout=10000)
        page.locator('[data-testid="search-article-hit"]').first.wait_for(state="visible", timeout=10000)
        assert "/arama" in page.url
        search_txt = page.locator("body").inner_text()
        assert "Vatandaş Kavram Genişletmesi" in search_txt, "Citizen synonym banner missing!"
        assert "YURTTAŞLIK" in search_txt.upper(), "Yurttaşlık Yasası missing from citizen search!"
        print("  -> Citizen synonym search OK")

        # 3. Lawyer Command Palette Direct Jump: "25/1993 m.20A"
        print("[E2E 3] Testing Lawyer Command Palette ('25/1993 m.20A')...")
        page.locator('[data-testid="open-command-palette"]').click()
        page.locator('[data-testid="command-palette-input"]').fill("25/1993 m.20A")
        dj_loc = page.locator('[data-testid="direct-jump-result"]')
        dj_loc.wait_for(state="visible", timeout=8000)
        dj_text = dj_loc.inner_text()
        dj_href = dj_loc.get_attribute("href")
        assert "YASA:25/1993" in dj_text and "20A" in dj_text
        dj_loc.click()
        try:
            page.locator('[data-testid="article-madde-5"]').wait_for(state="visible", timeout=8000)
        except Exception:
            print("  DEBUG URL:", page.url)
            print("  DEBUG CONSOLE ERRORS:", console_errors)
            print("  DEBUG PAGE ERRORS:", page_errors)
            print("  DEBUG BODY SNIPPET:", page.locator("body").inner_text()[:500])
            raise
        assert "/mevzuat/" in page.url
        print(f"  -> Direct jump landed on {page.url}")

        # 4. Authentic Marginal-Rail Reader checks on 25/1993 Yurttaşlık Yasası
        print("[E2E 4] Verifying KKTC Marginal Rail, Amendments, Fasıl 274 Ref & PDF Drawer...")
        m5 = page.locator('[data-testid="article-madde-5"]').inner_text()
        assert "Evlat Edinme Yolu ile Yurttaşlığın Kazanılması" in m5
        assert "Fasıl 274" in m5
        assert "2.3/2022" in m5

        m2 = page.locator('[data-testid="article-madde-2"]').inner_text()
        assert "Çocuk" in m2 and "2.52/2026" in m2

        # Open Side-by-Side Original PDF Verifier Drawer & verify official source_url link
        page.locator('[data-testid="open-pdf-drawer"]').click()
        page.locator('[data-testid="pdf-verifier-drawer"]').wait_for(state="visible", timeout=5000)
        pdf_href = page.locator('[data-testid="pdf-external-link"]').get_attribute("href")
        assert pdf_href and "mevzuat.gov.ct.tr" in pdf_href, f"Unexpected PDF href: {pdf_href}"
        slug = page.url.split("/mevzuat/")[1].split("#")[0].split("?")[0].rstrip("/")
        print("  -> Marginal rail, Fasıl 274, 2.52/2026 & Official PDF Verifier OK")

        # 5. Cezaevi Tüzüğü: Enabling law + Repealed toggle + Mobile layout overflow check
        print("[E2E 5] Testing Cezaevi Tüzüğü (Enabling law + Mülga toggle)...")
        resp_t = page.goto(f"{BASE_URL}/mevzuat/cezaevi-tuzugu", wait_until="networkidle")
        assert resp_t is not None and resp_t.status == 200
        tz_txt = page.locator("body").inner_text()
        assert "Fasıl 286" in tz_txt or "Cezaevi Disiplin Yasası" in tz_txt
        assert "A.E.290/2014" in tz_txt or "A.E.93/2017" in tz_txt
        toggle = page.locator('[data-testid="toggle-repealed"]')
        assert toggle.is_visible()
        before_count = page.locator("article[id]").count()
        toggle.click()
        after_count = page.locator("article[id]").count()
        assert after_count < before_count, f"Expected repealed toggle to hide articles ({before_count} -> {after_count})"
        print(f"  -> Repealed toggle OK ({before_count} -> {after_count} visible articles)")
        history = page.locator('[data-testid="version-history"]')
        assert history.is_visible(), "Expected Sürüm Geçmişi panel on Cezaevi Tüzüğü"
        arsiv_href = history.locator('a[href*="/arsiv/"]').first.get_attribute("href")
        arsiv_resp = page.request.get(f"http://127.0.0.1:3000{arsiv_href}")
        assert arsiv_resp.status == 200 and arsiv_resp.body()[:4] == b"%PDF", f"Archive link broken: {arsiv_href}"
        print(f"  -> Version history OK ({arsiv_href})")

        # 6. Directory, Citation Graph & Admin Upload pages
        print("[E2E 6] Checking /kategoriler/FASIL, /atif-agi, /yonetim...")
        for path in ["/kategoriler/FASIL", "/atif-agi", "/yonetim"]:
            r = page.goto(f"{BASE_URL}{path}", wait_until="networkidle")
            assert r is not None and r.status == 200, f"{path} failed with {r}"
        print("  -> All routes return 200 OK")

        # 7. Mobile viewport responsiveness check (390x844)
        print("[E2E 7] Checking mobile viewport overflow (390x844)...")
        page.set_viewport_size({"width": 390, "height": 844})
        page.goto(f"{BASE_URL}/mevzuat/{slug}", wait_until="networkidle")
        overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert overflow <= 4, f"Horizontal overflow detected on mobile: {overflow}px"
        print(f"  -> Mobile viewport OK (overflow={overflow}px)")

        browser.close()

    assert not page_errors, f"Uncaught page errors: {page_errors}"
    assert not console_errors, f"Console errors: {console_errors}"
    print("\nALL 7 PLAYWRIGHT E2E CHECKS PASSED WITH ZERO ERRORS!")


if __name__ == "__main__":
    run_e2e()
