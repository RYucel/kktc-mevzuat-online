# KKTC Mevzuat Online — Mimari ve Uygulama Planı (Gemini Neon Uygulama Kılavuzu)

Bu doküman, Kuzey Kıbrıs Türk Cumhuriyeti (KKTC) Başbakanlık Merkezi Mevzuat Dairesi (**`https://mevzuat.gov.ct.tr`**) başta olmak üzere resmi kaynaklardaki PDF ve Word (`.docx`, `.doc`, `.rtf`) formatındaki mevzuat metinlerini; **kenar başlıkları (kenar maddeleri)**, **kenar değişiklik notları**, **iç/dış yasa atıfları**, **Tefsir (tanımlar)**, **Cetveller/Ekler** ve **Değişiklik Yasaları Geçici Maddeleri** dahil hiçbir yapısal veriyi kaybetmeden **semantik HTML ve aranabilir ilişkisel/atıf veritabanına** dönüştüren platformun uçtan uca mühendislik planıdır.

> **Önemli Not (Ampirik Analiz Bulguları):** Bu plan varsayımlara değil, `mevzuat.gov.ct.tr` ve `cm.gov.ct.tr` üzerinden indirilen gerçek mevzuat dosyalarının (`25/1993 Yurttaşlık Yasası`, `51/1995 Belediyeler Yasası`, `Fasıl 100`, `Cezaevi Tüzüğü`, `KKTC Anayasası` ve Meclis `.docx` şablonları) X/Y koordinat ve OpenXML (`<w:tbl>`, `<w:p>`) analizine dayanmaktadır.

---

## 1. Gerçek Mevzuat Belgelerinin Yapısal Anatomisi (Kritik Bulgular)

Sıradan PDF-to-Text veya Word-to-HTML (`mammoth` vb.) dönüştürücüleri KKTC mevzuatında **kesinlikle başarısız olur**; çünkü kenar notları cümlelerin ortasına karışır veya tüm yasa tek bir kırık HTML tablosuna dönüşür. Ayrıştırıcı (parser) aşağıdaki gerçek şablonların tamamını deterministik olarak işlemelidir:

### 1.1. Kaynak Portal (`mevzuat.gov.ct.tr`) Yapısı ve Tuzaklar
- **Platform:** DotNetNuke (DNN) CMS. Mevzuat bağlantıları statik HTML modülleri içinde alfabetik gruplar (`A-H`, `İ-P`, `R-Z`) halinde `/MEVZUAT/ANAYASA`, `/MEVZUAT/YASALAR`, `/MEVZUAT/TÜZÜKLER`, `/MEVZUAT/YÖNETMELİKLER`, `/MEVZUAT/EMİRNAMELER`, `/MEVZUAT/KARARNAMELER`, `/MEVZUAT/ULUSLARARASI-ANDLAŞMALAR` sayfalarında ve Anasayfa "Son Güncellenenler" listesinde `/Portals/48/...` altında sunulmaktadır.
- **Tuzak 1 — Bölünmüş `<a>` Etiketleri:** DNN editöründe tek bir yasa başlığı bazen aynı `href`'e giden ardışık iki `<a>` etiketine bölünmüştür (örn. ikinci link metni sadece `"YASASI"`, `"1"` veya `"☑️"` olabilmektedir). **Çözüm:** Crawler aynı `href`'i paylaşan ardışık linkleri birleştirmeli; asıl kanonik başlık ve sayıyı belge içi başlıktan çıkarmalıdır.
- **Tuzak 2 — Çoklu Konsolidasyon Sürümleri:** Anasayfada ve kategori fihristinde aynı tüzüğün/yasanın farklı tarihli birleştirilmiş PDF'leri bulunabilmektedir (örn. `CEZAEVI TUZUGU 23_03_26.pdf` ve `CEZAEVI TUZUGU 19_11_2026.pdf`). **Çözüm:** Her mevzuat kanonik bir `instrument_key` (`YASA:25/1993`, `FASIL:100`, `TUZUK:cezaevi-tuzugu`) ile tekilleştirilmeli; en güncel tarihli birleştirilmiş metin `is_current = true` olarak işaretlenirken eski dosyalar `document_versions` tablosunda sürüm geçmişi olarak saklanmalıdır.

### 1.2. PDF Belgelerinde 3 Farklı Sayfa Arketipi (A4: `595.3 × 842.0 pt`)
`mevzuat.gov.ct.tr` üzerindeki PDF'lerin büyük çoğunluğu Microsoft Word 2013/2019'dan dışa aktarılmış vektörel metinlerdir; ancak çizgili tablo kenarlığı olmadığı için `find_tables()` `0` döndürür. Ayrıştırma **X/Y koordinat bölgelendirmesi (coordinate zoning)** ile yapılmalıdır:

1. **Üst/Alt Bilgi Temizliği (Header/Footer Strip):**
   - `y0 < 55 pt` (sayfa numarası) ve `y0 > 738 pt` (`Merkezi Mevzuat Dairesi | https://mevzuat.gov.ct.tr/ | Tel: 227 17 01`) bölgelerindeki tüm metin blokları sayfa birleştirmeden **önce** temizlenmelidir; aksi halde sayfa sonlarında bölünen fıkraların ortasına kurum adresi girer.

