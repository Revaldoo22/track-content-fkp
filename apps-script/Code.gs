/**
 * ============================================================
 * Jembatan UNGGAH untuk situs Arsip Dokumentasi (Google Apps Script)
 * ============================================================
 * API key Google hanya bisa MEMBACA Drive. Untuk menulis (upload),
 * skrip ini berjalan atas nama pemilik folder dan hanya membuat
 * "sesi upload" Drive. Isi file dikirim langsung dari browser ke
 * Google (cepat, progres per byte). Bila browser tidak bisa kirim
 * langsung, potongan file diteruskan lewat skrip ini (aksi "chunk").
 *
 * Pengaman:
 *   - hanya ke folder yang berada DI DALAM ROOT_ID
 *   - hanya foto & video, ukuran > 0 dan <= MAX_MB
 *   - sesi upload hanya ke endpoint upload Drive (anti-penyalahgunaan)
 *   - QC dan tambah KA hanya untuk ADMIN (password)
 *   - hapus file: ADMIN semua file di ROOT; KA/adek asuh hanya file di
 *     POSE / VIDEO CLIP / PESERTA / KAKAK PEMBIMBING yang BELUM lolos QC
 *     (masuk Sampah Drive, bisa dipulihkan 30 hari)
 *   - pembagian KA & tambah adek asuh hanya oleh ADMIN
 *     (tambah adek asuh = POSE/<nama>/{MENGARAHKAN POSE, BERPOSE}
 *      + PESERTA/<nama>/Day 01…Day NN/{FOTO, VIDEO})
 *   - syarat "day lengkap" dokumentasi harian hanya oleh ADMIN
 *
 * CARA PASANG (sekali, oleh pemilik / editor folder Drive):
 *   1. Buka https://script.google.com → Proyek baru.
 *   2. Hapus isi Code.gs, tempel seluruh file ini, Simpan.
 *   3. Setelan proyek (ikon roda gigi) → Properti skrip → Tambah:
 *        ADMIN_PASSWORD = <password admin pilihan Anda>
 *   4. Deploy → Deployment baru → jenis "Aplikasi web":
 *        Jalankan sebagai : Saya (akun pemilik folder)
 *        Yang memiliki akses : Siapa saja
 *      → Deploy → izinkan akses (Drive & layanan eksternal).
 *   5. Salin URL Web App (…/exec) ke UPLOAD_ENDPOINT di data.js.
 *   Ubah skrip? Deploy → Kelola deployment → Edit → Versi baru.
 *   Ganti password? Ubah ADMIN_PASSWORD (sesi admin lama otomatis batal).
 * ============================================================
 */
const ROOT_ID = "1ttQxMOuf6slhYsPZnhKgMX0iBqljANTe";
const POSE_ID = "1bfCkLjlrpFFPaHQCyOf_J9fdXTdz1MwG";   // samakan dgn data.js
const MV_ID = "1fPG27ssb4ZkSv3BlyKLe2Iiikknq5ySs";     // folder VIDEO CLIP (per KA)
const KA_ID = "1FAx96cs7NfCM-HpZckBYxEsi1yZ-EDQK";     // folder KAKAK PEMBIMBING (daftar KA)
const PESERTA_ID = "1JYIuN7oNTG9bmZ5coNbo5wXwAmyDC3e7"; // folder PESERTA (dokumentasi harian per adek asuh)
const SUB_AJAR = "MENGARAHKAN POSE";
const SUB_POSE = "BERPOSE";
const MV_CLIP = "HASIL CLIP";              // VIDEO CLIP/<KA>/HASIL CLIP = footage MV
const MV_LAGU = "LAGU";
const DAY_COUNT = 11;                      // Day 01 … Day 11 (samakan dgn DAY_COUNT di data.js)
const MAX_MB = 4096;                       // samakan dengan UPLOAD_MAX_MB di data.js
const ALLOWED = /^(image|video)\//;
const UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3/files";
const FILES_API = "https://www.googleapis.com/drive/v3/files";
const TOKEN_HOURS = 12;
const FOLDER_MIME = "application/vnd.google-apps.folder";

