/**
 * KKTC Mevzuat Online — Google Apps Script izleyicisi
 *
 * Birkaç saatte bir mevzuat.gov.ct.tr kategori sayfalarını tarar, her belgenin
 * ETag / Last-Modified başlığını kontrol eder ve yalnızca YENİ ya da AYNI ADRESTE
 * GÜNCELLENMİŞ bir belge varsa GitHub Actions iş akışını (sync-and-deploy.yml)
 * başlatır. Belgeleri ayrıştırma ve siteyi yayınlama işi GitHub Actions'tadır.
 *
 * Durum bir Google E-Tablosunda tutulur:
 *   - "Belgeler": izlenen her belge (adres, ETag, Last-Modified, boyut, tarihler)
 *   - "Günlük"  : her kontrolün ve tetiklemenin kaydı
 *
 * KURULUM
 * 1. https://script.google.com -> Yeni proje -> bu dosyanın tamamını yapıştırın.
 * 2. Proje Ayarları -> Komut Dosyası Özellikleri:
 *      GITHUB_TOKEN : Fine-grained token. Repository access: yalnızca
 *                     RYucel/kktc-mevzuat-online. Permissions: Actions = Read and write.
 *      NOTIFY_EMAIL : (isteğe bağlı) bildirim adresi. Boşsa script sahibinin adresi.
 *      GITHUB_REPO  : (isteğe bağlı) varsayılan RYucel/kktc-mevzuat-online
 * 3. Üstteki fonksiyon listesinden `setup` seçip Çalıştır'a basın, izinleri onaylayın.
 *    setup: E-Tabloyu oluşturur, mevcut belgeleri temel olarak kaydeder (tetiklemez)
 *    ve 6 saatte bir çalışan zamanlayıcıyı kurar.
 * 4. İsteğe bağlı: `testGitHubDispatch` ile token'ı deneyin (bir yayın çalıştırır).
 */

const CONFIG = {
  baseUrl: "https://mevzuat.gov.ct.tr",
  // pipeline/mevzuat_pipeline/crawler/mevzuat_gov.py -> CATEGORY_PAGES + ana sayfa
  pages: [
    "/",
    "/MEVZUAT/ANAYASA",
    "/MEVZUAT/YASALAR",
    "/MEVZUAT/TÜZÜKLER",
    "/MEVZUAT/YÖNETMELİKLER",
    "/MEVZUAT/EMİRNAMELER",
    "/MEVZUAT/KARARNAMELER",
    "/MEVZUAT/ULUSLARARASI-ANDLAŞMALAR",
  ],
  workflowFile: "sync-and-deploy.yml",
  defaultRepo: "RYucel/kktc-mevzuat-online",
  siteUrl: "https://ryucel.github.io/kktc-mevzuat-online/",
  // Bundan az belge bulunursa site kısmen kapalı sayılır: durum değişmez, uyarı gider.
  minLinks: 300,
  batchSize: 40,
  everyHours: 6,
  sheetName: "KKTC Mevzuat İzleyici",
};

const DOC_HEADERS = ["Adres", "Dosya", "ETag", "Last-Modified", "Boyut", "İlk Görülme", "Son Değişiklik"];
const LOG_HEADERS = ["Zaman", "Olay", "Yeni", "Değişen", "Kaldırılan", "Ayrıntı"];

// Sunucu sertifika zincirini eksik gönderiyor. muteHttpExceptions açıkken HTTP
// hataları istisna fırlatmaz; istisna yalnızca ağ/TLS hatasında gelir. Google'ın
// hata metni bilinmediği için mevzuat.gov.ct.tr isteklerinde HERHANGİ bir istisnada
// doğrulamasız bir kez daha denenir. Bu yalnızca okuma amaçlı izleyicidir; asıl
// indirme GitHub Actions'ta sıkı doğrulamayla yapılır. GitHub isteği hep sıkıdır.
let insecureTls = false;

// ---------------------------------------------------------------------------
// Kullanıcının çalıştıracağı fonksiyonlar
// ---------------------------------------------------------------------------

function setup() {
  const ss = getSpreadsheet_();
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "checkMevzuatUpdates")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("checkMevzuatUpdates").timeBased().everyHours(CONFIG.everyHours).create();
  checkMevzuatUpdates();
  Logger.log("Kurulum tamam. E-Tablo: " + ss.getUrl());
}

