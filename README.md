<img src="assets/icon.svg" width="64" height="64" alt="">

# KKTC Mevzuat Online

Kuzey Kıbrıs Türk Cumhuriyeti (**`mevzuat.gov.ct.tr`**) mevzuat arşivindeki PDF ve Word (`.docx`, `.doc`, `.rtf`) belgelerini; **kenar başlıkları**, **fıkra hizalı değişiklik notları**, **iç/dış yasa atıfları**, **Tefsir sözlüğü**, **Cetveller** ve **Değişiklik Yasaları Geçici Maddeleri** korunarak **semantik HTML ve aranabilir veritabanına** dönüştüren hukuk platformu.

## Proje Yapısı

- `pipeline/` — Python 3.12 veri toplama, koordinat/OpenXML tabanlı AST ayrıştırıcı, atıf grafiği bağlayıcısı ve altın test paketi (`pytest`)
- `web/` — Next.js 15 App Router, TypeScript, Tailwind CSS v4, SQLite+FTS5 (Node 22 `node:sqlite`) arama ve 3 sütunlu hukuk okuyucu arayüzü
- `data/` — İndirilen resmi dosyalar (`data/raw/`), ayrıştırılmış AST kayıtları (`data/ast/`) ve FTS5 veritabanı (`data/mevzuat.db`)
- `PLAN.md` — Detaylı mimari analiz ve teknik şartname

## Hızlı Başlangıç

### 1. Web Uygulamasını Çalıştır

```powershell
cd web
pnpm install
pnpm dev
# Tarayıcıda aç: http://localhost:3000
```

Üretim derlemesi statik dışa aktarımdır (`web/out/`); `pnpm start` kullanılmaz:

```powershell
python -m mevzuat_pipeline.cli export-static   # PYTHONPATH=pipeline ile; web/public/data JSON indekslerini üretir
cd web
pnpm build
python -m http.server 3000 --directory out
```

### 2. `mevzuat.gov.ct.tr` Külliyatını Güncelle / Yeniden Tara

```powershell
$env:PYTHONPATH="pipeline"
python -m mevzuat_pipeline.cli ingest-gov --concurrency 8
```

Tek bir Word veya PDF dosyasını CLI ile ayrıştırıp veritabanına eklemek için (veya web arayüzündeki `/yonetim` ekranını kullanın):

```powershell
$env:PYTHONPATH="pipeline"
python -m mevzuat_pipeline.cli parse-file .\ornek.docx --category YASA --db .\data\mevzuat.db
```

### 3. Otomatik Doğrulama Testleri

```powershell
# Python ayrıştırıcı altın testleri
pytest -v pipeline/tests/test_parsers.py

# Playwright uçtan uca UI & arama testleri (web/out statik çıktısını sunar, test eder ve kapatır)
python web/e2e/run_e2e.py

# GitHub Pages alt yolunu test etmek için (PowerShell):
$env:NEXT_PUBLIC_BASE_PATH="/kktc-mevzuat-online"; $env:E2E_BASE_PATH="/kktc-mevzuat-online"
cd web; pnpm build; python e2e/run_e2e.py
```

## Yayın ve Otomatik Güncelleme

Site GitHub Pages'te yayınlanır: https://ryucel.github.io/kktc-mevzuat-online/

**İzleyici: Google Apps Script** (`scripts/google-apps-script-trigger.gs`). 6 saatte bir `mevzuat.gov.ct.tr` kategori sayfalarını tarar, her belgenin `ETag` / `Last-Modified` başlığına bakar ve yalnızca yeni ya da aynı adreste güncellenmiş bir belge varsa GitHub Actions'ı başlatır. Durum ve değişiklik günlüğü otomatik oluşturulan bir Google E-Tablosunda tutulur; değişiklik ve hata durumunda e-posta gönderilir. Kurulum adımları dosyanın başındadır (fine-grained token, yalnızca bu repo, **Actions: Read and write** izni).

**Yayın: GitHub Actions** (`.github/workflows/sync-and-deploy.yml`). Apps Script tetiklediğinde, `main` dalına her push'ta, elle ve haftalık yedek olarak (Pazar 03:00 UTC) çalışır:

1. `mevzuat.gov.ct.tr` taranır; önbellekteki dosyalar koşullu istekle (`If-None-Match` / `If-Modified-Since`) doğrulanır, yalnızca değişenler yeniden indirilir.
2. Belgeler ayrıştırılır, SQLite veritabanı ve statik arama indeksleri üretilir.
3. Veritabanında 300'den az mevzuat varsa (site kapalı, TLS hatası vb.) yayın **durdurulur**; mevcut site korunur.
4. Ayrıştırıcı testleri geçerse site GitHub Pages'e yayınlanır.
5. `CLOUDFLARE_API_TOKEN` ve `CLOUDFLARE_ACCOUNT_ID` secret'ları tanımlıysa ayrıca Cloudflare Pages'e (`kktc-mevzuat-online` projesi) yayınlanır. Projeyi önce bir kez oluşturun: `npx wrangler pages project create kktc-mevzuat-online`.

`mevzuat.gov.ct.tr` sertifika zincirini eksik gönderdiği için Let's Encrypt ara sertifikaları `pipeline/mevzuat_pipeline/certs/` altında gelir; Let's Encrypt ara sertifikalarını değiştirirse bu dosya yenilenmelidir.

Not: GitHub, 60 gün commit almayan depolarda zamanlanmış (haftalık yedek) çalışmayı kapatır; Apps Script tetiklemesi bundan etkilenmez.