function doGet() {
  return json({ ok: true, service: "arsip-upload", maxMb: MAX_MB });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    switch (req.action) {
      case "init":   return json(init(req));
      case "chunk":  return json(chunk(req));
      case "status": return json(status(req));
      case "ping":   return json({ ok: true });
      case "login":      return json(login(req));
      case "addKA":      return json(addKA(req));
      case "ensureMv":   return json(ensureMv(req));
      case "addPeserta": return json(addPeserta(req));
      case "qc":         return json(setQc(req));
      case "trash":      return json(trashFile(req));
      case "setKa":      return json(setKa(req));
      case "setCfg":     return json(setCfg(req));
      default: throw new Error("Aksi tidak dikenal.");
    }
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Pastikan folder berada di dalam `root` (default ROOT_ID; naik lewat parent, maks 12 level).
function insideRoot(folderId, root) {
  root = root || ROOT_ID;
  const cache = CacheService.getScriptCache();
  const key = "in:" + root + ":" + folderId;
  if (cache.get(key) === "1") return true;
  let ids = [folderId];
  for (let depth = 0; depth < 12 && ids.length; depth++) {
    if (ids.indexOf(root) >= 0) { cache.put(key, "1", 21600); return true; }
    const next = [];
    ids.forEach(function (id) {
      const it = DriveApp.getFolderById(id).getParents();
      while (it.hasNext()) next.push(it.next().getId());
    });
    ids = next;
  }
  return false;
}

function init(req) {
  const folderId = String(req.folderId || "");
  const name = String(req.name || "").replace(/[\\/]/g, "_").slice(0, 250);
  const mimeType = String(req.mimeType || "");
  const size = Number(req.size || 0);
  if (!folderId || !name) throw new Error("Data unggahan tidak lengkap.");
  if (!ALLOWED.test(mimeType)) throw new Error("Hanya foto dan video yang boleh diunggah.");
  if (!(size > 0)) throw new Error("File kosong (0 byte).");
  if (size > MAX_MB * 1024 * 1024) throw new Error("File melebihi batas " + MAX_MB + " MB.");
  if (!insideRoot(folderId)) throw new Error("Folder tujuan tidak diizinkan.");

  const headers = {
    Authorization: "Bearer " + ScriptApp.getOAuthToken(),
    "X-Upload-Content-Type": mimeType,
    "X-Upload-Content-Length": String(size),
  };
  // Origin situs → Google mengizinkan browser mengirim isi file langsung (CORS).
  if (req.origin && /^https?:\/\/[^\/]+$/.test(req.origin)) headers.Origin = req.origin;

  const res = UrlFetchApp.fetch(
    UPLOAD_BASE + "?uploadType=resumable&supportsAllDrives=true&fields=id,name,size,mimeType,md5Checksum,createdTime",
    {
      method: "post",
      contentType: "application/json; charset=UTF-8",
      headers: headers,
      payload: JSON.stringify({ name: name, parents: [folderId] }),
      muteHttpExceptions: true,
    });
  if (res.getResponseCode() !== 200) {
    throw new Error("Gagal membuat sesi unggah (" + res.getResponseCode() + "): " + res.getContentText().slice(0, 200));
  }
  const h = res.getHeaders();
  const session = h.Location || h.location;
  if (!session) throw new Error("Sesi unggah tidak diterima dari Google.");
  return { ok: true, session: session };
}

function checkSession(s) {
  if (typeof s !== "string" || s.indexOf(UPLOAD_BASE + "?") !== 0 || s.indexOf("upload_id=") < 0) {
    throw new Error("Sesi unggah tidak valid.");
  }
}

// Teruskan satu potongan file (base64) ke sesi upload Drive.
function chunk(req) {
  checkSession(req.session);
  const start = Number(req.start), total = Number(req.total);
  const bytes = Utilities.base64Decode(String(req.data || ""));
  if (!bytes.length) throw new Error("Potongan file kosong.");
  const end = start + bytes.length - 1;
  const res = UrlFetchApp.fetch(req.session, {
    method: "put",
    contentType: "application/octet-stream",
    payload: bytes,
    headers: { "Content-Range": "bytes " + start + "-" + end + "/" + total },
    followRedirects: false,
    muteHttpExceptions: true,
  });
  return pack(res);
}

// Tanya posisi terakhir yang sudah diterima Google (untuk melanjutkan).
function status(req) {
  checkSession(req.session);
  const res = UrlFetchApp.fetch(req.session, {
    method: "put",
    headers: { "Content-Range": "bytes */" + Number(req.total) },
    followRedirects: false,
    muteHttpExceptions: true,
  });
  return pack(res);
}

function pack(res) {
  const code = res.getResponseCode();
  const h = res.getHeaders();
  let file = null;
  if (code === 200 || code === 201) {
    try { file = JSON.parse(res.getContentText()); } catch (e) { file = {}; }
  }
  return { ok: true, code: code, range: h.Range || h.range || "", file: file };
}

// ============================================================
// LAPORAN: admin, folder KA / adek asuh, QC, hapus
// ============================================================

// --- Admin: password di Properti skrip (ADMIN_PASSWORD), token HMAC 12 jam ---
function adminSecret() {
  const pw = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!pw) throw new Error("Password admin belum diatur (Properti skrip ADMIN_PASSWORD).");
  return pw;
}
function sign(exp) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature("admin:" + exp, adminSecret()));
}
function login(req) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get("login-fails") || 0);
  if (fails >= 10) throw new Error("Terlalu banyak percobaan. Coba lagi 5 menit lagi.");
  if (String(req.password || "") !== adminSecret()) {
    cache.put("login-fails", String(fails + 1), 300);
    Utilities.sleep(800);
    throw new Error("Password admin salah.");
  }
  const exp = Date.now() + TOKEN_HOURS * 3600 * 1000;
  return { ok: true, token: exp + "." + sign(exp), exp: exp };
}
function needAdmin(req) {
  const parts = String(req.token || "").split(".");
  const exp = Number(parts[0]);
  if (!exp || exp < Date.now() || parts[1] !== sign(exp)) {
    throw new Error("Sesi admin habis. Masuk lagi sebagai admin.");
  }
}