function checkMevzuatUpdates() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10 * 1000)) {
    Logger.log("Önceki kontrol hâlâ çalışıyor, atlandı.");
    return;
  }
  try {
    runCheck_();
  } catch (e) {
    alert_("İzleyici hatası", String(e && e.stack ? e.stack : e));
    throw e;
  } finally {
    lock.releaseLock();
  }
}

function testGitHubDispatch() {
  const res = dispatchWorkflow_("Apps Script bağlantı testi");
  Logger.log("GitHub yanıtı: " + res.code + " " + res.body);
  if (res.code !== 204) throw new Error("Dispatch başarısız: " + res.code + " " + res.body);
}

// ---------------------------------------------------------------------------
// Ana akış
// ---------------------------------------------------------------------------

function runCheck_() {
  const ss = getSpreadsheet_();
  const docSheet = ss.getSheetByName("Belgeler");
  const now = new Date();

  // 1. Belge bağlantılarını topla
  const collected = collectLinks_();
  if (collected.failedPages.length > 0 || collected.urls.length < CONFIG.minLinks) {
    const msg =
      "Bulunan belge: " + collected.urls.length + " (beklenen en az " + CONFIG.minLinks + ")\n" +
      "Açılamayan sayfalar: " + (collected.failedPages.join(", ") || "-");
    log_(ss, "UYARI: site eksik yanıt verdi", 0, 0, 0, msg);
    alert_("mevzuat.gov.ct.tr eksik yanıt verdi", msg + "\n\nDurum değiştirilmedi, tetikleme yapılmadı.");
    return;
  }

  // 2. Kayıtlı durumu oku
  const state = readState_(docSheet);
  const firstRun = Object.keys(state).length === 0;

  // 3. Her belgenin başlıklarını yokla (UrlFetchApp HEAD desteklemiyor: Range 0-0)
  const probes = probeHeaders_(collected.urls);

  const added = [];
  const changed = [];
  let probeFailures = 0;
  collected.urls.forEach((url) => {
    const p = probes[url];
    const prev = state[url];
    if (!p) {
      // Yoklanamadı: eski kayıt aynen kalır, yeni belge bir sonraki turda eklenir
      probeFailures++;
      return;
    }
    if (!prev) {
      state[url] = {
        url: url, file: fileName_(url), etag: p.etag, lastModified: p.lastModified,
        size: p.size, firstSeen: now, lastChanged: now,
      };
      added.push(url);
      return;
    }
    const etagChanged = p.etag && prev.etag && p.etag !== prev.etag;
    const lmChanged = p.lastModified && prev.lastModified && p.lastModified !== prev.lastModified;
    const sizeChanged = !p.etag && !p.lastModified && p.size && prev.size && String(p.size) !== String(prev.size);
    if (etagChanged || lmChanged || sizeChanged) {
      changed.push(url);
      prev.lastChanged = now;
    }
    prev.etag = p.etag || prev.etag;
    prev.lastModified = p.lastModified || prev.lastModified;
    prev.size = p.size || prev.size;
  });

  const current = {};
  collected.urls.forEach((u) => (current[u] = true));
  const removed = Object.keys(state).filter((u) => !current[u]);
  removed.forEach((u) => delete state[u]);

  writeState_(docSheet, state);

  const detail = "Toplam " + collected.urls.length + " belge, yoklanamayan " + probeFailures +
    (insecureTls ? " (TLS doğrulamasız okuma)" : "");

  if (firstRun) {
    log_(ss, "Temel kayıt oluşturuldu", 0, 0, 0, detail);
    return;
  }
  // Kaldırılan belge de tetikler (yürürlükten kalkan mevzuat siteden düşsün).
  // Eksik liste riskine karşı failedPages / minLinks kontrolü yukarıda yapıldı.
  if (added.length === 0 && changed.length === 0 && removed.length === 0) {
    log_(ss, "Değişiklik yok", 0, 0, 0, detail);
    return;
  }

  // 4. GitHub Actions'ı tetikle
  const reason = "Apps Script: " + added.length + " yeni, " + changed.length + " güncellenen, " +
    removed.length + " kaldırılan belge";
  const res = dispatchWorkflow_(reason);
  const ok = res.code === 204;
  log_(ss, ok ? "GitHub tetiklendi" : "HATA: GitHub tetiklenemedi (" + res.code + ")",
    added.length, changed.length, removed.length, ok ? detail : res.body);

  if (!ok) {
    alert_("GitHub tetiklenemedi (" + res.code + ")",
      res.body + "\n\nToken süresi dolmuş ya da 'Actions: Read and write' izni eksik olabilir.\n\n" +
      listText_("Yeni", added) + listText_("Güncellenen", changed));
    return;
  }
  notifyChanges_(added, changed, removed);
}

