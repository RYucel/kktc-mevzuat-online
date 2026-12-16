/**
 * KKTC Mevzuat Online — Google Apps Script İzleyici & GitHub Actions Tetikleyici
 *
 * Kurulum (isteğe bağlı — GitHub Actions zaten her gün 06:00 UTC'de otomatik çalışır):
 * 1. https://script.google.com adresinde yeni bir proje oluşturun ve bu kodu yapıştırın.
 * 2. Proje Ayarları -> Komut Dosyası Özellikleri (Script Properties) içine şunları ekleyin:
 *      - GITHUB_TOKEN : GitHub Personal Access Token (contents:write / repo yetkili)
 *      - GITHUB_REPO  : RYucel/kktc-mevzuat-online
 *      - NOTIFY_EMAIL : (İsteğe bağlı) Yeni yasa/tüzük çıkınca e-posta almak için adresiniz
 * 3. Sol menüden Tetikleyiciler (Triggers) -> Tetikleyici Ekle:
 *      - Fonksiyon: checkMevzuatUpdates
 *      - Saat bazlı tetikleyici -> Her 6 saatte bir (veya günde bir)
 */

const CHECK_URLS = [
  "https://mevzuat.gov.ct.tr/",
  "https://mevzuat.gov.ct.tr/MEVZUAT/YASALAR",
  "https://mevzuat.gov.ct.tr/MEVZUAT/T%C3%9CZ%C3%9CKLER",
  "https://mevzuat.gov.ct.tr/MEVZUAT/ANAYASA"
];

function checkMevzuatUpdates() {
  const props = PropertiesService.getScriptProperties();
  const prevLinksJson = props.getProperty("KNOWN_PDF_LINKS") || "[]";
  const prevSet = new Set(JSON.parse(prevLinksJson));
  const currentSet = new Set();
  const newlyFound = [];

  for (const url of CHECK_URLS) {
    try {
      const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
      if (resp.getResponseCode() !== 200) continue;
      const html = resp.getContentText("UTF-8");
      const matches = html.match(/\/Portals\/48\/[^"'\s<>]+\.(?:pdf|docx|doc)/gi) || [];
      for (const m of matches) {
        currentSet.add(m);
        if (!prevSet.has(m)) {
          newlyFound.push(m);
        }
      }
    } catch (e) {
      Logger.log("Tarama uyarısı (" + url + "): " + e);
    }
  }

  Logger.log("Toplam belge bağlantısı: " + currentSet.size + ", Yeni tespit edilen: " + newlyFound.length);

  // İlk çalışmada sadece mevcut listeyi kaydet
  if (prevSet.size === 0 && currentSet.size > 0) {
    props.setProperty("KNOWN_PDF_LINKS", JSON.stringify(Array.from(currentSet)));
    Logger.log("İlk temel arşiv listesi kaydedildi.");
    return;
  }

  if (newlyFound.length > 0) {
    props.setProperty("KNOWN_PDF_LINKS", JSON.stringify(Array.from(currentSet)));
    triggerGitHubSync(newlyFound);
    sendEmailNotification(newlyFound);
  }
}

function triggerGitHubSync(newlyFound) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("GITHUB_TOKEN");
  const repo = props.getProperty("GITHUB_REPO") || "RYucel/kktc-mevzuat-online";
  if (!token) {
    Logger.log("GITHUB_TOKEN tanımlı değil, dispatch atlandı.");
    return;
  }

  const endpoint = "https://api.github.com/repos/" + repo + "/dispatches";
  const resp = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json"
    },
    payload: JSON.stringify({
      event_type: "mevzuat-updated",
      client_payload: {
        new_count: newlyFound.length,
        sample: newlyFound.slice(0, 10)
      }
    }),
    muteHttpExceptions: true
  });
  Logger.log("GitHub dispatch yanıt kodu: " + resp.getResponseCode());
}

function sendEmailNotification(newlyFound) {
  const email = PropertiesService.getScriptProperties().getProperty("NOTIFY_EMAIL");
  if (!email) return;
  const body =
    "mevzuat.gov.ct.tr üzerinde " +
    newlyFound.length +
    " yeni veya güncellenmiş mevzuat dosyası tespit edildi ve GitHub Actions güncellemesi tetiklendi:\n\n" +
    newlyFound.map((p) => "https://mevzuat.gov.ct.tr" + p).join("\n");
  MailApp.sendEmail(email, "KKTC Mevzuat Online: " + newlyFound.length + " Yeni/Güncel Mevzuat", body);
}