// --- Folder ---
function cleanName(s) {
  return String(s || "").replace(/[\\\/\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
function findOrCreate(parent, name) {
  const it = parent.getFoldersByName(name);
  if (it.hasNext()) return { folder: it.next(), created: false };
  return { folder: parent.createFolder(name), created: true };
}
function isChildOf(id, parentId) {
  const it = DriveApp.getFolderById(id).getParents();
  while (it.hasNext()) if (it.next().getId() === parentId) return true;
  return false;
}
function namesOf(req) {
  const list = (Array.isArray(req.names) ? req.names : [req.nama]).map(cleanName).filter(Boolean);
  if (!list.length) throw new Error("Nama kosong.");
  if (list.length > 100) throw new Error("Maksimal 100 nama sekali tambah.");
  return list.filter(function (n, i) { return list.indexOf(n) === i; });
}

// Admin: tambah KA → KAKAK PEMBIMBING/<nama> dan VIDEO CLIP/<nama>.
function addKA(req) {
  needAdmin(req);
  const kaRoot = DriveApp.getFolderById(KA_ID), mv = DriveApp.getFolderById(MV_ID);
  const out = namesOf(req).map(function (n) {
    const a = findOrCreate(kaRoot, n), b = findOrCreate(mv, n);
    findOrCreate(b.folder, MV_CLIP); findOrCreate(b.folder, MV_LAGU);
    return { nama: n, id: a.folder.getId(), mvId: b.folder.getId(), created: a.created || b.created };
  });
  return { ok: true, items: out };
}

// Siapa pun: pastikan VIDEO CLIP/<nama KA>/{HASIL CLIP, LAGU} ada untuk KA yang terdaftar
// di KAKAK PEMBIMBING, lalu pindahkan file lepas (upload lama di akar folder KA) ke HASIL CLIP.
function ensureMv(req) {
  const kaId = String(req.kaId || "");
  if (!kaId || !isChildOf(kaId, KA_ID)) throw new Error("KA tidak ditemukan di folder Kakak Pembimbing.");
  const name = DriveApp.getFolderById(kaId).getName();
  const r = findOrCreate(DriveApp.getFolderById(MV_ID), name);
  const clip = findOrCreate(r.folder, MV_CLIP).folder;
  findOrCreate(r.folder, MV_LAGU);
  let moved = 0;
  const it = r.folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!/^(video|image)\//.test(f.getMimeType())) continue;   // mp3 dll. dibiarkan
    try { f.moveTo(clip); moved++; } catch (e) {}
  }
  return { ok: true, id: r.folder.getId(), clipId: clip.getId(), created: r.created, moved: moved };
}

// Kunci nama folder: huruf kecil, spasi rapat ("BUDI  Santoso" = "budi santoso").
function normKey(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
function folderMap(parent) {
  const m = {}, it = parent.getFolders();
  while (it.hasNext()) { const f = it.next(); const k = normKey(f.getName()); if (!m[k]) m[k] = f; }
  return m;
}
function subFolders(parent, isNew, names) {
  names.forEach(function (n) { if (isNew) parent.createFolder(n); else findOrCreate(parent, n); });
}

// Admin: tambah / lengkapi adek asuh, opsional langsung ke KA:
//   POSE/<nama>/{MENGARAHKAN POSE, BERPOSE}
//   PESERTA/<nama>/Day 01 … Day NN/{FOTO, VIDEO}
// Nama yang sudah ada (tanpa beda huruf besar/kecil) tidak digandakan, hanya dilengkapi.
function addPeserta(req) {
  needAdmin(req);
  const names = namesOf(req);
  if (names.length > 10) throw new Error("Maksimal 10 nama sekali kirim.");
  const days = Math.min(31, Math.max(0, Math.floor(Number(req.days) || DAY_COUNT)));
  const pose = DriveApp.getFolderById(POSE_ID), pes = DriveApp.getFolderById(PESERTA_ID);
  const poseMap = folderMap(pose), pesMap = folderMap(pes);
  const ka = cleanName(req.ka);
  const out = names.map(function (n) {
    const k = normKey(n);
    let pf = poseMap[k], created = !pf;
    if (created) { pf = pose.createFolder(n); poseMap[k] = pf; }
    subFolders(pf, created, [SUB_AJAR, SUB_POSE]);
    let df = pesMap[k], dNew = !df;
    if (dNew) { df = pes.createFolder(n); pesMap[k] = df; }
    const dm = dNew ? {} : folderMap(df);
    for (let i = 1; i <= days; i++) {
      const dn = "Day " + (i < 10 ? "0" + i : String(i));
      let d = dm[normKey(dn)], isNew = !d;
      if (isNew) d = df.createFolder(dn);
      subFolders(d, isNew, ["FOTO", "VIDEO"]);
    }
    if (ka) patchFile(pf.getId(), { properties: { ka: ka } });
    return { nama: n, id: pf.getId(), docId: df.getId(), created: created };
  });
  return { ok: true, items: out };
}

// Admin: pembagian KA → adek asuh. items = [{id: <folder adek asuh di POSE>, ka: "<nama KA>" | ""}].
// Disimpan sebagai properti "ka" di folder adek asuh (kosong = lepas dari KA).
function setKa(req) {
  needAdmin(req);
  const items = Array.isArray(req.items) ? req.items : [];
  if (!items.length) throw new Error("Tidak ada perubahan.");
  if (items.length > 400) throw new Error("Maksimal 400 adek asuh sekali simpan.");
  const ok = {};
  const it = DriveApp.getFolderById(POSE_ID).getFolders();
  while (it.hasNext()) ok[it.next().getId()] = true;
  const auth = "Bearer " + ScriptApp.getOAuthToken();
  const reqs = items.map(function (x) {
    const id = String(x.id || "");
    if (!ok[id]) throw new Error("Folder adek asuh tidak dikenal: " + id);
    const ka = cleanName(x.ka);
    return {
      url: FILES_API + "/" + encodeURIComponent(id) + "?supportsAllDrives=true&fields=id",
      method: "patch",
      contentType: "application/json; charset=UTF-8",
      headers: { Authorization: auth },
      payload: JSON.stringify({ properties: { ka: ka || null } }),
      muteHttpExceptions: true,
    };
  });
  const failed = [];
  for (let i = 0; i < reqs.length; i += 40) {
    UrlFetchApp.fetchAll(reqs.slice(i, i + 40)).forEach(function (res, k) {
      if (res.getResponseCode() !== 200) failed.push(String(items[i + k].id));
    });
  }
  return { ok: true, saved: items.length - failed.length, failed: failed };
}

// --- File di dalam POSE / VIDEO CLIP ---
function fileParent(fileId) {
  const it = DriveApp.getFileById(fileId).getParents();
  return it.hasNext() ? it.next().getId() : "";
}
function needReportFile(fileId) {
  const p = fileParent(fileId);
  if (!p || !(insideRoot(p, POSE_ID) || insideRoot(p, MV_ID))) throw new Error("File di luar folder laporan.");
}
function patchFile(fileId, body) {
  const res = UrlFetchApp.fetch(FILES_API + "/" + encodeURIComponent(fileId) + "?supportsAllDrives=true&fields=id,trashed,properties", {
    method: "patch",
    contentType: "application/json; charset=UTF-8",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error("Drive menolak (" + res.getResponseCode() + "): " + res.getContentText().slice(0, 160));
  }
  return JSON.parse(res.getContentText());
}

// Admin: QC → properti file (qc = lolos | tolak | kosong = belum dinilai).
function setQc(req) {
  needAdmin(req);
  const fileId = String(req.fileId || "");
  const status = String(req.status || "");
  if (["lolos", "tolak", ""].indexOf(status) < 0) throw new Error("Status QC tidak dikenal.");
  needReportFile(fileId);
  const note = String(req.note || "").slice(0, 300);
  const f = patchFile(fileId, { properties: {
    qc: status || null,
    qcNote: status && note ? note : null,
    qcAt: status ? new Date().toISOString() : null,
  } });
  return { ok: true, properties: f.properties || {} };
}

// Hapus file → Sampah Drive (bisa dipulihkan 30 hari).
//   Admin  : file apa pun di dalam ROOT.
//   Lainnya: file di folder laporan (POSE, VIDEO CLIP, PESERTA, KAKAK PEMBIMBING) yang belum lolos QC.
function isAdminReq(req) { try { needAdmin(req); return true; } catch (e) { return false; } }
function trashFile(req) {
  const fileId = String(req.fileId || "");
  if (!fileId) throw new Error("File tidak dikenal.");
  if (req.token && !isAdminReq(req)) throw new Error("Sesi admin habis. Masuk lagi sebagai admin.");
  const admin = !!req.token;
  const file = DriveApp.getFileById(fileId);           // folder ditolak di sini (bukan File)
  const p = fileParent(fileId);
  if (admin) {
    if (!p || !insideRoot(p)) throw new Error("File di luar folder arsip.");
  } else {
    if (!p || !(insideRoot(p, POSE_ID) || insideRoot(p, MV_ID) || insideRoot(p, PESERTA_ID) || insideRoot(p, KA_ID))) {
      throw new Error("Hanya file laporan & dokumentasi yang bisa dihapus dari situs.");
    }
    if (String(file.getMimeType()).indexOf("audio/") === 0) throw new Error("File lagu hanya bisa dihapus admin.");
    const res = UrlFetchApp.fetch(FILES_API + "/" + encodeURIComponent(fileId) + "?supportsAllDrives=true&fields=properties", {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    const props = res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).properties || {}) : {};
    if (props.qc === "lolos") throw new Error("File ini sudah lolos QC. Minta admin bila memang harus dihapus.");
  }
  try { patchFile(fileId, { trashed: true }); }
  catch (e) { throw new Error("Tidak bisa menghapus: file ini milik akun lain. Hapus dari Google Drive. (" + e.message + ")"); }
  return { ok: true };
}

// Admin: syarat "day lengkap" dokumentasi harian → properti folder PESERTA
// (dibaca situs lewat API key, berlaku untuk semua adek asuh).
function setCfg(req) {
  needAdmin(req);
  const n = function (v) {
    const x = Math.floor(Number(v));
    if (!(x >= 0 && x <= 999)) throw new Error("Angka minimal tidak valid (0–999).");
    return x;
  };
  const minFoto = n(req.minFoto), minVideo = n(req.minVideo), minTotal = Math.max(1, n(req.minTotal));
  const f = patchFile(PESERTA_ID, { properties: {
    dayMinFoto: String(minFoto), dayMinVideo: String(minVideo), dayMinTotal: String(minTotal),
  } });
  return { ok: true, properties: f.properties || {} };
}