// ---------------------------------------------------------------------------
// Ağ işlemleri
// ---------------------------------------------------------------------------

function fetch_(url, options) {
  const opts = Object.assign({ muteHttpExceptions: true, followRedirects: true }, options || {});
  if (insecureTls) opts.validateHttpsCertificates = false;
  try {
    return UrlFetchApp.fetch(url, opts);
  } catch (e) {
    if (insecureTls) throw e;
    Logger.log("Sıkı TLS ile okunamadı, doğrulamasız deneniyor: " + e);
    insecureTls = true;
    opts.validateHttpsCertificates = false;
    return UrlFetchApp.fetch(url, opts);
  }
}

function collectLinks_() {
  const seen = {};
  const urls = [];
  const failedPages = [];
  CONFIG.pages.forEach((path) => {
    const pageUrl = CONFIG.baseUrl + encodePath_(path);
    let html;
    try {
      const resp = fetch_(pageUrl);
      if (resp.getResponseCode() !== 200) throw new Error("HTTP " + resp.getResponseCode());
      html = resp.getContentText("UTF-8");
    } catch (e) {
      failedPages.push(path + " (" + e + ")");
      return;
    }
    const re = /href\s*=\s*["']([^"']+?\.(?:pdf|docx|doc|rtf)(?:\?[^"']*)?)["']/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const url = normalizeDocUrl_(m[1]);
      if (url && !seen[url]) {
        seen[url] = true;
        urls.push(url);
      }
    }
  });
  return { urls: urls, failedPages: failedPages };
}

function probeHeaders_(urls) {
  const out = {};
  for (let i = 0; i < urls.length; i += CONFIG.batchSize) {
    const batch = urls.slice(i, i + CONFIG.batchSize);
    const requests = batch.map((u) => {
      const r = { url: u, headers: { Range: "bytes=0-0" }, muteHttpExceptions: true, followRedirects: true };
      if (insecureTls) r.validateHttpsCertificates = false;
      return r;
    });
    let responses;
    try {
      responses = UrlFetchApp.fetchAll(requests);
    } catch (e) {
      if (insecureTls) throw e;
      Logger.log("Sıkı TLS ile yoklanamadı, doğrulamasız deneniyor: " + e);
      insecureTls = true;
      requests.forEach((r) => (r.validateHttpsCertificates = false));
      responses = UrlFetchApp.fetchAll(requests);
    }
    responses.forEach((resp, idx) => {
      const code = resp.getResponseCode();
      if (code !== 200 && code !== 206) return;
      const h = lowerKeys_(resp.getAllHeaders());
      let size = "";
      const range = h["content-range"];
      if (range && range.indexOf("/") >= 0) size = range.split("/").pop();
      else if (code === 200) size = h["content-length"] || "";
      out[batch[idx]] = {
        etag: h["etag"] || "",
        lastModified: h["last-modified"] || "",
        size: size,
      };
    });
  }
  return out;
}

function dispatchWorkflow_(reason) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("GITHUB_TOKEN");
  const repo = props.getProperty("GITHUB_REPO") || CONFIG.defaultRepo;
  if (!token) return { code: 0, body: "GITHUB_TOKEN tanımlı değil (Proje Ayarları -> Komut Dosyası Özellikleri)." };
  const resp = UrlFetchApp.fetch(
    "https://api.github.com/repos/" + repo + "/actions/workflows/" + CONFIG.workflowFile + "/dispatches",
    {
      method: "post",
      contentType: "application/json",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      payload: JSON.stringify({ ref: "main", inputs: { reason: reason.slice(0, 200) } }),
      muteHttpExceptions: true,
    }
  );
  return { code: resp.getResponseCode(), body: resp.getContentText() };
}

// ---------------------------------------------------------------------------
// E-Tablo durumu
// ---------------------------------------------------------------------------

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("SHEET_ID");
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (e) {
      // silinmiş olabilir: yenisini oluştur
    }
  }
  const ss = SpreadsheetApp.create(CONFIG.sheetName);
  const docs = ss.getSheets()[0].setName("Belgeler");
  docs.getRange(1, 1, 1, DOC_HEADERS.length).setValues([DOC_HEADERS]).setFontWeight("bold");
  docs.setFrozenRows(1);
  const log = ss.insertSheet("Günlük");
  log.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight("bold");
  log.setFrozenRows(1);
  props.setProperty("SHEET_ID", ss.getId());
  return ss;
}