2. **Arketip P1 — Klasik 3 Sütunlu KKTC Yasa / Fasıl / Tüzük Düzeni (İngiliz Common Law Mirası):**
   - **Bölge 1: Sol Kenar Sütunu (`x0 ∈ [45 pt, 156 pt]`):** Dört farklı semantik öğe barındırır:
     - **Tip A — Kenar Başlığı (Madde Başlığı):** Örn. `Kısa İsim`, `Tefsir`, `Evlat Edinme Yolu ile Yurttaşlığın Kazanılması`. (KKTC yasalarında madde başlığı maddenin üstünde değil, sol kenarda yer alır!)
     - **Tip B — Kenar Değişiklik Notu (Marginal Amendment Citation):**
       - Yasa formatı: `[Madde(Fıkra).]<Sayı>/<Yıl>` -> Örn. `2.52/2026`, `3(1).42/2026`, `3(2).42/2026`. (`42/2026` sayılı Değişiklik Yasası'nın `3`'üncü maddesinin `(2)`'nci fıkrası ile değiştirildiğini gösterir.)
       - Tüzük (Amme Enstrümanı) formatı: `[Madde(Fıkra).]A.E.<Sayı>/<Yıl>` veya `R.G.<Sayı> / <Tarih> / EK III / A.E.<Sayı>` -> Örn. `3(2).A.E.93/2017`, `47(1).A.E.290/14`.
       - **Kritik Y-Koordinatı Eşlemesi:** Kenar değişiklik notunun `y0` değeri çoğu zaman maddenin başıyla değil, doğrudan değiştirilen **alt fıkra `(5)`**, **bent `(h)`** veya **Tefsir tanımı (`"Çocuk"`)** ile aynı yatay hizadadır (`|Δy| ≤ 8 pt`). Parser, değişiklik notunu sadece maddeye değil, `y0` eşleşmesiyle **doğrudan ilgili fıkra/bent/tanım düğümüne** bağlamalıdır!
     - **Tip C — Kenar Yasa / Fasıl / Bölüm / Cetvel Atfı:** Örn. `Fasıl 274`, `Fasıl 6`, `.Bölüm 287` (`Bölüm` ve `Fasıl` KKTC hukukunda eş anlamlıdır -> `FASIL:287`), alt alta sıralı yasa numaraları (`45/1988`, `30/1989`, `26/1996`...), `CETVEL`.
     - **Tip D — Editoryal İşaretler:** `(+)`, `(*)` -> Sayfa altındaki ölçü/para birimi dönüştürme veya güncelleştirme önerisi dipnotlarına bağlanır (örn. `44/1977 sayılı Tartı ve Ölçüler Yasası` yarda->metre dönüşümü).
   - **Bölge 2: Madde Numarası Sütunu (`x0 ∈ [156 pt, 188 pt]`):**
     - `1.`, `20A.`, `97A.`, `161A.` gibi alfanümerik ek maddeleri desteklemelidir (`^\d+[A-ZÇĞİÖŞÜ]?\.$`).
     - **Mülga Maddeler:** Kenar başlığı boş olup gövdesi `"80. 25.A.E.290/14 Sayılı Değişiklik Tüzüğüyle yürürlükten kaldırıldı."` şeklinde olan maddeler `status = "repealed"` ve `repealed_by = "A.E.290/2014 m.25"` olarak modellenmelidir.
   - **Bölge 3: Madde Gövdesi ve Hiyerarşik Girintiler (`x0 ≥ 188 pt`) + Ortalanmış Başlıklar:**
     - Ortalanmış yapısal başlıklar: `KISIM` (`BİRİNCİ KISIM`, `I. KISIM`), `BÖLÜM`, alt gruplar (`(a) Yargılama İçin Tutuklu Bulundurulanlar`).
     - Fıkra: `(1)`, `(2)` (`x0 ≈ 194–202 pt`).
     - Bent: `(A)`, `(B)`, `(C)`, `(Ç)`... (`I` -> `İ`, `O` -> `Ö` Türkçe harf sırası!) veya `(a)`, `(b)`, `(c)`, `(ç)`... (`x0 ≈ 215–238 pt`).
     - Alt-bent: `(i)`, `(ii)`, `(iii)` (Bazen daktilo kaynaklı noktasız `(ı)`, `(ıı)` olarak yazılır -> parser `(ı)` ve `(i)` ayrımını bağlama göre doğru tanımalıdır!).
     - **Koşul Fıkraları ("Ancak, ..." / "Yine ancak, ..."):** Önceki bendin içine yutulmamalı, ayrı bir `<div class="proviso">` (`type: "proviso"`) düğümü olarak korunmalıdır.

3. **Arketip P2 — Üst Üste İstifli Başlık Düzeni (Örn. `KKTC Anayasası`):**
   - Sol kenar sütunu yoktur; `x0 ≈ 106 pt` hizasında kalın **Madde Başlığı** (`Hayat ve Vücut Bütünlüğü Hakkı`), hemen alt satırında kalın **`Madde 15`**, altında `(1)`, `(2)` fıkraları yer alır. Parser sayfa X-dağılım histogramından P1 vs P2 arketipini otomatik tespit etmelidir.

4. **Arketip P3 — Cetveller (`CETVEL`, `EK I`, `EK II`, `"CETVEL E"`) ve Taranmış (Scanned) PDF'ler:**
   - Belge sonundaki Cetvel/Ek sayfaları çizgisiz çok sütunlu tablolardır; X-koordinat kümelemesi (column clustering) ile gerçek HTML `<table>` yapısına dönüştürülmelidir.
   - Metin katmanı olmayan (taranmış görüntü) sayfalar tespit edildiğinde (`len(text.strip()) < 30` ve görüntü nesnesi var) OCR / Gemini Vision yapısal ayrıştırma yedek hattı (fallback) devreye girmelidir.

### 1.3. Word (`.docx`, `.doc`, `.rtf`) Belgelerinde 2 Farklı Şablon
- **Şablon W1 — Kenarlıksız 2 veya 3 Sütunlu Tablo (`<w:tbl>`):**
  - Tüm yasa tek bir Word tablosunun satırlarına yerleştirilmiştir (`Col 0`: Kenar başlığı ve yasa atıfları; `Col 1/2`: Madde no ve madde metni). Bazen uzun bir kenar başlığı alt alta 3 tablo satırına (`R[6]`, `R[7]`, `R[8]`) bölünür. Parser bu tabloyu ham `<table>` olarak basmamalı; satır birleştirme durum makinesiyle (state machine) standart `Madde` AST yapısına dönüştürmelidir. Gerçek veri tabloları (Cetveller, Bütçe kod tabloları) ise madde içi/sonu `<table>` olarak korunmalıdır.
- **Şablon W2 — Asılı Girinti ve Sekme (`\t` + `first_line_indent < 0` veya `<w:framePr>`):**
  - Örn. `'Kısa İsim\t1. Bu Yasa, ...'` (`left_indent ≈ 136pt`, `first_line_indent ≈ -131pt`). `\t` karakteri sol kenar alanını madde gövdesinden ayırır.
- **Eski `.doc` / `.rtf` Dosyaları:** İşleme hattının başında LibreOffice headless (`soffice --headless --convert-to docx`, Docker worker içinde hazır) veya Windows COM/dönüştürücü ile kayıpsız `.docx` formatına normalize edilip aynı W1/W2 parser'dan geçirilir.

### 1.4. Belge Başı ve Belge Sonu Özel Blokları
- **Belge Başı İçdüzen / Madde Dizini:** `... YASASININ İÇDÜZENİ` veya `MADDE DİZİNİ` bloğu ayrıştırılıp doğrulama (madde sayısı kontrolü) için kullanılır; ana madde listesinde mükerrer madde yaratmamalıdır.
- **Birleştirme Künyesi ve Dayanak Yasa:**
  - Yasalarda: `(58/1995, 5/2006, ... ve 71/2026 Sayılı Değişiklik Yasaları ile Değiştirilmiş ve Birleştirilmiş Şekli)` -> Değişiklik yasaları kronolojik dizi olarak çıkarılır.
  - Tüzüklerde: `CEZAEVİ DİSİPLİN YASASI (Fasıl 286 ve 48/1995 Sayılı Yasalar) 4. Madde Altında Yapılan Tüzük` -> `enabling_laws: ["FASIL:286", "YASA:48/1995"]`, `enabling_article: "4"` olarak kaydedilir.
- **Belge Sonu Değişiklik Yasaları Geçici ve Yürürlüğe Giriş Maddeleri:**
  - `... (DEĞİŞİKLİK) YASALARINDA YER ALAN GEÇİCİ MADDELERİ İLE YÜRÜRLÜĞE GİRİŞ MADDELERİ` başlığı altındaki her alt blok kendi değişiklik yasası (`21/2015`, `3/2022`, `52/2026`) ve `R.G. Yayım Tarihi` / `R.G. Sayısı` ile kapsamlandırılır (scoping). Böylece farklı değişiklik yasalarındaki `Geçici Madde 1` düğümleri birbiriyle çakışmaz ve kenardaki `2.52/2026` rozetine tıklandığında ilgili değişiklik yasasının yürürlük tarihi (`08.07.2026`) otomatik gösterilir!

---

## 2. Teknoloji Yığını ve Monorepo Mimarisi

Proje `C:\Users\SuperComputers\.t3\projects\kktc-mevzuat-online` kök dizininde kapalı çevrim (closed-loop) test edilebilir yapıda kurgulanacaktır:

```text
kktc-mevzuat-online/
├── docker-compose.yml          # PostgreSQL 16 (pgvector + pg_trgm + unaccent) + LibreOffice dönüştürücü servisi
├── PLAN.md                     # Bu uygulama kılavuzu
├── data/
│   ├── raw/                    # İndirilen orijinal PDF / DOCX / DOC dosyaları (SHA-256 içerik adresli)
│   └── ast/                    # Ayrıştırılmış ve doğrulanmış kanonik JSON AST çıktıları
├── pipeline/                   # Python 3.12 Veri Toplama, Ayrıştırma ve Atıf Çıkarım Motoru
│   ├── pyproject.toml
│   ├── mevzuat_pipeline/
│   │   ├── crawler/            # mevzuat.gov.ct.tr + cm.gov.ct.tr + yerel dosya yükleme adaptörleri
│   │   ├── parsers/
│   │   │   ├── pdf_parser.py   # PyMuPDF (fitz) X/Y koordinat bölgelendirme (P1, P2, P3)
│   │   │   ├── docx_parser.py  # python-docx W1 (Tablo) ve W2 (Sekme/Girinti) ayrıştırıcı
│   │   │   ├── cetvel_table.py # Çizgisiz Cetvel/Ek sayfalarından HTML <table> üretici
│   │   │   └── ocr_fallback.py # Taranmış sayfalar için OCR / VLM yedek ayrıştırıcı
│   │   ├── extractors/
│   │   │   ├── margin_notes.py # Kenar başlığı, kenar değişiklik kodu ve kenar atıf sınıflandırıcı
│   │   │   ├── citations.py    # Metin içi iç/dış yasa, Fasıl/Bölüm, Anayasa, A.E. atıf çıkarıcı
│   │   │   └── definitions.py  # Madde 2 (Tefsir/Yorum) terim ve tanım sözlüğü çıkarıcı
│   │   ├── models/
│   │   │   └── ast_schema.py   # Pydantic v2 Kanonik Mevzuat AST şeması
│   │   ├── renderer/
│   │   │   └── html_builder.py # AST -> Semantik, erişilebilir, anchor-id'li HTML üretici
│   │   ├── validator/
│   │   │   └── qa_checks.py    # Madde sıra sürekliliği, yetim kenar notu ve kalite skoru denetçisi
│   │   └── sync_db.py          # Doğrulanmış AST + HTML + Atıf Grafiğini PostgreSQL'e yazan yükleyici
│   └── tests/                  # Gerçek KKTC mevzuat örnekleriyle altın standart (golden) pytest testleri
└── web/                        # Next.js 15 (App Router, TypeScript, Tailwind CSS v4, Drizzle ORM)
    ├── package.json
    ├── drizzle.config.ts
    ├── src/
    │   ├── db/
    │   │   ├── schema.ts       # Drizzle PostgreSQL şeması (PGlite yerel test + Postgres/Supabase uyumlu)
    │   │   └── search.ts       # Hibrit arama (Doğrudan Atıf Atlama + Türkçe FTS/Trigram + Eş Anlamlılar)
    │   ├── app/
    │   │   ├── page.tsx                        # Anasayfa: Akıllı arama, kategoriler, son değişiklikler
    │   │   ├── arama/page.tsx                  # Fasetli gelişmiş hukukçu/vatandaş arama ekranı
    │   │   ├── mevzuat/[slug]/page.tsx         # 3 sütunlu etkileşimli mevzuat okuma ekranı
    │   │   ├── kategoriler/[kategori]/page.tsx # Anayasa, Yasalar, Fasıllar, Tüzükler, Yönetmelikler...
    │   │   ├── atif-agi/page.tsx               # Görsel yasa-tüzük-atıf grafiği gezgini
    │   │   ├── yonetim/page.tsx                # Yeni Word/PDF yükleme, ayrıştırma kalite raporu ve senkronizasyon
    │   │   └── api/                            # Arama, madde önizleme (hover), PDF sayfa dilimi ve yükleme API'leri
    │   └── components/
    │       ├── reader/
    │       │   ├── MarginalRailArticle.tsx     # KKTC 2-şeritli (Sol Kenar Alanı + Hiyerarşik Gövde) madde bileşeni
    │       │   ├── CitationPopover.tsx         # İç/dış atıf ve Tefsir tanımı üzerine gelince açılan önizleme kartı
    │       │   ├── AmendmentTimeline.tsx       # Değişiklik yasaları kronolojisi ve madde vurgulama filtresi
    │       │   ├── PdfPageVerifierModal.tsx    # "Orijinal PDF Sayfasında Gör" yan yana doğrulama çekmecesi
    │       │   └── TocSidebar.tsx              # Yapışkan İçdüzen / Madde ağacı ve madde içi hızlı filtre
    │       └── search/
    │           ├── CommandPalette.tsx          # Cmd/Ctrl+K anında maddeye atlama ("25/1993 m.8", "Fasıl 154")
    │           └── CitizenConceptHints.tsx     # Vatandaş kavram eşleştirme önerileri
    └── e2e/                                    # Playwright uçtan uca UI ve arama doğrulama testleri
```

> **Veritabanı Çalışma Modu (Sıfır Engel Prensibi):** Drizzle ORM şeması standart PostgreSQL üzerine kuruludur. Yerelde Docker açıkken `docker compose up -d` ile PostgreSQL 16 üzerinde, Docker kapalıysa veya CI testlerinde `@electric-sql/pglite` (WASM PostgreSQL — `pg_trgm` ve `pgvector` destekli) üzerinde, prod ortamında ise doğrudan **Supabase PostgreSQL** üzerinde tek satır kod değiştirmeden çalışmalıdır.

---

## 3. Veritabanı Şeması (PostgreSQL / Drizzle ORM)

### 3.1. Temel Tablolar
1. **`instruments` (Mevzuat Künyesi)**
   - `id` (UUID PK)
   - `instrument_key` (TEXT UNIQUE — Örn: `YASA:25/1993`, `FASIL:100`, `ANAYASA:KKTC-1985`, `TUZUK:cezaevi-tuzugu`)
   - `slug` (TEXT UNIQUE — Örn: `25-1993-yurttaslik-yasasi`, `fasil-100-agac-dikilmesi-koy-bolgeleri-yasasi`)
   - `category` (ENUM: `ANAYASA`, `YASA`, `FASIL`, `TUZUK`, `YONETMELIK`, `EMIRNAME`, `KARARNAME`, `ULUSLARARASI_ANDLASMA`)
   - `law_number` (TEXT NULL — Örn: `25/1993`)
   - `fasil_number` (INT NULL — Örn: `100`; hem `Fasıl 100` hem `Bölüm 100` buraya normalize edilir)
   - `year` (INT NULL — Örn: `1993`)
   - `title` (TEXT — Kanonik tam başlık)
   - `short_title` (TEXT NULL — Madde 1 Kısa İsim'den çıkarılan resmi kısa ad, örn. `"Yurttaşlık Yasası"`, atıf çözümlemede kritik!)
   - `status` (ENUM: `ACTIVE`, `REPEALED`, `HISTORICAL`)
   - `enacting_authority` (TEXT NULL — Cumhuriyet Meclisi, Bakanlar Kurulu vb.)
   - `enabling_article_text` (TEXT NULL — Tüzükler için `"Cezaevi Disiplin Yasası 4. Madde Altında Yapılan Tüzük"`)
   - `consolidated_summary` (TEXT NULL — Birleştirilmiş şekli alt başlığı)
   - `last_amended_date` (DATE NULL)
   - `source_url` (TEXT — Orijinal `mevzuat.gov.ct.tr` URL'si)
   - `current_version_id` (UUID FK -> `instrument_versions.id`)

2. **`instrument_versions` (Sürüm ve Dosya Arşivi)**
   - `id` (UUID PK), `instrument_id` (FK)
   - `version_label` (TEXT — Örn: `13.10.2026 Birleştirilmiş Metin`)
   - `source_file_path` (TEXT), `source_format` (`PDF`, `DOCX`, `DOC`, `RTF`), `sha256` (TEXT)
   - `ast_json` (JSONB — Tam yapısal AST), `parse_confidence` (NUMERIC), `parse_warnings` (JSONB)
   - `is_current` (BOOLEAN)

3. **`structural_divisions` (Kısım / Bölüm / Alt Başlık Ağacı)**
   - `id` (UUID PK), `version_id` (FK), `parent_id` (UUID NULL FK)
   - `division_type` (`KISIM`, `BOLUM`, `ALT_BOLUM`, `EK_BLOK`, `DEGISIKLIK_GECICI_BLOK`)
   - `number_label` (TEXT — Örn: `BİRİNCİ KISIM`, `I. KISIM`), `title` (TEXT — Örn: `Genel Kurallar`), `order_index` (INT)

4. **`articles` (Maddeler, Geçici Maddeler ve Cetveller)**
   - `id` (UUID PK), `instrument_id` (FK), `version_id` (FK), `division_id` (UUID NULL FK)
   - `anchor_id` (TEXT — Örn: `madde-20A`, `gecici-madde-1`, `degisiklik-52-2026-gecici-madde-1`, `cetvel-1`)
   - `article_type` (`STANDARD`, `PROVISIONAL`, `AMENDMENT_PROVISIONAL`, `AMENDMENT_ENTRY_INTO_FORCE`, `SCHEDULE`)
   - ` scoped_amendment_law` (TEXT NULL — Belge sonundaki değişiklik geçici maddeleri için örn. `52/2026`)
   - `number_raw` (TEXT — Örn: `20A`), `number_int` (INT — `20`), `number_suffix` (TEXT — `'A'`), `order_index` (INT)
   - `marginal_title` (TEXT NULL — **Kenar Başlığı**, örn. `"Evlat Edinme Yolu ile Yurttaşlığın Kazanılması"`)
   - `is_repealed` (BOOLEAN — Mülga mı?), `repealed_by_raw` (TEXT NULL)
   - `clauses_json` (JSONB — Fıkra `(1)` -> Bent `(A)` -> Alt-bent `(i)` -> Koşul `Ancak...` ağacı + alt-düğüm bazlı kenar notları ve sayfa numaraları)
   - `html_content` (TEXT — Önceden işlenmiş semantik HTML)
   - `plain_text` (TEXT — Arama motoru için temiz metin; kenar notları cümle aralarından arındırılmış!)
   - `source_page_start` (INT), `source_page_end` (INT)
   - `search_vector` (`TSVECTOR` — Ağırlıklı: `A`: `marginal_title`, `B`: tanımlanan terimler, `C`: `plain_text`)
   - `embedding` (`VECTOR(768)` NULL — Opsiyonel semantik arama vektörü)

5. **`marginal_annotations` (Kenar Değişiklik ve Kenar Atıf Kayıtları)**
   - `id` (UUID PK), `article_id` (FK), `clause_path` (TEXT NULL — Örn: `f1.bB` veya `def:Çocuk`)
   - `annotation_type` (`AMENDMENT_LAW`, `AMENDMENT_TUZUK_AE`, `MARGINAL_LAW_REF`, `MARGINAL_SCHEDULE_REF`, `EDITORIAL_NOTE`)
   - `raw_text` (TEXT — Örn: `3(2).42/2026`, `Fasıl 274`, `3(1).A.E.93/2017`)
   - `amending_instrument_ref` (TEXT NULL — Örn: `YASA:42/2026` veya `AE:93/2017`)
   - `amending_clause_ref` (TEXT NULL — Örn: `3(2)`)
   - `resmi_gazete_date` (DATE NULL), `resmi_gazete_no` (TEXT NULL)
   - `target_instrument_id` (UUID NULL FK -> `instruments.id` — Veritabanında mevcutsa doğrudan bağlantı!)

6. **`citations` (Yönlü Mevzuat Atıf Grafiği — İç, Dış ve Dayanak Bağlantıları)**
   - `id` (UUID PK)
   - `source_instrument_id` (FK), `source_article_id` (FK NULL), `source_clause_path` (TEXT NULL)
   - `citation_origin` (`INLINE_TEXT`, `MARGINAL_GUTTER`, `ENABLING_CLAUSE`, `REPEAL_CLAUSE`)
   - `citation_scope` (`INTERNAL`, `EXTERNAL`)
   - `raw_match` (TEXT — Örn: `"44/1977 sayılı Tartı ve Ölçüler Yasası"`, `"8'inci maddesinin (1)'inci fıkrasının (B) bendi"`)
   - `target_instrument_key` (TEXT — Örn: `YASA:44/1977`, `FASIL:274`)
   - `target_instrument_id` (UUID NULL FK -> `instruments.id` — Yeni yasalar yüklendikçe otomatik çözümlenir / lazy resolution!)
   - `target_article_anchor` (TEXT NULL — Örn: `madde-8`), `target_clause_path` (TEXT NULL — Örn: `f1.bB`)

7. **`defined_terms` (Tefsir / Yorum Maddesi Terimler Sözlüğü)**
   - `id` (UUID PK), `instrument_id` (FK), `article_id` (FK)
   - `term` (TEXT — Örn: `"Çocuk"`, `"Ağaç Dikme Bölgesi"`, `"Bakan"`)
   - `term_normalized` (TEXT), `definition_text` (TEXT), `definition_html` (TEXT), `amended_by_raw` (TEXT NULL)

---

## 4. Ayrıştırma ve Atıf Çıkarım Algoritmaları (Adım Adım Kurallar)

### 4.1. Kenar Alanı Sınıflandırma Kuralları (`margin_notes.py`)
Sol kenar sütunundaki (`x0 < 156 pt` veya Word Tablo `Col 0`) her satır/blok aşağıdaki öncelik sırasıyla sınıflandırılır:
1. **Değişiklik Notu Regex'leri:**
   - Yasa değişikliği: `^(?:(?P<art>\d+[A-Z]?)(?:\((?P<cl>\d+)\))?\s*\.\s*)?(?P<num>\d{1,3})\s*/\s*(?P<yr>\d{2,4})$` (Örn: `2.52/2026`, `3(2).42/2026`, `58/1995`)
   - Tüzük (A.E.) değişikliği: `^(?:(?P<art>\d+[A-Z]?)(?:\((?P<cl>\d+)\))?\s*\.\s*)?A\.?\s*E\.?\s*(?P<num>\d{1,4})\s*/\s*(?P<yr>\d{2,4})$` (Örn: `3(2).A.E.93/2017`, `47(1).A.E.290/14`)
   - Resmi Gazete bloğu: `R\.?\s*G\.?\s*(?P<rg>\d+)?.*?(?P<dt>\d{1,2}\.\d{1,2}\.\d{2,4}).*?A\.?\s*E\.?\s*(?P<ae>\d+)`
   - *İki haneli yıl düzeltmesi:* `/14` -> `/2014`, `/07` -> `/2007`, `/95` -> `/1995` (`yr < 50 ? 2000 + yr : 1900 + yr`).
2. **Fasıl / Bölüm Atfı Regex'i:**
   - `^\.?\s*(?:FASIL|Fasıl|BÖLÜM|Bölüm|Cap\.?)\s*(?P<fasil>\d+)\b` -> Kanonik hedef: `FASIL:<fasil>`.
3. **Cetvel / Ek Referansı:**
   - `^(?:CETVEL|Cetvel|EK|Ek)(?:\s+[IⅤX0-9A-ZÇĞİÖŞÜ]+)?$` -> İlgili Cetvel anchor'ına kenar bağlantısı.
4. **Editoryal Sembol:** `^\(\+\)$` veya `^\(\*\)$` -> Sayfa altındaki aynı sembollü dipnotla eşleştirilir.
5. **Kenar Başlığı (Marginal Heading):** Yukarıdaki kod kalıplarına uymayan Türkçe metin satırları madde hizasında (`y0` madde başlangıcına yakın) birleştirilerek maddenin **`marginal_title`** alanı oluşturulur (tire ile bölünmüş satır sonları `Yorumlandırıl-\nmasındaki` -> `Yorumlandırılmasındaki` şeklinde birleştirilir).

### 4.2. Eşzamanlı İç + Kenar Atıf Çözümleyici (`citations.py`)
1. **Başlık Eşleme Sözlüğü (`Title Alias Dictionary`):** Veritabanındaki tüm mevzuatın `title` ve `short_title` değerlerinden (örn. `"Evlat Edinme Yasası"` -> `FASIL:274`, `"Hukuk Muhakemeleri Usulü Yasası"` -> `FASIL:6`, `"Ceza Yasası"` -> `FASIL:154`) otomatik bir Aho-Corasick / Trie sözlüğü üretilir.
2. **Kenar-Metin Çapraz Doğrulaması:** Madde metninde `"Evlat Edinme Yasasındaki anlamı taşır"` geçiyor ve aynı maddenin sol kenarında `Fasıl 274` yazıyorsa, metin içindeki `"Evlat Edinme Yasası"` ifadesi doğrudan `FASIL:274` bağlantısıyla sarılır (`<a data-cite="FASIL:274">`).
3. **Zincirleme Madde/Fıkra/Bent Çözümleme:**
   - `"bu Yasanın 8'inci maddesinin (1)'inci fıkrasının yalnız (B) ve (C) bendlerindeki"` ifadesi ayrıştırıldığında iki ayrı derin hedef üretir: `#madde-8-f1-bB` ve `#madde-8-f1-bC`.
   - `"116'ncı, 117'nci ve 118'nci maddelerinde"` çoğul atıfları üç ayrı tıklanabilir bağlantıya bölünür.

---

## 5. Arama Motoru ve Hukukçu / Vatandaş Deneyimi (UX) Tasarımı

### 5.1. Üç Katmanlı Hibrit Arama Motoru
1. **Katman 1 — Doğrudan Hukuki Atıf Atlama (Deterministik, `<20ms`):**
   - Kullanıcı arama kutusuna veya `Ctrl+K` paletine `25/1993 m.8`, `51/1995 madde 12`, `Fasıl 154`, `Bölüm 100 m.15`, `Anayasa 159(1)(b)` veya `A.E. 290/2014` yazdığında regex sorgu ayrıştırıcısı doğrudan ilgili yasanın ilgili maddesine yönlendirir veya en üstte **"Doğrudan Maddeye Git"** kartı çıkarır.
2. **Katman 2 — Türkçe Hukuki Tam Metin + Trigram Bulanık Arama (BM25 / FTS + `pg_trgm`):**
   - Türkçe karakter duyarsızlaştırma (`I/ı/İ/i` doğru dönüşümü — `toLocaleLowerCase('tr-TR')`!) ve yazım hatası toleransı (`yurttaslik` == `yurttaşlık`).
   - Alan ağırlıklandırması: Mevzuat Başlığı / Kısa İsim (`1.0`) > **Kenar Başlığı (`0.9`)** > Tefsir Tanımları (`0.8`) > Madde Metni (`0.5`) > Cetveller (`0.4`).
   - Faset filtreleri: Mevzuat Türü (`Anayasa`, `Yasa`, `Fasıl`, `Tüzük`...), Yıl Aralığı, Fasıl Numarası, Durum (`Yürürlükte` / `Mülga Dahil`), Değişiklik Yasası filtresi, Dayanak Yasa filtresi.
3. **Katman 3 — Vatandaş Dostu Kavram & Eş Anlamlılar Katmanı (+ Opsiyonel Vektör Arama):**
   - KKTC mevzuat terminolojisi Kıbrıs Türkçesi ve İngiliz hukuku çevirisi terimler içerdiğinden vatandaşın günlük dilini resmi terimlere genişleten yerleşik **`KKTC Hukuk Eş Anlamlılar Sözlüğü`** uygulanır:
     - `vatandaşlık` ↔ `yurttaşlık`
     - `oturma izni / göç` ↔ `muhaceret / ikamet izni`
     - `ehliyet` ↔ `sürüş ehliyeti / motorlu araçlar`
     - `iyi hal indirimi` ↔ `müterakki bağışlama`
     - `şirket kurma` ↔ `Fasıl 113 limited şirketler`
     - `borçtan hapis` ↔ `hükümlü borçlu / iaşe ve ibate`
     - `miras` ↔ `tereke / vasiyetnameler`
     - `kira / tahliye` ↔ `kira kontrol / mal sahibi`
   - Arama sonuçlarında eşleşen madde kendi **Kenar Başlığı** ve **Kısım/Bölüm yolu (breadcrumb)** ile birlikte vurgulanmış snippet olarak gösterilir.

### 5.2. Mevzuat Okuma Ekranı (`/mevzuat/[slug]`) — Hukukçu & Vatandaş İçin Özel Özellikler
1. **Otantik KKTC 2-Şeritli Madde Görünümü (`MarginalRailArticle`):**
   - Masaüstünde her madde CSS Grid ile `[200px Sol Kenar Sütunu | 1fr Madde Gövdesi]` olarak dizilir:
     - Sol sütunda kalın **Kenar Başlığı**, altında tıklanabilir mavi **Yasa/Fasıl Atıf Rozetleri** (`Fasıl 274`) ve kehribar rengi **Değişiklik Rozetleri** (`3(2).42/2026` — ilgili fıkranın tam sol hizasında!).
     - Mobilde sol kenar sütunu madde numarasının yanına zarif bir başlık ve katlanabilir rozet satırı olarak otomatik adapte olur.
2. **Üzerine Gelince (Hover / Tap) Anında Önizleme:**
   - Metin içindeki veya kenardaki bir madde/yasa atfının üzerine gelindiğinde sayfadan ayrılmadan ilgili maddenin metnini gösteren `CitationPopover` açılır.
   - **Tefsir Terim İpucu (Aç/Kapat Anahtarlı):** Mevzuatın 2'nci maddesinde (`Tefsir`) tanımlanmış terimler metin içinde ince noktalı alt çizgiyle işaretlenir; üzerine gelindiğinde o yasadaki resmi tanımı görünür.
3. **Hukukçu Araç Çubuğu (Her Maddede):**
   - `Atıf Kopyala`: Tek tıkla mahkeme dilekçesine uygun formatta kopyalar -> `"25/1993 Sayılı Yurttaşlık Yasası, Madde 8(1)(B)"` + kalıcı URL.
   - `Orijinal PDF Sayfasında Gör (Sayfa 5)`: Yan çekmecede orijinal resmi PDF'in tam o sayfasını açar (hukuki güvenilirlik ve mahkeme doğrulaması için %100 şeffaflık).
   - `Mülga Maddeleri Göster / Gizle` ve `Değişiklik Rozetlerini Vurgula` anahtarları.
4. **Sağ Bağlam Paneli (Atıf Ağı ve Kronoloji):**
   - **Değişiklik Kronolojisi:** Yasayı değiştiren tüm yasaların (`58/1995` ... `71/2026`) Resmi Gazete tarihleriyle zaman çizelgesi. Bir değişiklik yasasına tıklandığında bu yasayla değişen tüm maddeler/fıkralar sayfada sarı kenarlıkla filtrelenir ve en alttaki ilgili `Geçici Madde` bloğuna bağlantı verilir!
   - **İlişkili Mevzuat & Tüzükler:**
     - Yasa sayfasındaysa: *"Bu Yasa Altında Çıkarılan Tüzükler"*, *"Atıf Yapılan Yasalar"*, *"Bu Yasaya Atıf Yapan Mevzuat"*.
     - Tüzük sayfasındaysa: *"Dayanak Yasa (Örn: Fasıl 286 Cezaevi Disiplin Yasası m.4)"*.

---

## 6. Gemini Neon İçin Fazlandırılmış Uygulama Adımları (Execution Checklist)

Gemini Neon bu planı uygularken her fazın sonunda **kendi kendine kapalı çevrim testlerini (closed-loop verification)** çalıştırıp doğrulamadan bir sonraki faza geçmemelidir.

### Faz 1: Altyapı, Şema ve Kanonik AST Kurulumu
- [ ] Monorepo dizin yapısını (`pipeline/`, `web/`, `data/`, `docker-compose.yml`) oluştur.
- [ ] PostgreSQL / PGlite uyumlu Drizzle ORM şemasını (`web/src/db/schema.ts`) ve SQL migration'larını (`pg_trgm`, Türkçe arama indeksleri) hazırla.
- [ ] Python `pipeline/mevzuat_pipeline/models/ast_schema.py` içinde Pydantic v2 Kanonik Mevzuat AST modellerini tanımla.

### Faz 2: KKTC PDF & Word Ayrıştırıcı Motoru ve Altın Testler (En Kritik Faz!)
- [ ] `mevzuat.gov.ct.tr` crawler modülünü yaz: Tüm kategorileri ve anasayfayı tarasın, bölünmüş `<a>` etiketlerini birleştirsin, SHA-256 ile dosyaları `data/raw/` altına indirsin ve sürüm tekilleştirmesi yapsın.
- [ ] `pdf_parser.py` içinde:
  - Üst/alt bilgi (`Merkezi Mevzuat Dairesi` footer) temizleyicisini,
  - Arketip P1 (3 sütunlu sol kenar alanı `x0 < 156pt` + madde no `156..188pt` + fıkra/bent/koşul girinti ağacı + Y-koordinatıyla alt-fıkraya değişiklik notu bağlama),
  - Arketip P2 (`KKTC Anayasası` istifli başlık düzeni),
  - Belge başı `İçdüzen` ayrıştırıcısı, `Mülga` madde tespiti, alfanümerik maddeler (`20A`, `97A`), `Cetvel/Ek` tablo çıkarıcısı ve belge sonu `Değişiklik Yasaları Geçici/Yürürlük Maddeleri` kapsamlandırıcısını kodla.
- [ ] `docx_parser.py` içinde hem **Şablon W1 (Kenarlıksız 2/3 sütunlu Word tablosu)** hem **Şablon W2 (Asılı girinti + `\t` sekme)** ayrıştırıcılarını ve `.doc`/`.rtf` dönüşüm kancasını kodla.
- [ ] `margin_notes.py`, `citations.py` ve `definitions.py` ile kenar değişiklik kodlarını (`3(2).42/2026`, `3(1).A.E.93/2017`), `Fasıl`/`Bölüm` normalizasyonunu (`Bölüm 287` -> `FASIL:287`), metin içi iç/dış atıfları ve Madde 2 `Tefsir` tanımlarını çıkar.
- [ ] **Kapalı Çevrim Doğrulama 1 (`pytest`):** Gerçek örnekler (`KKTC Anayasası`, `25/1993 Yurttaşlık Yasası`, `51/1995 Belediyeler Yasası`, `Fasıl 100`, `Cezaevi Tüzüğü` ve örnek `.docx` dosyaları) üzerinde otomatik birim testleri çalıştır:
  - Hiçbir cümlenin ortasında `Merkezi Mevzuat Dairesi` veya `2.52/2026` gibi kenar notu kalmadığını doğrula.
  - `25/1993` içinde Madde `1..28` + `20A` + `Geçici Madde 1` + `CETVEL` + değişiklik geçici maddelerinin eksiksiz çıktığını doğrula.
  - Madde 5'in kenar başlığının ve `Fasıl 274` kenar atfının doğru ayrıştığını doğrula.

### Faz 3: Tüm Külliyatın İçe Aktarımı, Veritabanı Senkronizasyonu ve Atıf Grafiği
- [ ] Crawler ile `mevzuat.gov.ct.tr` üzerindeki tüm mevcut mevzuatı çek, AST parser'dan geçir, `qa_checks.py` ile kalite raporu üret ve veritabanına yükle (`sync_db.py`).
- [ ] İkinci geçişte (second-pass linker) tüm dış atıfları (`citations.target_instrument_id` ve `marginal_annotations.target_instrument_id`) Başlık Sözlüğü ve `instrument_key` üzerinden birbirine bağla (Dayanak Yasa ↔ Tüzük çift yönlü bağları dahil).

### Faz 4: Web Platformu, Hibrit Arama API'si ve Etkileşimli Okuyucu Arayüzü
- [ ] Next.js 15 uygulamasını kur; kurumsal, yüksek okunabilirlikli tipografi (madde metni için okunaklı serif/sans seçeneği, açık/koyu/sepya okuma temaları, yazdırma CSS'i) tasarla.
- [ ] 3 katmanlı Arama API'sini (`/api/search`) ve `Cmd/Ctrl+K` hızlı madde atlama paletini (`25/1993 m.8`, `Fasıl 154`, vatandaş eş anlamlı kavramları) geliştir.
- [ ] `/mevzuat/[slug]` sayfasında:
  - Sol yapışkan `İçdüzen` ağacı,
  - Orta **KKTC Kenar Sütunlu Madde Okuyucu** (`MarginalRailArticle`), Tefsir terim ipuçları, iç/dış atıf hover önizleme kartları (`CitationPopover`), `Dilekçe Atfı Kopyala` ve `Orijinal PDF Sayfasında Gör` çekmecesi,
  - Sağ **Değişiklik Kronolojisi Filtresi & Atıf Ağı** panelini geliştir.
- [ ] `/yonetim` ekranında yeni `.docx` / `.doc` / `.pdf` dosyası sürükle-bırak yükleme ve canlı AST önizleme/onaylama arayüzünü ekle.

### Faz 5: Uçtan Uca Otomatik UI & Sistem Doğrulaması (Playwright Closed-Loop)
- [ ] Yerel sunucuyu başlatıp Playwright ile:
  1. Anasayfadan `"evlilikle vatandaşlık"` (vatandaş sorgusu) araması yapıp `25/1993 Yurttaşlık Yasası Madde 7` sonucunun geldiğini,
  2. `Ctrl+K` ile `"25/1993 m.20A"` yazıp doğrudan `Madde 20A`'ya kaydığını ve sol kenarda `2.21/2015` değişiklik rozetinin göründüğünü,
  3. `Cezaevi Tüzüğü`'nde Dayanak Yasa (`Fasıl 286` ve `48/1995`) bağlantısının ve `3(2).A.E.93/2017` fıkra hizalı kenar notlarının hatasız çalıştığını,
  4. Mobil ve masaüstü görünümlerde kenar başlıklarının metinle asla çakışmadığını otomatik test et.