function readState_(sheet) {
  const state = {};
  const last = sheet.getLastRow();
  if (last < 2) return state;
  sheet.getRange(2, 1, last - 1, DOC_HEADERS.length).getValues().forEach((r) => {
    if (!r[0]) return;
    state[r[0]] = {
      url: r[0], file: r[1], etag: String(r[2] || ""), lastModified: String(r[3] || ""),
      size: String(r[4] || ""), firstSeen: r[5], lastChanged: r[6],
    };
  });
  return state;
}

function writeState_(sheet, state) {
  const rows = Object.keys(state).sort().map((u) => {
    const s = state[u];
    return [s.url, s.file, s.etag, s.lastModified, s.size, s.firstSeen, s.lastChanged];
  });
  const last = sheet.getLastRow();
  if (last >= 2) sheet.getRange(2, 1, last - 1, DOC_HEADERS.length).clearContent();
  if (rows.length) {
    // ETag/boyut metin olarak kalsın (E-Tablo sayıya çevirmesin)
    sheet.getRange(2, 3, rows.length, 3).setNumberFormat("@");
    sheet.getRange(2, 1, rows.length, DOC_HEADERS.length).setValues(rows);
  }
}

function log_(ss, event, added, changed, removed, detail) {
  ss.getSheetByName("Günlük").appendRow([new Date(), event, added, changed, removed, detail]);
}

// ---------------------------------------------------------------------------
// Bildirimler
// ---------------------------------------------------------------------------

function notifyEmail_() {
  return PropertiesService.getScriptProperties().getProperty("NOTIFY_EMAIL") ||
    Session.getEffectiveUser().getEmail();
}

function notifyChanges_(added, changed, removed) {
  const to = notifyEmail_();
  if (!to) return;
  const repo = PropertiesService.getScriptProperties().getProperty("GITHUB_REPO") || CONFIG.defaultRepo;
  const body =
    "mevzuat.gov.ct.tr üzerinde değişiklik bulundu ve site güncellemesi başlatıldı.\n\n" +
    listText_("Yeni belgeler", added) +
    listText_("Güncellenen belgeler", changed) +
    listText_("Listeden kalkan belgeler", removed) +
    "Yayın durumu: https://github.com/" + repo + "/actions\n" +
    "Site (birkaç dakika içinde güncellenir): " + CONFIG.siteUrl + "\n";
  MailApp.sendEmail(to, "KKTC Mevzuat: " + added.length + " yeni, " + changed.length + " güncel, " +
    removed.length + " kaldırılan belge", body);
}

function alert_(subject, body) {
  const to = notifyEmail_();
  if (to) MailApp.sendEmail(to, "KKTC Mevzuat izleyici: " + subject, body);
  Logger.log(subject + "\n" + body);
}

function listText_(title, urls) {
  if (!urls.length) return "";
  return title + " (" + urls.length + "):\n" + urls.map((u) => "  - " + fileName_(u) + "\n    " + u).join("\n") + "\n\n";
}

// ---------------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------------

// Her parça ayrı çözülüp kodlanır. decodeURI "%2C" gibi ayrılmış karakterleri
// çözmez; ardından encodeURI "%" işaretini "%25" yapar ve adres 404 verir.
function encodePath_(path) {
  return path
    .split("/")
    .map((seg) => {
      let decoded = seg;
      try {
        decoded = decodeURIComponent(seg);
      } catch (e) {
        // geçersiz kaçış dizisi: olduğu gibi kodla
      }
      return encodeURIComponent(decoded);
    })
    .join("/");
}

function normalizeDocUrl_(href) {
  let h = href.trim().replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  if (/^https?:\/\//i.test(h)) {
    const m = h.match(/^https?:\/\/[^\/]+(\/.*)$/i);
    if (!m) return null;
    if (!/^https?:\/\/(www\.)?mevzuat\.gov\.ct\.tr\//i.test(h)) return null;
    h = m[1];
  } else if (h.charAt(0) !== "/") {
    h = "/" + h;
  }
  const q = h.indexOf("?");
  const path = q >= 0 ? h.slice(0, q) : h;
  const query = q >= 0 ? h.slice(q) : "";
  return CONFIG.baseUrl + encodePath_(path) + query;
}

function fileName_(url) {
  const last = url.split("?")[0].split("/").pop();
  try {
    return decodeURIComponent(last);
  } catch (e) {
    return last;
  }
}

function lowerKeys_(obj) {
  const out = {};
  Object.keys(obj || {}).forEach((k) => {
    const v = obj[k];
    out[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  });
  return out;
}
