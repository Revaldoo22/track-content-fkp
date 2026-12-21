// ============================================================
// laporan.js — Laporan POSE & VIDEO CLIP (#/laporan)
// Tergantung data.js (POSE_ID, MV_ID, KA_ID, SUB_AJAR, SUB_POSE,
// POSE_TIERS, MV_MIN) dan app.js (listChildren, names, openUploader,
// openLightbox, openSheet, toast, kpi…).
//
// Struktur Drive (mengikuti yang sudah dibuat tim):
//   POSE / <Adek asuh> / MENGARAHKAN POSE  ← diunggah KA
//                      / BERPOSE           ← diunggah adek asuh
//   VIDEO CLIP / <KA> / footage MV         ← diunggah KA
//   KAKAK PEMBIMBING / <KA>                = daftar KA
//   PESERTA / <Adek asuh> / Day NN / {FOTO, VIDEO}  ← dokumentasi harian (adek asuh)
// Pembagian KA → adek asuh: properti "ka" (nama KA) di folder adek asuh,
// diatur admin (tab Pembagian). QC: properti "qc" di file video.
// 1 pose = 1 video mengarahkan + 1 video berpose. Tingkatan dihitung dari
// pasangan yang LOLOS QC.
//
// Pintu masuk (alamat), supaya adek asuh tidak melihat pilihan KA / admin:
//   /  dan /adikasuh   adek asuh (pilih nama)
//   /kakakasuh         kakak asuh (pilih nama)
//   /admin             admin (password)
// Sesi disimpan terpisah per pintu (localStorage "arsip-lp-user:<peran>").
//
// Rute:
//   #/laporan               beranda sesuai peran (pilih nama dulu)
//   #/laporan/ka/<kaId>     halaman satu KA
//   #/laporan/p/<pesertaId> beranda adek asuh: to-do + pilihan folder (Pose, Day 01…)
//   #/laporan/p/<id>/pose   pose (mengarahkan + berpose)
//   #/laporan/p/<id>/day/<dayFolderId>  isi satu Day + upload foto/video
//   #/laporan/<tab>         tab admin (lihat LP_TABS)
// ============================================================

const PORTAL = (() => {
  const seg = location.pathname.toLowerCase().split("/").filter(Boolean)[0] || "";
  return seg === "kakakasuh" ? "ka" : seg === "admin" ? "admin" : "peserta";
})();
const PORTAL_PATH = { peserta: "/adikasuh", ka: "/kakakasuh", admin: "/admin" };
const LP_USER_KEY = "arsip-lp-user:" + PORTAL;
// Sesi tersimpan untuk pintu ini; peran lain diabaikan. Sesi lama (sebelum ada pintu) dipindahkan sekali.
function lpLoadUser() {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
  let u = read(LP_USER_KEY);
  if (!u) {
    const old = read("arsip-lp-user");
    if (old?.role) {
      try { localStorage.setItem("arsip-lp-user:" + old.role, JSON.stringify(old)); localStorage.removeItem("arsip-lp-user"); } catch {}
      if (old.role === PORTAL) u = old;
    }
  }
  return u?.role === PORTAL ? u : null;
}
// Aplikasi terpasang (start_url "/") di HP KA/admin: buka pintu yang pernah dipakai di perangkat ini.
(() => {
  const seg = location.pathname.toLowerCase().split("/").filter(Boolean)[0] || "";
  if (seg || localStorage.getItem("arsip-lp-user:peserta")) return;
  const last = localStorage.getItem("arsip-lp-portal");
  if (last === "ka" || last === "admin") {
    try { if (localStorage.getItem("arsip-lp-user:" + last)) location.replace(PORTAL_PATH[last] + location.hash); } catch {}
  }
})();
const LP_TABS = [["ringkasan", "Ringkasan"], ["per-ka", "Per KA"], ["per-peserta", "Per adek asuh"], ["qc", "QC"], ["timeline", "Timeline"], ["harian", "Harian"], ["pembagian", "Pembagian KA"]];
const LP_TYPES = { ajar: "Mengarahkan", pose: "Berpose", mv: "Footage MV" };
const TIER_MAX = POSE_TIERS[POSE_TIERS.length - 1];
const EMPTY_P = { ajar: [], pose: [], ajarId: "", poseId: "", stray: 0 };

const LP = {
  user: lpLoadUser(),
  kas: null,              // [{id, nama, mvId, clipId, docId}] ← KAKAK PEMBIMBING + VIDEO CLIP
  ps: null,               // [{id, nama, ka, kaId}]       ← POSE
  listReq: null,
  clipOf: new Map(),      // kaId → id HASIL CLIP
  pData: new Map(),       // pesertaId → {ajar, pose, ajarId, poseId, stray}
  pReq: new Map(),
  mvData: new Map(),      // kaId → [file]
  mvReq: new Map(),
  dests: new Map(),       // kunci → tujuan unggah
  lists: new Map(),       // kunci → daftar file utk lightbox
  repaint: null,          // gambar ulang tampilan aktif (setelah QC dsb.)
  pend: new Map(),        // pembagian belum disimpan: pesertaId → nama KA ("" = lepas)
  imp: null,              // ringkasan impor terakhir
  docBy: new Map(),       // kunci nama → id folder PESERTA/<adek asuh>
  docs: new Map(),        // pesertaId → {days:[…], all, none}
  docReq: new Map(),
  cfg: null, cfgReq: null, // syarat day lengkap (properti folder PESERTA)
  scan: null,             // pindai harian admin {running, done, total, at}
  st: { q: "", qc: "wait", qcType: "all", qcShown: 60, below: false, noKa: false, sort: "nama", dir: 1, tlKa: "", fKa: "" },
};
const lpSaveUser = () => {
  try {
    if (LP.user) { localStorage.setItem(LP_USER_KEY, JSON.stringify(LP.user)); localStorage.setItem("arsip-lp-portal", PORTAL); }
    else localStorage.removeItem(LP_USER_KEY);
  } catch {}
};
const isAdmin = () => LP.user?.role === "admin";
const lpRole = () => LP.user?.role || "none";

// Hak akses halaman per peran (dipanggil router app.js sebelum render).
// Kembalikan hash tujuan bila halaman tidak boleh dibuka, null bila boleh.
//   belum masuk : hanya #/ (pilih peran)
//   adek asuh   : hanya halaman progresnya sendiri
//   kakak asuh  : halamannya sendiri + adek asuh bimbingannya
//   admin       : semua (laporan, arsip, pantau)
//   kakak & adek asuh juga boleh membuka folder CAMERA (dokumentasi).
function lpGate(r) {
  const u = LP.user, role = lpRole();
  if (role === "admin") return null;
  const home = "#/";
  if (r.view === "folder" && u && r.ids[0] === CAMERA_ID) return null;
  if (r.view !== "laporan") return home;
  if (!r.sub) return null;
  if (role === "peserta") return r.sub === "p" && r.ids[0] === u.pId ? null : home;
  if (role === "ka") {
    if (r.sub === "ka") return r.ids[0] === u.kaId ? null : home;
    if (r.sub === "p") return null;               // KA boleh upload untuk adek asuh mana pun
  }
  return home;
}
const isDir = (x) => x.kind === "folder";
// Kunci nama utk mencocokkan: huruf kecil, tanpa aksen & tanda baca.
const keyName = (s) => norm(String(s)).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

// ============================================================
// Data
// ============================================================
function lpLists() {
  if (LP.kas && LP.ps) return Promise.resolve();
  if (!LP.listReq) {
    LP.listReq = Promise.all([listChildren(KA_ID), listChildren(MV_ID).catch(() => []), listChildren(POSE_ID),
      listChildren(PESERTA_ID).catch(() => [])]).then(([kaF, mvF, poseF, docF]) => {
      LP.docBy = new Map();                                     // nama → [id] (bisa dobel)
      docF.filter(isDir).forEach((f) => { const k = keyName(f.nama); LP.docBy.set(k, (LP.docBy.get(k) || []).concat(f.id)); });
      const mvBy = new Map(mvF.filter(isDir).map((f) => [keyName(f.nama), f.id]));
      // KAKAK PEMBIMBING/<KA> juga berisi Day 01… (dokumentasi harian KA) → docId = folder KA itu sendiri.
      LP.kas = kaF.filter(isDir).map((f) => ({ id: f.id, nama: f.nama, mvId: mvBy.get(keyName(f.nama)) || "", clipId: LP.clipOf.get(f.id) || "", docId: f.id, docRoot: KA_ID }))
        .sort((a, b) => coll.compare(a.nama, b.nama));
      LP.ps = poseF.filter(isDir).map((f) => ({ id: f.id, nama: f.nama, ka: f.ka || "", kaId: "", ...docOf(f.nama) }))
        .sort((a, b) => coll.compare(a.nama, b.nama));
      linkKa();
    }).finally(() => { LP.listReq = null; });
  }
  return LP.listReq;
}
// Hubungkan properti "ka" (nama) ke folder KA.
function linkKa() {
  const by = new Map(LP.kas.map((k) => [keyName(k.nama), k.id]));
  LP.ps.forEach((p) => { p.kaId = p.ka ? by.get(keyName(p.ka)) || "" : ""; });
}
const kaById = (id) => LP.kas?.find((k) => k.id === id);
const pById = (id) => LP.ps?.find((p) => p.id === id);
const members = (kaId) => (LP.ps || []).filter((p) => p.kaId === kaId);
const pd = (p) => LP.pData.get(p.id) || EMPTY_P;

// Semua file di bawah folder (maks 3 level, mis. dipisah per hari).
async function collectFiles(id, depth = 0, lo = true) {
  const kids = await listChildren(id, lo);
  let out = kids.filter((k) => !isDir(k));
  if (depth < 2) {
    const subs = await Promise.all(kids.filter(isDir).map((s) => collectFiles(s.id, depth + 1, lo)));
    subs.forEach((s) => { out = out.concat(s); });
  }
  return out;
}

function lpLoadP(p) {
  if (!LP.pReq.has(p.id)) {
    const r = (async () => {
      const sub = await listChildren(p.id, true);
      const ajarF = sub.find((s) => isDir(s) && /arah|ajar/i.test(s.nama));
      const poseF = sub.find((s) => isDir(s) && s !== ajarF && /pose/i.test(s.nama));
      const [ajar, pose] = await Promise.all([ajarF ? collectFiles(ajarF.id) : [], poseF ? collectFiles(poseF.id) : []]);
      const d = { ajar, pose, ajarId: ajarF?.id || "", poseId: poseF?.id || "", stray: sub.filter((s) => !isDir(s)).length };
      LP.pData.set(p.id, d);
      return d;
    })().catch((e) => { LP.pReq.delete(p.id); throw e; });
    LP.pReq.set(p.id, r);
  }
  return LP.pReq.get(p.id);
}
function lpLoadMv(ka) {
  if (!LP.mvReq.has(ka.id)) {
    // VIDEO CLIP/<KA>/HASIL CLIP = footage MV. Folder LAGU tidak dihitung.
    // File yang terlanjur di akar folder KA (upload lama) tetap dihitung, ditandai "loose".
    const r = (async () => {
      if (!ka.mvId) { ka.clipId = ""; LP.clipOf.delete(ka.id); return []; }
      const kids = await listChildren(ka.mvId, true);
      const clip = kids.find((x) => isDir(x) && /hasil|clip/i.test(x.nama));
      ka.clipId = clip?.id || ""; LP.clipOf.set(ka.id, ka.clipId);   // bertahan saat LP.kas dimuat ulang
      const loose = kids.filter((x) => !isDir(x));
      loose.forEach((f) => { f.loose = true; });
      return (clip ? await collectFiles(clip.id) : []).concat(loose);
    })()
      .then((files) => { LP.mvData.set(ka.id, files); return files; })
      .catch((e) => { LP.mvReq.delete(ka.id); throw e; });
    LP.mvReq.set(ka.id, r);
  }
  return LP.mvReq.get(ka.id);
}
async function lpLoadAll(onProgress) {
  await lpLists();
  const jobs = [...LP.ps.map((p) => () => lpLoadP(p)), ...LP.kas.map((k) => () => lpLoadMv(k))];
  let done = 0;
  onProgress?.(0, jobs.length);
  await pool(jobs, 6, async (job) => { try { await job(); } catch {} onProgress?.(++done, jobs.length); });
}
const allLoaded = () => LP.ps && LP.kas && LP.ps.every((p) => LP.pData.has(p.id)) && LP.kas.every((k) => LP.mvData.has(k.id));

// Kosongkan semua cache → hitung ulang dari Drive.
function lpReset() {
  LP.kas = LP.ps = null;
  LP.pReq.clear(); LP.pData.clear(); LP.mvReq.clear(); LP.mvData.clear(); LP.clipOf.clear();
  LP.docs.clear(); LP.docReq.clear(); LP.cfg = null; LP.scan = null;
  childReq.clear(); childData.clear();
}

// Dipanggil app.js setelah unggahan ke satu folder selesai.
function lpUploaded(it) {
  const ids = it.ids || [];
  if (ids[0] === POSE_ID) LP.pReq.delete(ids[1]);
  else if (ids[0] === MV_ID) { const k = LP.kas?.find((x) => x.mvId === ids[1]); if (k) LP.mvReq.delete(k.id); }
  else if (ids[0] === PESERTA_ID || ids[0] === KA_ID) {
    for (const r of LP.docs.values()) for (const d of r.days || []) if (d.id === ids[2]) dayForget(d);
  }
  else return;
  if (parseRoute().view === "laporan") lpRerender();
}

function lpRerender() {
  const y = scrollY;
  Promise.resolve(viewLaporan(parseRoute(), ++routeToken)).then(() => requestAnimationFrame(() => scrollTo(0, y)));
}

// --- Statistik ---
const vids = (l) => l.filter((f) => f.kind === "video");
function pStats(d) {
  const a = vids(d.ajar), b = vids(d.pose);
  const ok = (l) => l.filter((f) => f.qc === "lolos").length;
  const lolos = Math.min(ok(a), ok(b));
  const all = a.concat(b);
  return {
    ajar: a.length, pose: b.length, pairs: Math.min(a.length, b.length), lolos,
    wait: all.filter((f) => !f.qc).length, tolak: all.filter((f) => f.qc === "tolak").length,
    level: POSE_TIERS.filter((t) => lolos >= t).length,
    next: POSE_TIERS.find((t) => lolos < t) || 0,
    other: d.ajar.length + d.pose.length - all.length + d.stray,
    missing: !d.ajarId || !d.poseId,
  };
}
function kaStats(ka) {
  const ps = members(ka.id).map((p) => pStats(pd(p)));
  const s = { peserta: ps.length, lolos: 0, pairs: 0, wait: 0, reach: 0, mv: vids(LP.mvData.get(ka.id) || []).length };
  ps.forEach((x) => { s.lolos += x.lolos; s.pairs += x.pairs; s.wait += x.wait; if (x.level) s.reach++; });
  s.avg = ps.length ? s.lolos / ps.length : 0;
  s.mvOk = s.mv >= MV_MIN;
  return s;
}

// Peristiwa unggah (timeline) — hanya video, sama dengan yang dihitung.
function eventsOfP(p) {
  const d = pd(p);
  return vids(d.ajar).map((f) => ({ at: f.at, type: "ajar" })).concat(vids(d.pose).map((f) => ({ at: f.at, type: "pose" })));
}
function eventsOfKA(ka) {
  return members(ka.id).flatMap(eventsOfP).concat(vids(LP.mvData.get(ka.id) || []).map((f) => ({ at: f.at, type: "mv" })));
}

// ============================================================
// Komponen kecil
// ============================================================
const lpName = (s) => esc(pretty(s));
const qcPill = (f) => f.qc === "lolos" ? `<span class="pill pill--ok">Lolos</span>`
  : f.qc === "tolak" ? `<span class="pill pill--empty">Ditolak</span>` : `<span class="pill pill--wait">Menunggu QC</span>`;
const levelPill = (s) => s.level
  ? `<span class="pill pill--ok" title="${s.lolos} pose lolos QC">Level ${s.level} · ≥${POSE_TIERS[s.level - 1]} pose</span>`
  : `<span class="pill pill--empty" title="Belum mencapai ${POSE_TIERS[0]} pose lolos QC">Belum ${POSE_TIERS[0]} pose</span>`;
const mvPill = (n) => n >= MV_MIN ? `<span class="pill pill--ok">Tercapai</span>` : `<span class="pill pill--fail">Kurang ${MV_MIN - n}</span>`;
const fmtDay = (iso) => iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "";
const byNewest = (l) => l.slice().sort((a, b) => (b.at || "").localeCompare(a.at || ""));
function regList(key, list) { LP.lists.set(key, list); return list; }

// Jalur tingkatan 0 → 20 dgn penanda 7/15/20. Lapis terang = terkumpul, aksen = lolos QC.
function tierTrack(s, big = false) {
  const w = (n) => Math.min(100, (n / TIER_MAX) * 100);
  return `<div class="tier${big ? " tier--big" : ""}" role="img" aria-label="${s.lolos} pose lolos QC, ${s.pairs} pose terkumpul, target ${POSE_TIERS.join(" / ")}">
    <div class="tier__bar"><i class="tier__got" style="width:${w(s.pairs)}%"></i><i class="tier__ok" style="width:${w(s.lolos)}%"></i></div>
    <div class="tier__ticks mono">${POSE_TIERS.map((t) => `<span class="${s.lolos >= t ? "is-on" : ""}" style="left:${(t / TIER_MAX) * 100}%">${t}</span>`).join("")}</div>
  </div>`;
}
// Progres pose ringkas (kartu adek asuh): jumlah lolos QC menuju target berikutnya.
function poseProg(s) {
  const goal = s.next || TIER_MAX;
  const pending = s.pairs - s.lolos;
  return `<div class="lp-prog">
    <div class="lp-prog__top"><span>Pose lolos QC</span><b>${s.lolos}<small> / ${goal}</small></b></div>
    <div class="bar" role="img" aria-label="${s.lolos} dari ${goal} pose lolos QC"><i style="width:${Math.min(100, (s.lolos / goal) * 100)}%"></i></div>
    <p class="lp-prog__sub">${s.next ? `${s.next - s.lolos} pose lagi untuk target ${s.next}` : `Semua target (${POSE_TIERS.join(" / ")}) tercapai`}${pending > 0 ? ` · ${pending} pose belum lolos QC` : ""}</p>
  </div>`;
}
const mvBar = (n) => `<div class="bar" role="img" aria-label="${n} dari ${MV_MIN} footage"><i style="width:${Math.min(100, (n / MV_MIN) * 100)}%"></i></div>`;

// Tombol unggah ke folder tertentu. Tanpa endpoint → buka folder di Drive.
function upBtn(dest, label, cls = "btn btn--accent btn--sm") {
  if (!dest.id) return `<span class="dim lp-miss">${ICON.alert} Folder ${esc(dest.miss || "tujuan")} belum ada</span>`;
  if (!UP_ON) return `<a class="${cls}" href="https://drive.google.com/drive/folders/${esc(dest.id)}" target="_blank" rel="noopener">${ICON.upload}<span>${label} (via Drive)</span></a>`;
  const k = `d${LP.dests.size + 1}`;
  LP.dests.set(k, dest);
  return `<button type="button" class="${cls}" data-lp-up="${k}">${ICON.upload}<span>${label}</span></button>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-lp-up]"); if (!b) return;
  const d = LP.dests.get(b.dataset.lpUp);
  if (d) pickFiles((f) => openUploader(f, d), d.only === "image" ? "image/*" : d.only === "video" ? "video/*" : undefined);
});
const destAjar = (p) => { const d = pd(p); return { id: d.ajarId, ids: [POSE_ID, p.id, d.ajarId], nama: `Mengarahkan · ${pretty(p.nama)}`, only: "video", miss: SUB_AJAR }; };
const destPose = (p) => { const d = pd(p); return { id: d.poseId, ids: [POSE_ID, p.id, d.poseId], nama: `Berpose · ${pretty(p.nama)}`, only: "video", miss: SUB_POSE }; };
const destMv = (ka) => ({ id: ka.clipId, ids: [MV_ID, ka.mvId, ka.clipId], nama: `HASIL CLIP · ${pretty(ka.nama)}`, only: "video", miss: "HASIL CLIP" });

// Kartu video (gaya .m dari arsip) + status QC + tombol admin.
function lpCard(f, k, listKey, sub = "", qcable = true) {
  const t = thumbAt(f.thumb, 480);
  const adm = isAdmin() && qcable, del = canDel(f);
  return `
    <article class="m m--${f.kind} lpm">
      <button type="button" class="m__hit" data-lp-open="${listKey}" data-k="${k}" aria-label="Lihat ${esc(f.nama)}"></button>
      <div class="m__art">
        ${t ? `<img src="${esc(t)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="this.classList.add('is-in')" onerror="this.remove()">` : ""}
        <span class="m__ph">${ICON[f.kind === "video" ? "play" : f.kind === "image" ? "image" : "file"]}</span>
        ${f.kind === "video" ? `<span class="m__play">${ICON.play}</span>` : ""}
        ${f.kind === "video" && f.dur ? `<span class="m__badge mono">${fmtDur(f.dur)}</span>` : ""}
      </div>
      <div class="m__meta">
        <span class="m__name" title="${esc(f.nama)}">${esc(f.nama)}</span>
        <span class="m__tag mono">${sub || esc(fmtDay(f.at))}</span>
      </div>
      ${qcable || del ? `<div class="lpm__foot">${qcable ? qcPill(f) : ""}
        <span class="lpm__act">${adm ? `
          <button type="button" class="qbtn qbtn--ok ${f.qc === "lolos" ? "is-on" : ""}" data-qc="lolos" data-fid="${esc(f.id)}" title="Lolos" aria-label="Tandai lolos ${esc(f.nama)}">${ICON.check}</button>
          <button type="button" class="qbtn qbtn--no ${f.qc === "tolak" ? "is-on" : ""}" data-qc="tolak" data-fid="${esc(f.id)}" title="Tolak" aria-label="Tandai ditolak ${esc(f.nama)}">${ICON.close}</button>` : ""}${del ? `
          <button type="button" class="qbtn qbtn--del" data-trash="${esc(f.id)}" title="Hapus file" aria-label="Hapus ${esc(f.nama)}">${ICON.trash}</button>` : ""}
        </span></div>` : ""}
    </article>`;
}

// ============================================================
// Timeline per hari (batang bertumpuk: mengarahkan / berpose / MV)
// ============================================================
const dayKey = (v) => { const d = new Date(v); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayLabel = (k, opt = { weekday: "short", day: "numeric", month: "short" }) => new Date(k + "T00:00:00").toLocaleDateString("id-ID", opt);
function dayBuckets(events, types) {
  const ev = events.filter((e) => e.at && types.includes(e.type));
  if (!ev.length) return [];
  const zero = () => Object.fromEntries(types.map((t) => [t, 0]));
  const map = new Map();
  ev.forEach((e) => { const k = dayKey(e.at); const b = map.get(k) || zero(); b[e.type]++; map.set(k, b); });
  const keys = [...map.keys()].sort();
  // Isi hari kosong di antaranya; maks 60 hari terakhir.
  const end = new Date(keys[keys.length - 1] + "T00:00:00");
  const from = new Date(Math.max(new Date(keys[0] + "T00:00:00"), new Date(end).setDate(end.getDate() - 59)));
  const out = [];
  for (const d = from; d <= end; d.setDate(d.getDate() + 1)) { const k = dayKey(d); out.push({ key: k, ...(map.get(k) || zero()) }); }
  return out;
}

function timelineHTML(events, types, { title = "Timeline per hari", sub = "" } = {}) {
  const days = dayBuckets(events, types);
  const head = `<h3 class="panel__title">${title}</h3><p class="panel__sub">${sub || "Jumlah file masuk per hari, dari tanggal unggah di Drive."}</p>`;
  if (!days.length) return `<section class="panel tl">${head}<p class="dim">Belum ada file yang masuk.</p></section>`;
  const tot = (d) => types.reduce((n, t) => n + d[t], 0);
  const max = Math.max(1, ...days.map(tot));
  const step = days.length > 21 ? 7 : days.length > 10 ? 2 : 1;
  const legend = types.length > 1 ? `<div class="tl__legend">${types.map((t) => `<span><i class="tl__sw tl--${t}"></i>${LP_TYPES[t]}</span>`).join("")}</div>` : "";
  const cols = days.map((d, i) => {
    const n = tot(d);
    const tip = `${dayLabel(d.key)} · ${types.map((t) => `${LP_TYPES[t]} ${d[t]}`).join(" · ")}${types.length > 1 ? ` · Total ${n}` : ""}`;
    return `<button type="button" class="tl__col" data-tip="${esc(tip)}" aria-label="${esc(tip)}">
      <span class="tl__stack" style="height:${(n / max) * 100}%">${types.filter((t) => d[t]).map((t) => `<i class="tl--${t}" style="flex-grow:${d[t]}"></i>`).join("")}</span>
      <span class="tl__x mono">${i % step === 0 || i === days.length - 1 ? new Date(d.key + "T00:00:00").getDate() : ""}</span>
    </button>`;
  }).join("");
  const rows = days.slice().reverse().filter((d) => tot(d)).map((d) =>
    `<tr><td>${esc(dayLabel(d.key, { weekday: "long", day: "numeric", month: "long" }))}</td>${types.map((t) => `<td class="td-num">${d[t]}</td>`).join("")}${types.length > 1 ? `<td class="td-num"><b>${tot(d)}</b></td>` : ""}</tr>`).join("");
  const today = days.find((d) => d.key === dayKey(new Date()));
  return `<section class="panel tl">
    ${head}
    <div class="tl__top">${legend}<span class="mono dim">Hari ini: <b class="tl__today">${today ? tot(today) : 0}</b> file · puncak ${max}/hari</span></div>
    <div class="tl__plot" style="--n:${days.length}"><span class="tl__max mono">${max}</span>${cols}</div>
    <p class="tl__range mono dim">${esc(dayLabel(days[0].key, { day: "numeric", month: "short" }))} — ${esc(dayLabel(days[days.length - 1].key, { day: "numeric", month: "short", year: "numeric" }))}</p>
    <details class="tl__tbl"><summary>Lihat tabel</summary>
      <div class="tbl-wrap"><table class="tbl tbl--sm"><thead><tr><th>Tanggal</th>${types.map((t) => `<th class="td-num">${LP_TYPES[t]}</th>`).join("")}${types.length > 1 ? `<th class="td-num">Total</th>` : ""}</tr></thead><tbody>${rows}</tbody></table></div>
    </details>
  </section>`;
}

// Tooltip timeline (satu elemen, ikut kursor / fokus).
(() => {
  let tip = null;
  const show = (col) => {
    if (!tip) { tip = document.createElement("div"); tip.className = "tl__tip mono"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); }
    tip.textContent = col.dataset.tip;
    const r = col.getBoundingClientRect();
    tip.style.left = `${Math.min(innerWidth - 12, Math.max(12, r.left + r.width / 2))}px`;
    tip.style.top = `${r.top - 10}px`;
    tip.classList.add("is-on");
  };
  const hide = () => tip?.classList.remove("is-on");
  document.addEventListener("pointerover", (e) => { const c = e.target.closest?.(".tl__col"); c ? show(c) : hide(); });
  document.addEventListener("focusin", (e) => { const c = e.target.closest?.(".tl__col"); c ? show(c) : hide(); });
  addEventListener("scroll", hide, { passive: true });
})();

// ============================================================
// Kerangka halaman
// ============================================================
// Ke beranda laporan (render ulang bila hash sudah sama).
const goLaporan = () => { navPush = true; if (location.hash !== "#/" && location.hash !== "") location.hash = "#/"; else route(); };

function whoLabel() {
  const u = LP.user;
  if (!u) return `<a class="btn btn--sm" href="#/">Pilih peran</a>`;
  const role = u.role === "admin" ? "Admin" : u.role === "ka" ? "Kakak asuh" : "Adek asuh";
  const nm = u.role === "admin" ? "Admin" : pretty(u.role === "ka" ? u.kaNama : u.pNama);
  return `<button type="button" class="lp-who" id="lp-who"><span class="lp-who__av">${esc(initials(nm))}</span><span class="lp-who__txt"><b>${esc(nm)}</b><span class="mono">${role}</span></span>${ICON.chevron}</button>`;
}

function lpShell({ eyebrow = "Laporan pose & MV", title, crumbs = "", tabs = "" }) {
  LP.dests.clear(); LP.lists.clear(); LP.repaint = null;
  app.innerHTML = `
    <section class="dash lp">
      ${crumbs ? `<nav class="crumbs mono lp__crumbs" aria-label="Lokasi">${crumbs}</nav>` : ""}
      <header class="dash__head">
        <div>
          <span class="eyebrow mono"><span class="live"></span> ${eyebrow}</span>
          <h1 class="dash__title lp__title">${title}</h1>
        </div>
        <div class="dash__ctrl">
          ${whoLabel()}
          ${LP.user && !isAdmin() ? `<a class="btn btn--sm lp-doc" href="#/f/${esc(CAMERA_ID)}">${ICON.image} Dokumentasi</a>` : ""}
          <button type="button" class="btn btn--sm" id="lp-reload">${ICON.refresh} Hitung ulang</button>
        </div>
      </header>
      ${UP_ON ? "" : `<p class="upr__note lp__note">${ICON.alert}<span><b>Upload dari web belum aktif.</b> Tombol upload sementara membuka folder di Google Drive. Admin: pasang Apps Script lalu isi <code>UPLOAD_ENDPOINT</code> di data.js.</span></p>`}
      <div class="dprog mono" id="lp-prog"></div>
      ${tabs}
      <div id="lp-body"></div>
    </section>`;
  $("#lp-reload").addEventListener("click", () => { lpReset(); lpRerender(); toast("Menghitung ulang dari Drive…"); });
  $("#lp-who")?.addEventListener("click", openWhoSheet);
  wireBody($(".lp"));
  return $("#lp-body");
}

const crumbsHTML = (parts) => [`<a href="#/">${isAdmin() ? "Laporan" : "Beranda"}</a>`, ...parts.map(([href, lbl], i) =>
  i === parts.length - 1 ? `<span class="crumbs__cur" aria-current="page">${lbl}</span>` : `<a href="${href}">${lbl}</a>`)].join(`<span class="crumbs__sep">/</span>`);

function progress(done, total, what = "folder") {
  const el = $("#lp-prog"); if (!el) return;
  const pct = total ? Math.round((done / total) * 100) : 0;
  el.innerHTML = done < total ? `<span>Membaca ${done}/${total} ${what}</span><div class="dprog__bar"><i style="width:${pct}%"></i></div><span>${pct}%</span>` : "";
}
const skel = (n = 4, h = 160) => `<div class="dgrid">${Array.from({ length: n }, () => `<div class="sk" style="height:${h}px"></div>`).join("")}</div>`;

// Klik di dalam halaman laporan (satu pendengar per render).
function wireBody(root) {
  root.addEventListener("click", (e) => {
    const op = e.target.closest("[data-lp-open]");
    if (op) {
      const list = LP.lists.get(op.dataset.lpOpen) || [];
      const qcable = !/^(mv|day)/.test(op.dataset.lpOpen);
      return openLightbox(list, +op.dataset.k, op, LP.user ? { side: lbSide(isAdmin() && qcable) } : {});
    }
    const q = e.target.closest("[data-qc]");
    if (q) { const f = findFile(q.dataset.fid); if (f) lpQc(f, f.qc === q.dataset.qc ? "" : q.dataset.qc); return; }
    const tr = e.target.closest("[data-trash]");
    if (tr) { const f = findFile(tr.dataset.trash); if (f) lpTrash(f); return; }
    if (e.target.closest("[data-add-ka]")) return openAddKA();
    if (e.target.closest("[data-add-p]")) return openAddPeserta();
    const fix = e.target.closest("[data-fix-p]");
    if (fix) return fixPeserta(fix.dataset.fixP, fix);
    const em = e.target.closest("[data-ensure-mv]");
    if (em) return ensureMv(em.dataset.ensureMv, em);
    const cv = e.target.closest("[data-csv]");
    if (cv) return exportCSV(cv.dataset.csv);
  });
}

function findFile(id) {
  for (const d of LP.pData.values()) { const f = d.ajar.find((x) => x.id === id) || d.pose.find((x) => x.id === id); if (f) return f; }
  for (const l of LP.mvData.values()) { const f = l.find((x) => x.id === id); if (f) return f; }
  for (const r of LP.docs.values()) for (const d of r.days || []) { const f = d.foto.find((x) => x.id === id) || d.video.find((x) => x.id === id); if (f) return f; }
  return null;
}

// ============================================================
// Dokumentasi harian: PESERTA / <adek asuh> / Day NN / {FOTO, VIDEO}
// Day aktif = day pertama yang belum lengkap (to-do). Day lain tetap
// bisa diisi. Syarat lengkap = properti folder PESERTA (diatur admin).
// Semua baca Drive di sini memakai antrian "lo" supaya tidak
// memperlambat halaman lain (UI tetap didahulukan).
// ============================================================
const DAY_CFG_DEF = { minFoto: 0, minVideo: 0, minTotal: 1 };
// Folder PESERTA untuk satu nama. Bila dobel, dipilih yang punya folder Day terbanyak (lihat pickDoc).
const docOf = (nama) => { const ids = LP.docBy.get(keyName(nama)) || []; return { docId: ids[0] || "", docDup: ids.length > 1 ? ids : null }; };
async function pickDoc(p, lo) {
  if (!p.docDup || p.docPicked) return;
  const lists = await Promise.all(p.docDup.map((id) => listChildren(id, lo).catch(() => [])));
  const score = (l) => l.filter((f) => isDir(f) && dayNo(f.nama)).length * 1000 + l.length;
  let best = 0;
  lists.forEach((l, i) => { if (score(l) > score(lists[best])) best = i; });
  p.docId = p.docDup[best]; p.docPicked = true;
}
const dayNo = (s) => +(String(s).match(/day\D*0*(\d+)/i)?.[1] || 0);
const pad2 = (n) => String(n).padStart(2, "0");

function lpCfg() {
  if (LP.cfg) return Promise.resolve(LP.cfg);
  if (!LP.cfgReq) {
    const num = (v, d) => (v === undefined || v === "" || isNaN(+v) ? d : Math.max(0, Math.floor(+v)));
    LP.cfgReq = driveJSON({ fields: "properties" }, `/${PESERTA_ID}`, true)
      .then((d) => { const p = d.properties || {}; return { minFoto: num(p.dayMinFoto, 0), minVideo: num(p.dayMinVideo, 0), minTotal: num(p.dayMinTotal, 1) }; })
      .catch(() => ({ ...DAY_CFG_DEF }))
      .then((c) => { LP.cfg = c; LP.cfgReq = null; return c; });
  }
  return LP.cfgReq;
}
const cfgNow = () => LP.cfg || DAY_CFG_DEF;
function cfgNeed() {
  const c = cfgNow(), parts = [];
  if (c.minFoto) parts.push(`${c.minFoto} foto`);
  if (c.minVideo) parts.push(`${c.minVideo} video`);
  if (!parts.length) return `${Math.max(1, c.minTotal)} file (foto atau video)`;
  return parts.join(" + ") + (c.minTotal > c.minFoto + c.minVideo ? `, total ${c.minTotal} file` : "");
}

async function dayLoad(d, lo) {
  if (d.loaded) return d;
  const kids = await listChildren(d.id, lo);
  const sub = kids.filter(isDir);
  d.fotoId = sub.find((f) => /foto|photo|gambar|image/i.test(f.nama))?.id || "";
  d.videoId = sub.find((f) => /vid/i.test(f.nama))?.id || "";
  const files = await collectFiles(d.id, 0, lo);
  d.foto = files.filter((f) => f.kind === "image");
  d.video = files.filter((f) => f.kind === "video");
  d.loaded = true;
  return d;
}
function dayForget(d) {
  [d.id, d.fotoId, d.videoId].filter(Boolean).forEach((id) => forgetChildren(id));
  d.loaded = false;
}
const dayDone = (d) => {
  if (!d.loaded) return false;
  const c = cfgNow(), f = d.foto.length, v = d.video.length;
  return f >= c.minFoto && v >= c.minVideo && f + v >= Math.max(1, c.minTotal);
};

// ---------- Day mengikuti tanggal (WIB): DAY1_DATE = Day 01 ----------
const DAY_MS = 864e5;
const wibDay = (t) => Math.floor((t + 7 * 3600e3) / DAY_MS);
const DAY1_KEY = wibDay(Date.parse(`${typeof DAY1_DATE === "string" ? DAY1_DATE : "2026-12-23"}T12:00:00+07:00`));
const todayNo = () => wibDay(Date.now()) - DAY1_KEY + 1;          // 1 = hari Day 01; <1 = belum mulai
const dayTime = (n) => (DAY1_KEY + n - 1) * DAY_MS + 5 * 3600e3;   // siang WIB hari itu
const dayDate = (n, long) => new Date(dayTime(n)).toLocaleDateString("id-ID",
  long ? { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta" } : { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
const dayWhen = (d) => { const t = todayNo(); return d.n < t ? "past" : d.n === t ? "today" : "future"; };

// Semua day terbuka (boleh diisi kapan saja); day hari ini disorot.
//   "all"   = semua day, prioritas tinggi (halaman pemilik)
//   "today" = hanya day hari ini, antrian latar (pindai admin tahap 1)
//   "open"  = semua day terbuka, antrian latar (KA & pindai admin tahap 2)
function lpLoadDocs(p, mode = "open") {
  const have = LP.docs.get(p.id), T = todayNo();
  const need = (d) => mode === "all" || (d.n <= T && (mode !== "today" || d.n === T));
  if (have && !have.none && have.days.filter(need).every((d) => d.loaded)) return Promise.resolve(have);
  if (have?.none) return Promise.resolve(have);
  const key = p.id + ":" + mode;
  if (LP.docReq.has(key)) return LP.docReq.get(key);
  const lo = mode === "all" ? false : "bg";
  const req = (async () => {
    await lpCfg();
    if (!p.docId) { const r = { days: [], none: true }; LP.docs.set(p.id, r); return r; }
    await pickDoc(p, lo);
    const days = have?.days || (await listChildren(p.docId, lo)).filter(isDir)
      .map((f) => ({ n: dayNo(f.nama), id: f.id, nama: f.nama, loaded: false, foto: [], video: [] }))
      .filter((d) => d.n).sort((a, b) => a.n - b.n);
    const r = have || { days };
    LP.docs.set(p.id, r);
    // Hari ini dulu, lalu day terlambat dari yang terbaru.
    const todo = days.filter(need).sort((a, b) => b.n - a.n);
    if (mode === "all") await Promise.all(todo.map((d) => dayLoad(d, false)));
    else for (const d of todo) await dayLoad(d, true);
    return r;
  })().finally(() => LP.docReq.delete(key));
  LP.docReq.set(key, req);
  return req;
}

function docStats(p) {
  const r = LP.docs.get(p.id);
  if (!r) return null;
  const T = todayNo();
  if (r.none) return { none: true, total: 0, days: [], late: [], open: 0, done: 0, T };
  const days = r.days, open = days.filter((d) => d.n <= T);
  const today = days.find((d) => d.n === T) || null;
  const late = open.filter((d) => d.n < T && d.loaded && !dayDone(d));
  return {
    T, days, today, late, total: days.length, open: open.length,
    done: open.filter(dayDone).length,
    todayOk: today ? dayDone(today) : null,
    lateReady: open.every((d) => d.loaded),            // jumlah terlambat sudah pasti
    before: T < (days[0]?.n ?? 1),
    after: days.length > 0 && T > days[days.length - 1].n,
    next: days.find((d) => d.n > T) || null,
  };
}
const dayPill = (d) => {
  const w = dayWhen(d);
  if (!d.loaded) return `<span class="pill">memuat…</span>`;
  if (dayDone(d)) return `<span class="pill pill--ok">Lengkap</span>`;
  return w === "today" ? `<span class="pill pill--fail">Harus diisi</span>` : w === "past" ? `<span class="pill pill--empty">Terlambat</span>` : `<span class="pill">Belum</span>`;
};

const destDay = (p, d, kind) => {
  const foto = kind === "foto", sub = foto ? d.fotoId : d.videoId;
  return { id: sub || d.id, ids: [p.docRoot || PESERTA_ID, p.docId, d.id, ...(sub ? [sub] : [])], only: foto ? "image" : "video",
    nama: `${foto ? "Foto" : "Video"} · ${d.nama} · ${pretty(p.nama)}` };
};

function dayUps(p, d, canUp, big) {
  if (!canUp || !d.loaded) return "";
  return upBtn(destDay(p, d, "foto"), "Upload foto", big ? "btn btn--accent btn--up" : "btn btn--sm")
    + upBtn(destDay(p, d, "video"), "Upload video", big ? "btn btn--accent btn--up" : "btn btn--sm");
}

const firstName = (n) => pretty(n).split(/\s+/)[0] || pretty(n);

// Tugas dokumentasi harian (adek asuh & KA): day HARI INI, lalu daftar day yang terlambat.
function todoHTML(p, { own, canUp, base }) {
  const ds = docStats(p);
  if (!p.docId) return `<p class="upr__note">${ICON.alert}<span>Folder dokumentasi harian untuk ${lpName(p.nama)} belum ada di Drive. ${own ? "Hubungi admin ya." : "Cek folder PESERTA."}</span></p>`;
  if (!ds) return `<div class="sk hub-todo--sk"></div>`;
  if (!ds.total) return `<p class="upr__note">${ICON.alert}<span>Folder ${lpName(p.nama)} belum berisi folder Day 01, Day 02, dst.</span></p>`;
  let card = "";
  const t = ds.today;
  if (ds.before) {
    const f = ds.days[0];
    card = `<section class="hub-todo hub-todo--wait">
      <div class="hub-todo__top"><span class="eyebrow mono">${ICON.clock} Belum dimulai</span></div>
      <h2 class="hub-todo__title">Dokumentasi harian mulai ${esc(dayDate(f.n, true))}</h2>
      <ul class="hub-todo__steps">
        <li>${esc(pretty(f.nama))} = ${esc(dayDate(f.n, true))}, ${esc(pretty(ds.days[1]?.nama || "Day 02"))} = ${esc(dayDate(f.n + 1, true))}, dan seterusnya.</li>
        <li>Setiap day: upload minimal ${esc(cfgNeed())}.</li>
        <li>Semua folder day sudah bisa diisi dari sekarang.</li>
      </ul>
    </section>`;
  } else if (t && !dayDone(t)) {
    card = `<section class="hub-todo">
      <div class="hub-todo__top"><span class="eyebrow mono"><span class="live"></span> ${own ? "Tugas hari ini" : "Day hari ini"} · ${esc(dayDate(t.n))}</span><span class="pill pill--fail">Harus diisi</span></div>
      <h2 class="hub-todo__title">${esc(pretty(t.nama))}</h2>
      <p class="hub-todo__need">${t.loaded ? `Sudah <b>${t.foto.length} foto</b> · <b>${t.video.length} video</b>. ` : ""}Upload minimal <b>${esc(cfgNeed())}</b> hari ini.</p>
      ${canUp ? `<div class="hub-todo__btns">${dayUps(p, t, true, true)}</div>` : ""}
      <a class="hub-todo__open" href="${base}/day/${esc(t.id)}">Buka ${esc(pretty(t.nama))} ${ICON.arrow}</a>
    </section>`;
  } else if (t) {
    card = `<section class="hub-todo hub-todo--ok"><span class="hub-todo__ic">${ICON.check}</span><div>
      <h2 class="hub-todo__title">${esc(pretty(t.nama))} lengkap!</h2>
      <p class="hub-todo__need">Dokumentasi hari ini (${esc(dayDate(t.n))}) sudah terisi${ds.next ? `. ${esc(pretty(ds.next.nama))} dibuka ${esc(dayDate(ds.next.n, true))}` : ""}. <a href="${base}/day/${esc(t.id)}">Tambah lagi</a></p></div></section>`;
  } else if (ds.after && !ds.late.length && ds.lateReady) {
    card = `<section class="hub-todo hub-todo--ok"><span class="hub-todo__ic">${ICON.check}</span><div><h2 class="hub-todo__title">Semua day selesai!</h2><p class="hub-todo__need">Keren, ${ds.done}/${ds.total} day dokumentasi sudah terisi.</p></div></section>`;
  } else if (ds.after) {
    card = `<section class="hub-todo hub-todo--wait"><div class="hub-todo__top"><span class="eyebrow mono">${ICON.clock} Hari dokumentasi sudah selesai</span></div><h2 class="hub-todo__title">${ds.done}/${ds.total} day lengkap</h2><p class="hub-todo__need">Lengkapi day yang masih terlambat di bawah.</p></section>`;
  }
  const late = ds.late.length ? `<section class="hub-late" aria-label="Day terlambat">
      <p class="hub-late__t">${ICON.alert}<span><b>${ds.late.length} day terlambat</b>, masih bisa diisi:</span></p>
      <div class="hub-late__list">${ds.late.map((d) => `<a class="hub-late__d" href="${base}/day/${esc(d.id)}">${esc(pretty(d.nama))}<small>${esc(dayDate(d.n))}</small></a>`).join("")}</div>
    </section>` : "";
  return card + late;
}
const hubTile = (href, cls, ic, name, sub, st) => href
  ? `<a class="hub-tile ${cls}" href="${href}"><span class="hub-tile__ic">${ic}</span><span class="hub-tile__name">${name}</span><span class="hub-tile__sub">${sub}</span>${st}</a>`
  : `<div class="hub-tile ${cls}" aria-disabled="true"><span class="hub-tile__ic">${ic}</span><span class="hub-tile__name">${name}</span><span class="hub-tile__sub">${sub}</span>${st}</div>`;
function dayTiles(p, base) {
  const ds = docStats(p), tiles = [];
  (ds?.days || []).forEach((d) => {
    const w = dayWhen(d), ok = dayDone(d);
    // Day hari ini selalu disorot (is-today), selesai atau belum.
    const cls = (w === "today" ? "is-today " : "") + (ok ? "is-ok" : w === "today" ? "is-cur" : w === "past" && d.loaded ? "is-late" : "");
    const sub = `${esc(dayDate(d.n))}${d.loaded ? ` · ${d.foto.length} foto · ${d.video.length} video` : ""}`;
    const name = esc(pretty(d.nama)) + (w === "today" ? ` <span class="hub-tile__now">Hari ini</span>` : "");
    tiles.push(hubTile(`${base}/day/${esc(d.id)}`, cls, ok ? ICON.check : ICON.folder, name, sub, dayPill(d)));
  });
  if (p.docId && !ds) tiles.push(`<div class="sk hub-tile--sk"></div>`, `<div class="sk hub-tile--sk"></div>`);
  return tiles;
}
const camTile = () => LP.user && !isAdmin() ? hubTile(`#/f/${esc(CAMERA_ID)}`, "hub-tile--cam", ICON.image, "Dokumentasi", "Foto &amp; video kegiatan", `<span class="pill">Lihat</span>`) : "";

// Beranda adek asuh: tugas hari ini paling atas, lalu pilihan folder (Pose, Day 01 …, Dokumentasi).
function hubHTML(p, { own, canUp, s, base }) {
  const poseSub = s.next ? `${s.lolos} lolos · ${s.next - s.lolos} lagi ke ${s.next}` : `${s.lolos} lolos · target tercapai`;
  const tiles = [hubTile(`${base}/pose`, "hub-tile--pose", ICON.star, "Pose", poseSub, levelPill(s)), ...dayTiles(p, base), camTile()];
  return `
    ${own ? `<p class="hub-lede">Mau upload apa hari ini? Kerjakan <b>tugas hari ini</b> dulu, lalu pilih folder di bawah.</p>` : ""}
    ${todoHTML(p, { own, canUp, base })}
    <h2 class="hub-h">Pilih folder</h2>
    <div class="hub-grid">${tiles.join("")}</div>`;
}

// Halaman satu Day: status, tombol upload besar, isi foto & video, pindah day.
function dayPageHTML(p, dayId, canUp, base, home) {
  const back = `<a class="lp-back" href="${home}">${ICON.back} Kembali</a>`;
  const ds = docStats(p);
  if (!ds) return back + `<div class="sk" style="height:220px"></div>`;
  const d = ds.days.find((x) => x.id === dayId);
  if (!d) return back + emptyHTML("Day tidak ditemukan.", "Mungkin foldernya diganti nama. Kembali ke beranda.");
  const w = dayWhen(d);
  const i = ds.days.indexOf(d), prev = ds.days[i - 1], next = ds.days[i + 1];
  const pn = `<nav class="day-pn" aria-label="Pindah day">
      ${prev ? `<a class="btn" href="${base}/day/${esc(prev.id)}">${ICON.back} ${esc(pretty(prev.nama))}</a>` : "<span></span>"}
      ${next ? `<a class="btn" href="${base}/day/${esc(next.id)}">${esc(pretty(next.nama))} ${ICON.arrow}</a>` : ""}
    </nav>`;
  if (!d.loaded) return back + `<div class="sk" style="height:220px"></div>`;
  const ok = dayDone(d);
  const fotoL = regList(`day-${d.id}-f`, byNewest(d.foto)), vidL = regList(`day-${d.id}-v`, byNewest(d.video));
  const grid = (list, key, empty) => list.length
    ? `<div class="media lp-media">${list.map((f, k) => lpCard(f, k, key, "", false)).join("")}</div>`
    : `<p class="dim lp-empty">${empty}</p>`;
  const t = ds.today;
  return `
    ${back}
    <section class="day-head ${w === "today" ? "is-today " : ""}${ok ? "is-ok" : w === "today" ? "is-cur" : w === "past" ? "is-late" : ""}">
      <div class="day-head__st"><span class="day-head__pills">${w === "today" ? `<span class="hub-tile__now">Hari ini</span>` : ""}${ok ? `<span class="pill pill--ok">${ICON.check} Lengkap</span>` : w === "today" ? `<span class="pill pill--fail">Harus diisi hari ini</span>` : w === "past" ? `<span class="pill pill--empty">Terlambat</span>` : `<span class="pill">Belum diisi</span>`}</span>
        <span class="mono dim">${esc(dayDate(d.n))} · ${d.foto.length} foto · ${d.video.length} video</span></div>
      <p class="day-head__need">${ok ? "Day ini sudah lengkap. Boleh tambah lagi kalau ada." : w === "today" ? `Upload minimal <b>${esc(cfgNeed())}</b> hari ini.` : w === "past" ? `Day ini terlewat. Masih bisa diisi: minimal <b>${esc(cfgNeed())}</b>.` : `Day ini untuk ${esc(dayDate(d.n, true))}. Boleh diisi lebih awal: minimal <b>${esc(cfgNeed())}</b>.`}</p>
      ${w !== "today" && t && !dayDone(t) ? `<p class="upr__note">${ICON.alert}<span>Jangan lupa tugas hari ini: <a href="${base}/day/${esc(t.id)}">${esc(pretty(t.nama))}</a>.</span></p>` : ""}
      ${canUp ? `<div class="hub-todo__btns">${dayUps(p, d, true, true)}</div>` : `<p class="dim">Masuk sebagai pemilik folder ini atau kakak asuh untuk upload.</p>`}
    </section>
    <section class="lp-sec"><h2 class="lp-h2">Foto <span class="mono dim">${d.foto.length}</span></h2>${grid(fotoL, `day-${d.id}-f`, "Belum ada foto di day ini.")}</section>
    <section class="lp-sec"><h2 class="lp-h2">Video <span class="mono dim">${d.video.length}</span></h2>${grid(vidL, `day-${d.id}-v`, "Belum ada video di day ini.")}</section>
    ${pn}`;
}

// Satu baris ringkas (kartu adek asuh di halaman KA).
function dayLine(p) {
  const s = docStats(p);
  if (!p.docId) return `<span class="mono dim">${ICON.alert} Folder dokumentasi tidak ada</span>`;
  if (!s) return `<span class="mono dim">Dokumentasi: memuat…</span>`;
  if (!s.total) return `<span class="mono dim">Dokumentasi: belum ada folder Day</span>`;
  if (s.before) return `<span class="mono dim">Dokumentasi mulai ${esc(dayDate(s.days[0].n))}</span>`;
  const late = s.late.length ? ` · <b class="day-late">${s.late.length} day terlambat</b>` : "";
  if (s.today) {
    const t = s.today;
    if (!t.loaded) return `<span class="mono dim">Hari ini ${esc(pretty(t.nama))}: memuat…</span>`;
    return dayDone(t) ? `<span class="mono"><span class="day-ok">${ICON.check} Dokumentasi hari ini (${esc(pretty(t.nama))}) lengkap</span>${late}</span>`
      : `<span class="mono">Dokumentasi hari ini (<b class="day-todo">${esc(pretty(t.nama))}</b>) belum diisi${late}</span>`;
  }
  return `<span class="mono">${s.done}/${s.total} day lengkap${late}</span>`;
}

// ---------- Admin: tab Harian ----------
// Pindai di latar 2 tahap: (1) day hari ini semua adek asuh → KPI cepat; (2) day yang sudah lewat → jumlah terlambat.
function dayScan(force) {
  if (LP.scan?.running) return LP.scan.promise;
  if (LP.scan && !force && LP.scan.T === todayNo()) return LP.scan.promise;
  if (force) {
    for (const r of LP.docs.values()) r.days?.forEach(dayForget);
    LP.docs.clear(); (LP.ps || []).forEach((p) => p.docId && forgetChildren(p.docId));
  }
  const ps = (LP.ps || []).slice();
  const st = LP.scan = { running: true, phase: 1, done: 0, total: ps.length, at: 0, T: todayNo() };
  let tick = 0;
  const ping = () => { const now = Date.now(); if (now - tick > 600 || !st.running) { tick = now; harianTick(); } };
  // 3 paralel + antrian "bg": admin tetap bisa membuka tab/halaman lain tanpa tersendat.
  const run = (mode) => pool(ps, 3, async (p) => { try { await lpLoadDocs(p, mode); } catch {} st.done++; ping(); });
  st.promise = run("today")
    .then(() => { st.phase = 2; st.done = 0; harianTick(); return run("open"); })
    .then(() => { st.running = false; st.at = Date.now(); harianTick(); });
  return st.promise;
}
function harianTick() {
  const body = $("#day-res")?.parentElement;
  if (body) fillHarian(body);
}

function paintHarian(body) {
  if (!$("#day-res", body)) {
    const c = cfgNow();
    body.innerHTML = `
      <section class="panel lp-daycfg">
        <h3 class="panel__title">Syarat day lengkap</h3>
        <p class="panel__sub">Berlaku untuk semua adek asuh &amp; KA. Day dianggap lengkap bila semua angka minimal terpenuhi. Sekarang: <b id="day-need">${esc(cfgNeed())}</b>. Day mengikuti tanggal: Day 01 = ${esc(dayDate(1, true))}.</p>
        <form class="lp-cfg" id="day-cfg">
          <label><span class="mono dim">Minimal foto</span><input class="input" type="number" inputmode="numeric" min="0" max="999" name="minFoto" value="${c.minFoto}" /></label>
          <label><span class="mono dim">Minimal video</span><input class="input" type="number" inputmode="numeric" min="0" max="999" name="minVideo" value="${c.minVideo}" /></label>
          <label><span class="mono dim">Minimal total file</span><input class="input" type="number" inputmode="numeric" min="1" max="999" name="minTotal" value="${Math.max(1, c.minTotal)}" /></label>
          <button type="submit" class="btn btn--accent btn--sm">Simpan</button>
        </form>
        <p class="lp-err" id="day-cfg-err" role="alert"></p>
      </section>
      <div id="day-res"></div>`;
    $("#day-cfg", body).addEventListener("submit", (e) => { e.preventDefault(); saveCfg(e.currentTarget); });
    $("#day-res", body).addEventListener("input", (e) => { if (e.target.id === "day-q") { LP.st.dq = e.target.value; fillHarian(body); } });
    $("#day-res", body).addEventListener("change", (e) => { if (e.target.id === "day-f") { LP.st.df = e.target.value; fillHarian(body); } });
    $("#day-res", body).addEventListener("click", (e) => { if (e.target.closest("#day-rescan")) { dayScan(true); fillHarian(body); } });
  }
  fillHarian(body);
  dayScan(false);
}

// Urutan "paling perlu diingatkan": hari ini belum diisi, lalu terlambat terbanyak.
const harianRank = (s) => !s ? 1e4 : s.none ? 2e4 : (s.today && s.today.loaded && !dayDone(s.today) ? 0 : 100) - s.late.length;

function fillHarian(body) {
  const res = $("#day-res", body); if (!res) return;
  const keepFocus = document.activeElement?.id === "day-q";   // jangan rebut fokus saat admin mengetik
  const st = LP.scan, ps = LP.ps || [], T = todayNo();
  const dups = ps.filter((p) => p.docDup);
  const rows = ps.map((p) => ({ p, ka: kaById(p.kaId), s: docStats(p) }));
  const ready = rows.filter((r) => r.s);
  const noFolder = ready.filter((r) => r.s.none).length;
  const withDays = ready.filter((r) => !r.s.none && r.s.total);
  const ref = withDays[0]?.s;                               // susunan day (sama untuk semua)
  const todayDay = ref?.today;
  const todayOk = withDays.filter((r) => r.s.today?.loaded && dayDone(r.s.today)).length;
  const lateKnown = withDays.filter((r) => r.s.lateReady);
  const noLate = lateKnown.filter((r) => !r.s.late.length).length;
  const avg = lateKnown.length ? lateKnown.reduce((a, r) => a + r.s.done, 0) / lateKnown.length : 0;
  // per day terbuka: berapa yang lengkap
  const openNs = (ref?.days || []).filter((d) => d.n <= T).map((d) => d.n);
  const perDay = openNs.map((n) => {
    const have = withDays.map((r) => r.s.days.find((d) => d.n === n)).filter((d) => d?.loaded);
    return { n, ok: have.filter(dayDone).length, of: have.length };
  }).reverse();
  // tabel
  const q = keyName(LP.st.dq || ""), f = LP.st.df || "";
  const list = rows.filter((r) => (!q || keyName(r.p.nama).includes(q)) && (!f || (f === "-" ? !r.ka : r.ka?.id === f)))
    .sort((a, b) => (harianRank(a.s) - harianRank(b.s)) || coll.compare(a.p.nama, b.p.nama));
  const prog = st?.running ? `<div class="dprog mono"><span>${st.phase === 1 ? "Memeriksa day hari ini" : "Memeriksa day yang terlewat"} ${st.done}/${st.total} adek asuh · berjalan di latar, tab lain tetap bisa dipakai</span><div class="dprog__bar"><i style="width:${st.total ? Math.round(st.done / st.total * 100) : 0}%"></i></div></div>` : "";
  const when = !ref ? "" : ref.before ? `Dokumentasi harian dimulai <b>${esc(dayDate(ref.days[0].n, true))}</b> (${esc(pretty(ref.days[0].nama))}).`
    : todayDay ? `Hari ini <b>${esc(dayDate(T, true))}</b> = <b>${esc(pretty(todayDay.nama))}</b>.` : `Semua hari dokumentasi sudah lewat.`;
  const qEl = $("#day-q", res), caret = qEl?.selectionStart;
  const todayCell = (s) => !s ? `<span class="dim">…</span>` : s.none ? `<span class="lp-miss">folder tidak ada</span>` : !s.total ? `<span class="dim">tanpa Day</span>`
    : s.before ? `<span class="dim">belum mulai</span>` : !s.today ? `<span class="dim">-</span>` : !s.today.loaded ? `<span class="dim">…</span>`
    : dayDone(s.today) ? `<span class="day-ok">${ICON.check} lengkap</span>` : `<b class="day-todo">belum</b>`;
  res.innerHTML = `
    ${prog}
    ${when ? `<p class="lp-today mono">${ICON.clock}<span>${when}</span></p>` : ""}
    <div class="kpis">
      ${kpi(`${todayOk}<small>/${withDays.length || ps.length}</small>`, todayDay ? `${esc(pretty(todayDay.nama))} (hari ini) lengkap` : "Day hari ini lengkap", true)}
      ${kpi(lateKnown.length ? noLate : "…", "Tanpa day terlambat")}
      ${kpi(lateKnown.length ? `${avg.toFixed(1)}<small>/${openNs.length}</small>` : "…", "Rata-rata day lengkap")}
      ${kpi(noFolder, "Folder tidak ada")}
    </div>
    <div class="dgrid">
      <section class="panel">
        <h3 class="panel__title">Lengkap per day</h3>
        <p class="panel__sub">Jumlah adek asuh yang day-nya sudah lengkap.</p>
        ${perDay.length ? `<ol class="rank">${perDay.map(({ n, ok, of }) => `<li><span class="rank__name">Day ${pad2(n)} <small class="dim">${esc(dayDate(n))}</small></span><span class="rank__val">${ok}/${of || "…"}</span><div class="bar"><i style="width:${of ? (ok / of) * 100 : 0}%"></i></div></li>`).join("")}</ol>` : `<p class="dim">${ref?.before ? "Belum ada day yang dibuka." : st?.running ? "Menunggu hasil pemeriksaan…" : "Belum ada data."}</p>`}
      </section>
      <section class="panel">
        <h3 class="panel__title">Perlu diingatkan</h3>
        <p class="panel__sub">Belum isi hari ini atau punya day terlambat.</p>
        <ul class="todo">${list.filter((r) => r.s && !r.s.none && harianRank(r.s) < 100).slice(0, 8).map((r) => `<li><span class="todo__dot"></span><a class="todo__name" href="#/laporan/p/${esc(r.p.id)}">${lpName(r.p.nama)}</a><span class="todo__cat mono">${r.s.today && !dayDone(r.s.today) ? "hari ini belum" : ""}${r.s.today && !dayDone(r.s.today) && r.s.late.length ? " · " : ""}${r.s.late.length ? `${r.s.late.length} terlambat` : ""}${r.ka ? ` · ${lpName(r.ka.nama)}` : ""}</span></li>`).join("") || `<li class="dim">-</li>`}</ul>
      </section>
    </div>
    ${dups.length ? `<p class="upr__note">${ICON.alert}<span><b>${dups.length} nama punya 2 folder di PESERTA:</b> ${dups.map((p) => lpName(p.nama)).join(", ")}. Situs memakai folder yang berisi Day; gabungkan / hapus folder dobel di Drive supaya upload tidak terpecah.</span></p>` : ""}
    <div class="dtool">
      <label class="field-search">${ICON.search}<span class="sr">Cari adek asuh</span><input class="input" id="day-q" type="search" placeholder="Cari adek asuh…" value="${esc(LP.st.dq || "")}" /></label>
      <select class="input lp-dayf" id="day-f" aria-label="Filter kakak asuh"><option value="">Semua KA</option><option value="-" ${f === "-" ? "selected" : ""}>Belum dibagi</option>${(LP.kas || []).map((k) => `<option value="${esc(k.id)}" ${f === k.id ? "selected" : ""}>${lpName(k.nama)}</option>`).join("")}</select>
      <button type="button" class="btn btn--sm" id="day-rescan" ${st?.running ? "disabled" : ""}>${ICON.refresh} Cek ulang</button>
      <button type="button" class="btn btn--sm" data-csv="harian">${ICON.download} CSV</button>
    </div>
    <div class="tbl-wrap"><table class="tbl tbl--sm">
      <thead><tr><th>Adek asuh</th><th>Kakak asuh</th><th>Hari ini${todayDay ? ` (${esc(pretty(todayDay.nama))})` : ""}</th><th>Terlambat</th><th class="td-num">Lengkap</th><th class="td-num">Foto</th><th class="td-num">Video</th><th></th></tr></thead>
      <tbody>${list.map(({ p, ka, s }) => `<tr>
        <td class="td-name"><a href="#/laporan/p/${esc(p.id)}">${lpName(p.nama)}</a></td>
        <td>${ka ? lpName(ka.nama) : `<span class="dim">-</span>`}</td>
        <td>${todayCell(s)}</td>
        <td>${!s || s.none || !s.total ? "" : !s.lateReady ? `<span class="dim">…</span>` : s.late.length ? `<span class="day-late">${s.late.map((d) => `Day ${pad2(d.n)}`).join(", ")}</span>` : `<span class="dim">-</span>`}</td>
        <td class="td-num">${s && !s.none && s.total && s.lateReady ? `${s.done}/${s.open}` : ""}</td>
        <td class="td-num">${s?.today?.loaded ? s.today.foto.length : ""}</td>
        <td class="td-num">${s?.today?.loaded ? s.today.video.length : ""}</td>
        <td class="td-act"><a class="btn btn--sm" href="#/laporan/p/${esc(p.id)}">Buka ${ICON.arrow}</a></td>
      </tr>`).join("")}</tbody>
    </table></div>
    ${st && !st.running && st.at ? `<p class="mono dim lp-foot">Diperiksa ${new Date(st.at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} · ${noFolder ? `${noFolder} adek asuh tidak punya folder di PESERTA (nama berbeda?)` : "semua adek asuh punya folder dokumentasi"}</p>` : ""}`;
  if (keepFocus) { const n = $("#day-q", res); n.focus(); if (caret != null) n.setSelectionRange(caret, caret); }
}

async function saveCfg(form) {
  const err = $("#day-cfg-err"), btn = form.querySelector("button");
  const v = (n) => Math.max(0, Math.floor(+form.elements[n].value || 0));
  const next = { minFoto: v("minFoto"), minVideo: v("minVideo"), minTotal: Math.max(1, v("minTotal")) };
  err.textContent = "";
  const token = await adminToken(); if (!token) return;
  btn.disabled = true;
  try {
    await lpApi("setCfg", { token, ...next });
    LP.cfg = next;
    $("#day-need").textContent = cfgNeed();
    toast("Syarat day lengkap disimpan", "ok");
    // Hitung ulang posisi day dengan syarat baru (memakai cache, hanya day yang belum dimuat yang dibaca).
    if (LP.scan && !LP.scan.running) LP.scan = null;
    dayScan(false); fillHarian(form.closest("#lp-body"));
  } catch (e2) { err.textContent = e2.message; }
  finally { btn.disabled = false; }
}

// ============================================================
// VIEW: router laporan
// ============================================================
function viewLaporan(r, token) {
  document.title = `Laporan · ${brand}`;
  const u = LP.user;
  if (r.sub === "ka" && r.ids[0]) return r.ids[1] === "day" ? lpViewKADay(r.ids[0], r.ids[2] || "", token) : lpViewKA(r.ids[0], token);
  if (r.sub === "p" && r.ids[0]) return lpViewPeserta(r.ids[0], token, r.ids[1] || "", r.ids[2] || "");
  if (!u) return lpViewPick(token);
  if (u.role === "ka") return lpViewKA(u.kaId, token);
  if (u.role === "peserta") return lpViewPeserta(u.pId, token);
  return lpViewAdmin(LP_TABS.some(([k]) => k === r.sub) ? r.sub : "ringkasan", token);
}

// ============================================================
// VIEW: pilih peran
// ============================================================
// Halaman masuk: hanya peran milik pintu ini (lihat PORTAL), tanpa pilihan peran lain.
function lpViewPick(token) {
  LP.dests.clear(); LP.lists.clear();
  const t = {
    peserta: ["Adek asuh", "Halo! <em>Siapa namamu?</em>", "Pilih namamu untuk upload dokumentasi harian dan video pose."],
    ka: ["Kakak asuh", "Masuk <em>kakak asuh</em>", "Pilih namamu untuk upload dokumentasi harian, footage MV, dan video pose adek asuh."],
    admin: ["Admin", "Masuk <em>admin</em>", "Monitoring semua KA &amp; adek asuh, QC pose, kelola hasil upload, pembagian KA, dan tambah adek asuh."],
  }[PORTAL];
  app.innerHTML = `
    <section class="dash lp lp-pick" data-portal="${PORTAL}">
      <header class="dash__head"><div>
        <span class="eyebrow mono"><span class="live"></span> ${t[0]}</span>
        <h1 class="dash__title lp__title">${t[1]}</h1>
      </div></header>
      <p class="lp-pick__lede">${t[2]}</p>
      <div id="lp-step"></div>
    </section>`;
  pickStep(PORTAL, $("#lp-step"), token);
}

async function pickStep(role, el, token) {
  if (role === "admin") {
    el.innerHTML = `<section class="panel lp-step">
      <h3 class="panel__title">Masuk admin</h3>
      ${UP_ON ? `<form class="lp-form" id="lp-admin-form">
        <input class="input" type="password" id="lp-pw" placeholder="Password admin" autocomplete="current-password" required />
        <button type="submit" class="btn btn--accent">Masuk ${ICON.arrow}</button>
      </form><p class="lp-err" id="lp-err" role="alert"></p>`
      : `<p class="dim">Login admin butuh Apps Script terpasang (UPLOAD_ENDPOINT di data.js masih kosong).</p>`}
    </section>`;
    const form = $("#lp-admin-form");
    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button"); btn.disabled = true;
      try { await adminLogin($("#lp-pw").value); goLaporan(); }
      catch (err) { $("#lp-err").textContent = err.message; btn.disabled = false; }
    });
    $("#lp-pw")?.focus();
    return;
  }
  el.innerHTML = `<section class="panel lp-step">${skel(1, 120)}</section>`;
  try { await lpLists(); } catch (err) { el.innerHTML = `<section class="panel">${errorHTML(err)}</section>`; wireRetry(() => pickStep(role, el, token)); return; }
  if (token !== routeToken) return;
  const isKa = role === "ka";
  const list = isKa ? LP.kas : LP.ps;
  const sub = (x) => isKa ? (members(x.id).length ? `${members(x.id).length} adek asuh` : "") : (x.kaId ? `Kak ${lpName(kaById(x.kaId).nama)}` : "");
  el.innerHTML = `<section class="panel lp-step">
    <h3 class="panel__title">${isKa ? "Kamu kakak asuh yang mana?" : "Cari namamu"}</h3>
    <p class="panel__sub">${list.length} ${isKa ? "kakak asuh" : "adek asuh"} terdaftar.${isKa ? "" : " Nama tidak ada? Hubungi admin."}</p>
    <label class="field-search lp-step__q">${ICON.search}<span class="sr">Cari nama</span><input class="input" id="lp-q" type="search" placeholder="Ketik namamu…" autocomplete="off" /></label>
    <ul class="lp-names" id="lp-names">${list.map((x) => `<li><button type="button" class="lp-name" data-id="${esc(x.id)}" data-n="${esc(keyName(pretty(x.nama)))}"><span class="lp-who__av">${esc(initials(x.nama))}</span><span class="lp-name__t">${lpName(x.nama)}${sub(x) ? `<span class="mono dim">${sub(x)}</span>` : ""}</span></button></li>`).join("")}</ul>
    <p class="dim" id="lp-none" hidden>Nama tidak ditemukan.</p>
  </section>`;
  const q = $("#lp-q", el);
  q.addEventListener("input", () => {
    const v = keyName(q.value);
    let n = 0;
    $$("[data-n]", el).forEach((b) => { const hide = !!v && !b.dataset.n.includes(v); b.parentElement.hidden = hide; if (!hide) n++; });
    $("#lp-none", el).hidden = n > 0;
  });
  $("#lp-names").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]"); if (!b) return;
    const x = list.find((y) => y.id === b.dataset.id);
    LP.user = isKa ? { role: "ka", kaId: x.id, kaNama: x.nama } : { role: "peserta", pId: x.id, pNama: x.nama };
    lpSaveUser();
    toast(`Masuk sebagai ${pretty(x.nama)}`, "ok");
    goLaporan();
  });
  q.focus({ preventScroll: true });
}

function openWhoSheet() {
  const u = LP.user;
  const home = u.role === "ka" ? "Halaman saya" : u.role === "peserta" ? "Beranda saya" : "Dashboard admin";
  const nm = u.role === "admin" ? "Admin" : pretty(u.role === "ka" ? u.kaNama : u.pNama);
  openSheet("Akun <em>kamu</em>", `
    <div class="lp-sheet">
      <p class="dim">Masuk sebagai <b>${esc(nm)}</b> (${u.role === "admin" ? "admin" : u.role === "ka" ? "kakak asuh" : "adek asuh"}). Tersimpan di perangkat ini.</p>
      <div class="lp-sheet__row">
        <a class="btn btn--sm" href="#/">${ICON.home} ${home}</a>
        <button type="button" class="btn btn--sm" id="lp-reload2">${ICON.refresh} Muat ulang data</button>
        <button type="button" class="btn btn--sm btn--danger" id="lp-out">${u.role === "admin" ? "Keluar" : "Keluar / ganti nama"}</button>
      </div>
    </div>`, (el) => {
    $("#lp-out", el).addEventListener("click", () => { LP.user = null; lpSaveUser(); el._close(); goLaporan(); });
    $("#lp-reload2", el).addEventListener("click", () => { el._close(); lpReset(); lpRerender(); toast("Memuat ulang dari Drive…"); });
  });
}

// ============================================================
// Admin: login, QC, hapus, folder
// ============================================================
async function lpApi(action, data = {}) {
  if (!UP_ON) throw new Error("Apps Script belum terpasang (UPLOAD_ENDPOINT di data.js kosong).");
  let res;
  try {
    res = await fetch(UPLOAD_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, ...data }) });
  } catch { throw new Error("Tidak bisa menghubungi server. Cek koneksi internet."); }
  const d = await res.json().catch(() => null);
  if (!d) throw new Error("Server tidak merespons dengan benar.");
  if (!d.ok) {
    if (/sesi admin habis/i.test(d.error || "") && isAdmin()) { LP.user.exp = 0; lpSaveUser(); }
    throw new Error(d.error || "Server menolak.");
  }
  return d;
}

async function adminLogin(pw) {
  const d = await lpApi("login", { password: pw });
  LP.user = { role: "admin", token: d.token, exp: d.exp }; lpSaveUser();
  toast("Masuk sebagai admin", "ok");
  return d.token;
}

// Token admin yang masih berlaku; habis → minta password lagi.
function adminToken() {
  const u = LP.user;
  if (u?.role === "admin" && u.exp > Date.now() + 60000) return Promise.resolve(u.token);
  return new Promise((resolve) => {
    let got = null;
    openSheet("Masuk <em>admin</em>", `
      <form class="lp-form" id="lp-relogin">
        <p class="dim">Sesi admin habis atau belum masuk. Masukkan password admin.</p>
        <input class="input" type="password" id="lp-pw2" placeholder="Password admin" autocomplete="current-password" required />
        <button type="submit" class="btn btn--accent">Masuk ${ICON.arrow}</button>
        <p class="lp-err" id="lp-err2" role="alert"></p>
      </form>`, (el) => {
      const close0 = el._close;
      el._close = () => { close0(); resolve(got); };
      $("#lp-relogin", el).addEventListener("submit", async (e) => {
        e.preventDefault();
        try { got = await adminLogin($("#lp-pw2", el).value); el._close(); }
        catch (err) { $("#lp-err2", el).textContent = err.message; }
      });
      setTimeout(() => $("#lp-pw2", el)?.focus(), 50);
    });
  });
}

async function lpQc(f, status) {
  const token = await adminToken(); if (!token) return;
  const prev = f.qc;
  f.qc = status; LP.repaint?.();
  try {
    await lpApi("qc", { token, fileId: f.id, status });
    toast(status === "lolos" ? "Ditandai lolos" : status === "tolak" ? "Ditandai ditolak" : "Status QC dikosongkan", "ok", null, 1600);
  } catch (err) { f.qc = prev; LP.repaint?.(); toast(err.message, "err", null, 5000); }
}
const qcSide = {
  html: (f) => `${qcPill(f)}
    <button type="button" class="qbtn qbtn--ok ${f.qc === "lolos" ? "is-on" : ""}" data-qc="lolos" title="Lolos" aria-label="Tandai lolos">${ICON.check}</button>
    <button type="button" class="qbtn qbtn--no ${f.qc === "tolak" ? "is-on" : ""}" data-qc="tolak" title="Tolak" aria-label="Tandai ditolak">${ICON.close}</button>`,
  click: async (e, f, rerender) => {
    const b = e.target.closest("[data-qc]"); if (!b) return;
    await lpQc(f, f.qc === b.dataset.qc ? "" : b.dataset.qc);
    rerender();
  },
};

// Siapa boleh hapus: admin semua file; KA & adek asuh file yang BELUM lolos QC
// (dicek ulang di Apps Script). File masuk Sampah Drive, bisa dipulihkan 30 hari.
const canDel = (f) => UP_ON && (isAdmin() || (!!LP.user && f.qc !== "lolos"));
async function lpTrash(f) {
  if (!confirm(`Hapus "${f.nama}"?\nFile dipindah ke Sampah Drive (admin bisa memulihkan dalam 30 hari).`)) return false;
  let token = "";
  if (isAdmin()) { token = await adminToken(); if (!token) return false; }
  try {
    await lpApi("trash", { token, fileId: f.id });
    const out = (l) => l.filter((x) => x.id !== f.id);
    for (const d of LP.pData.values()) { d.ajar = out(d.ajar); d.pose = out(d.pose); }
    for (const [k, l] of LP.mvData) LP.mvData.set(k, out(l));
    for (const r of LP.docs.values()) for (const d of r.days || []) { d.foto = out(d.foto); d.video = out(d.video); }
    for (const [k, items] of childData) if (items.some((x) => x.id === f.id)) forgetChildren(k);
    if ($(".lp")) LP.repaint?.();
    toast("File dihapus (masuk Sampah Drive)", "ok");
    return true;
  } catch (err) { toast(err.message, "err", null, 6000); return false; }
}
// Tombol di lightbox: QC (admin, video pose) + hapus.
const lbSide = (qc) => ({
  html: (f) => `${qc ? qcSide.html(f) : ""}${canDel(f) ? `<button type="button" class="qbtn qbtn--del" data-del title="Hapus file" aria-label="Hapus file ini">${ICON.trash}</button>` : ""}`,
  click: async (e, f, rerender) => {
    if (e.target.closest("[data-del]")) { if (await lpTrash(f)) $(".lb")?._close?.(); return; }
    if (qc) return qcSide.click(e, f, rerender);
  },
});

// Lengkapi subfolder MENGARAHKAN POSE / BERPOSE yang belum ada.
async function fixPeserta(pId, btn) {
  const p = pById(pId); if (!p) return;
  const token = await adminToken(); if (!token) return;
  btn.disabled = true;
  try {
    await lpApi("addPeserta", { token, names: [p.nama], days: DAY_COUNT });
    forgetChildren(p.id); LP.pReq.delete(p.id);
    toast("Subfolder dilengkapi", "ok"); lpRerender();
  } catch (err) { toast(err.message, "err", null, 5000); btn.disabled = false; }
}

async function ensureMv(kaId, btn) {
  btn.disabled = true;
  try {
    const d = await lpApi("ensureMv", { kaId });
    const ka = kaById(kaId);
    forgetChildren(MV_ID); if (ka?.mvId) forgetChildren(ka.mvId); if (d.clipId) forgetChildren(d.clipId);
    LP.kas = null; LP.mvReq.delete(kaId); LP.mvData.delete(kaId);
    toast(d.moved ? `Folder HASIL CLIP siap · ${d.moved} file dipindah ke sana` : "Folder HASIL CLIP siap", "ok"); lpRerender();
  } catch (err) { toast(err.message, "err", null, 5000); btn.disabled = false; }
}

function openAddKA() {
  if (!UP_ON) return toast("Butuh Apps Script terpasang untuk membuat folder.", "err");
  openSheet(`Tambah <em>kakak asuh</em>`, `<form class="lp-form" id="lp-addk">
      <p class="dim">Membuat folder <b>KAKAK PEMBIMBING/&lt;nama&gt;</b> dan <b>VIDEO CLIP/&lt;nama&gt;</b>. Nama yang sudah ada dilewati.</p>
      <textarea class="input lp-ta" id="lp-addk-ta" rows="6" placeholder="Satu nama per baris" required></textarea>
      <button type="submit" class="btn btn--accent">Tambahkan ${ICON.arrow}</button>
      <p class="lp-err" id="lp-addk-err" role="alert"></p>
    </form>`, (el) => {
    $("#lp-addk", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector("button[type=submit]"); btn.disabled = true;
      try {
        const token = await adminToken(); if (!token) { btn.disabled = false; return; }
        const list = [...new Set($("#lp-addk-ta", el).value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean))];
        const d = await lpApi("addKA", { token, names: list });
        forgetChildren(KA_ID); forgetChildren(MV_ID); LP.kas = null;
        el._close();
        toast(`${d.items.filter((x) => x.created).length} KA ditambahkan`, "ok");
        lpRerender();
      } catch (err) { $("#lp-addk-err", el).textContent = err.message; btn.disabled = false; }
    });
    setTimeout(() => $("#lp-addk-ta", el)?.focus(), 50);
  });
}

// Admin: tambah adek asuh → POSE/<nama>/{MENGARAHKAN POSE, BERPOSE} + PESERTA/<nama>/Day 01…/{FOTO, VIDEO}.
// Nama yang sudah ada tidak digandakan: foldernya hanya dilengkapi.
function openAddPeserta() {
  if (!UP_ON) return toast("Butuh Apps Script terpasang untuk membuat folder.", "err");
  const kas = LP.kas || [];
  openSheet(`Tambah <em>adek asuh</em>`, `<form class="lp-form" id="lp-addp">
      <p class="dim">Membuat folder <b>POSE/&lt;nama&gt;</b> (Mengarahkan pose &amp; Berpose) dan <b>PESERTA/&lt;nama&gt;</b> berisi Day 01–Day ${pad2(DAY_COUNT)} (FOTO &amp; VIDEO). Nama yang sudah terdaftar hanya dilengkapi foldernya.</p>
      <label class="lp-lbl"><span class="mono dim">Nama adek asuh (satu per baris)</span>
        <textarea class="input lp-ta" id="lp-addp-ta" rows="6" placeholder="Budi Santoso&#10;Sari Dewi" required></textarea></label>
      <label class="lp-lbl"><span class="mono dim">Kakak asuh (opsional)</span>
        <select class="input" id="lp-addp-ka"><option value="">Belum dibagi</option>${kas.map((k) => `<option value="${esc(k.nama)}">${lpName(k.nama)}</option>`).join("")}</select></label>
      <p class="mono dim" id="lp-addp-info"></p>
      <button type="submit" class="btn btn--accent">Tambahkan ${ICON.arrow}</button>
      <p class="lp-err" id="lp-addp-err" role="alert"></p>
    </form>`, (el) => {
    const ta = $("#lp-addp-ta", el), info = $("#lp-addp-info", el);
    const parse = () => {
      const seen = new Set(), out = [];
      ta.value.split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).forEach((n) => {
        const k = keyName(n); if (!k || seen.has(k)) return; seen.add(k);
        const have = (LP.ps || []).find((p) => keyName(p.nama) === k);
        out.push({ nama: have ? have.nama : n, have });
      });
      return out;
    };
    ta.addEventListener("input", () => {
      const l = parse(), old = l.filter((x) => x.have).length;
      info.textContent = l.length ? `${l.length} nama · ${l.length - old} baru${old ? ` · ${old} sudah ada (dilengkapi)` : ""}` : "";
    });
    $("#lp-addp", el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector("button[type=submit]"), err = $("#lp-addp-err", el);
      const list = parse(); if (!list.length) return;
      if (list.length > 60) { err.textContent = "Maksimal 60 nama sekali tambah."; return; }
      btn.disabled = true; err.textContent = "";
      const token = await adminToken(); if (!token) { btn.disabled = false; return; }
      const ka = $("#lp-addp-ka", el).value;
      let made = 0, done = 0;
      try {
        // 3 nama per panggilan: membuat ±37 folder per orang di Drive butuh waktu.
        for (let i = 0; i < list.length; i += 3) {
          const part = list.slice(i, i + 3);
          info.textContent = `Membuat folder ${done + 1}–${done + part.length} dari ${list.length}… (jangan tutup)`;
          const d = await lpApi("addPeserta", { token, names: part.map((x) => x.nama), ka, days: DAY_COUNT });
          made += d.items.filter((x) => x.created).length; done += part.length;
        }
        list.forEach((x) => { if (x.have) { forgetChildren(x.have.id); LP.pReq.delete(x.have.id); LP.pData.delete(x.have.id); LP.docs.delete(x.have.id); if (x.have.docId) forgetChildren(x.have.docId); } });
        forgetChildren(POSE_ID); forgetChildren(PESERTA_ID); LP.kas = LP.ps = null;
        el._close();
        toast(`${made} adek asuh baru ditambahkan${done - made ? ` · ${done - made} dilengkapi` : ""}`, "ok");
        lpRerender();
      } catch (e2) {
        err.textContent = `${e2.message}${done ? ` (${done} nama pertama sudah dibuat)` : ""}`;
        info.textContent = ""; btn.disabled = false;
        if (done) { forgetChildren(POSE_ID); forgetChildren(PESERTA_ID); LP.kas = LP.ps = null; }
      }
    });
    setTimeout(() => ta.focus(), 50);
  });
}

// ============================================================
// VIEW: satu adek asuh
// ============================================================
async function lpViewPeserta(pId, token, part = "", sub = "") {
  const u = LP.user;
  const own = u?.role === "peserta" && u.pId === pId;
  const nm0 = names.get(pId) || "…";
  const body = lpShell({
    eyebrow: part === "day" ? "Dokumentasi harian" : part === "pose" ? "Pose · mengarahkan &amp; berpose" : own ? "Beranda kamu" : "Adek asuh",
    title: part ? esc(pretty(names.get(sub) || (part === "pose" ? "Pose" : "…"))) : own ? `Hai, <em>${esc(firstName(nm0))}</em>!` : esc(pretty(nm0)),
    crumbs: !own || part ? crumbsHTML([["", "…"]]) : "",
  });
  body.innerHTML = skel(3);
  let p;
  try {
    await lpLists();
    p = pById(pId);
    if (!p) throw new Error("Adek asuh tidak ditemukan di folder POSE. Mungkin foldernya diganti nama atau dihapus.");
    if (token !== routeToken) return;
    if (lpGate({ view: "laporan", sub: "p", ids: [pId] })) { location.replace("#/"); return; }   // bukan adek asuh KA ini
    if (LP.pData.has(pId)) paint();
    await lpLoadP(p);
  } catch (err) {
    if (token !== routeToken) return;
    body.innerHTML = errorHTML(err) + (own ? `<p class="dim" style="text-align:center">Salah pilih nama? <button type="button" class="btn btn--sm btn--ghost" id="lp-out2">Ganti peran</button></p>` : "");
    wireRetry(() => { lpReset(); lpRerender(); });
    $("#lp-out2")?.addEventListener("click", () => { LP.user = null; lpSaveUser(); goLaporan(); });
    return;
  }
  if (token !== routeToken) return;
  if (own && u.pNama !== p.nama) { u.pNama = p.nama; lpSaveUser(); }
  LP.repaint = paint;
  paint();
  lpLoadDocs(p, "all").catch(() => {}).then(() => { if (token === routeToken) paint(); });

  function paint() {
    LP.lists.clear(); LP.dests.clear();
    const ka = kaById(p.kaId);
    // Adek asuh ini, kakak asuh mana pun, dan admin boleh upload berpose & mengarahkan.
    const canUp = own || u?.role === "ka" || isAdmin();
    const canPose = canUp, canAjar = canUp;
    const d = pd(p), s = pStats(d);
    const need = s.next ? s.next - s.lolos : 0;
    const base = `#/laporan/p/${p.id}`, home = own ? "#/" : base;
    const partLbl = part === "pose" ? "Pose" : part === "day" ? pretty(names.get(sub) || "Day") : "";
    document.title = `${partLbl ? partLbl + " · " : ""}${pretty(p.nama)} · Laporan`;
    $(".lp__title").innerHTML = partLbl ? esc(partLbl) : own ? `Hai, <em>${esc(firstName(p.nama))}</em>!` : lpName(p.nama);
    const trail = [...(ka && !own ? [[`#/laporan/ka/${ka.id}`, `Kak ${lpName(ka.nama)}`]] : []), ...(own ? [] : [[base, lpName(p.nama)]]), ...(partLbl ? [["", esc(partLbl)]] : [])];
    if ($(".lp__crumbs") && trail.length) $(".lp__crumbs").innerHTML = crumbsHTML(trail);
    if (!part) { body.innerHTML = hubHTML(p, { own, canUp, s, base }); return; }
    if (part === "day") { body.innerHTML = dayPageHTML(p, sub, canUp, base, home); return; }
    const ajarList = regList("ajar", byNewest(d.ajar));
    const poseList = regList("pose", byNewest(d.pose));
    body.innerHTML = `
      <a class="lp-back" href="${home}">${ICON.back} Kembali</a>
      <p class="lp-ka mono">${ka ? `Kakak asuh: <a href="#/laporan/ka/${esc(ka.id)}">${lpName(ka.nama)}</a>` : `<span class="lp-miss">${ICON.alert} Belum dibagi ke kakak asuh${isAdmin() ? ` · <a href="#/laporan/pembagian">atur pembagian</a>` : " — hubungi admin"}</span>`}</p>
      <section class="lp-hero">
        <div class="lp-hero__num"><span class="lp-big">${s.lolos}</span><span class="mono dim">pose lolos QC · dari ${s.pairs} terkumpul</span></div>
        <div class="lp-hero__lvl">${levelPill(s)}<span class="dim">${s.next ? `Butuh <b>${need}</b> pose lolos lagi untuk ${s.next} pose.` : `Target tertinggi (${TIER_MAX}) tercapai!`}</span></div>
        ${tierTrack(s, true)}
        <p class="tier__legend mono dim"><span><i class="tier__sw tier__sw--ok"></i>Lolos QC</span><span><i class="tier__sw"></i>Terkumpul (pasangan mengarahkan + berpose)</span></p>
      </section>
      <div class="kpis">
        ${kpi(s.ajar, "Video mengarahkan")}${kpi(s.pose, "Video berpose")}${kpi(s.pairs, "Pose terkumpul")}${kpi(s.lolos, "Lolos QC", true)}${kpi(s.wait, "Menunggu QC")}
      </div>
      <div class="lp-actions">
        ${canPose ? upBtn(destPose(p), "Upload video berpose", "btn btn--accent") : ""}
        ${canAjar ? upBtn(destAjar(p), "Upload video mengarahkan", "btn btn--accent") : ""}
        ${isAdmin() && s.missing && UP_ON ? `<button type="button" class="btn btn--sm" data-fix-p="${esc(p.id)}">${ICON.plus} Lengkapi subfolder</button>` : ""}
        ${!canUp ? `<span class="dim">Masuk sebagai adek asuh atau kakak asuh untuk upload.</span>` : ""}
      </div>
      ${s.other ? `<p class="upr__note">${ICON.alert}<span>${s.other} file tidak dihitung (bukan video, atau di luar folder ${esc(SUB_AJAR)} / ${esc(SUB_POSE)}).</span></p>` : ""}
      ${s.tolak ? `<p class="upr__note">${ICON.alert}<span>${s.tolak} video ditolak QC. Upload ulang video penggantinya.</span></p>` : ""}
      <div class="lp-cols">
        <section>
          <h2 class="lp-h2">Mengarahkan pose <span class="mono dim">${d.ajar.length}${ka ? ` · oleh Kak ${lpName(ka.nama)}` : ""}</span></h2>
          ${d.ajar.length ? `<div class="media lp-media">${ajarList.map((f, k) => lpCard(f, k, "ajar")).join("")}</div>` : `<p class="dim lp-empty">Belum ada video mengarahkan pose.</p>`}
        </section>
        <section>
          <h2 class="lp-h2">Berpose <span class="mono dim">${d.pose.length}</span></h2>
          ${d.pose.length ? `<div class="media lp-media">${poseList.map((f, k) => lpCard(f, k, "pose")).join("")}</div>` : `<p class="dim lp-empty">Belum ada video berpose.${canPose ? " Ayo upload!" : ""}</p>`}
        </section>
      </div>
      <div class="lp-sec">${timelineHTML(eventsOfP(p), ["ajar", "pose"])}</div>`;
  }
}

// ============================================================
// VIEW: satu kakak asuh
// ============================================================
async function lpViewKA(kaId, token) {
  const u = LP.user;
  const own = u?.role === "ka" && u.kaId === kaId;
  const body = lpShell({
    eyebrow: own ? "Halaman kakak asuh" : "Kakak asuh",
    title: `Kak <em>${lpName(names.get(kaId) || "…")}</em>`,
    crumbs: own ? "" : crumbsHTML([["", `Kak ${lpName(names.get(kaId) || "…")}`]]),
  });
  body.innerHTML = skel(3);
  let ka;
  try {
    await lpLists();
    ka = kaById(kaId);
    if (!ka) throw new Error("Kakak asuh tidak ditemukan di folder Kakak Pembimbing. Mungkin foldernya diganti nama atau dihapus.");
    if (token !== routeToken) return;
    const ms = members(ka.id);
    if (ms.every((p) => LP.pData.has(p.id)) && LP.mvData.has(ka.id)) paint();
    let done = 0;
    progress(0, ms.length + 1);
    await Promise.all([
      pool(ms, 4, async (p) => { try { await lpLoadP(p); } catch {} if (token === routeToken) progress(++done, ms.length + 1); }),
      lpLoadMv(ka).catch(() => {}).then(() => { if (token === routeToken) progress(++done, ms.length + 1); }),
    ]);
  } catch (err) {
    if (token !== routeToken) return;
    body.innerHTML = errorHTML(err);
    wireRetry(() => { lpReset(); lpRerender(); });
    return;
  }
  if (token !== routeToken) return;
  progress(0, 0);
  LP.repaint = paint;
  paint();
  // Dokumentasi harian KA sendiri (semua day), lalu status day aktif tiap adek asuh (antrian latar).
  lpLoadDocs(ka, "all").catch(() => {}).then(() => { if (token === routeToken) paint(); });
  Promise.all(members(ka.id).map((p) => lpLoadDocs(p, "open").catch(() => {})))
    .then(() => { if (token === routeToken) paint(); });

  function paint() {
    LP.lists.clear(); LP.dests.clear();
    if (own && u.kaNama !== ka.nama) { u.kaNama = ka.nama; lpSaveUser(); }
    document.title = `${pretty(ka.nama)} · Laporan`;
    $(".lp__title").innerHTML = `Kak <em>${lpName(ka.nama)}</em>`;
    if (!own) $(".lp__crumbs").innerHTML = crumbsHTML([["", `Kak ${lpName(ka.nama)}`]]);
    const s = kaStats(ka);
    const canUp = own || isAdmin();
    const base = `#/laporan/ka/${ka.id}`;
    const pqFocus = document.activeElement?.id === "lp-pq" ? document.activeElement.selectionStart : -1;
    const mvAll = LP.mvData.get(ka.id) || [];
    const loose = mvAll.filter((f) => f.loose).length;
    const mvList = regList("mv", byNewest(mvAll));
    const st = LP.st;
    const ms = members(ka.id);
    const rows = ms.map((p) => ({ p, d: pd(p), s: pStats(pd(p)) })).filter((r) => !st.below || r.s.level === 0);
    body.innerHTML = `
      ${own ? `<p class="hub-lede">Kerjakan <b>tugas paling atas</b> dulu: dokumentasi harian kamu, lalu footage MV &amp; video pose adek asuh.</p>` : ""}
      ${todoHTML(ka, { own, canUp, base })}
      <h2 class="hub-h">Dokumentasi harian${own ? " kamu" : ""}</h2>
      <div class="hub-grid lp-kadays">${[...dayTiles(ka, base), camTile()].join("")}</div>
      <div class="kpis">
        ${kpi(s.peserta, "Adek asuh")}
        ${kpi(`${s.reach}<small>/${s.peserta}</small>`, `Capai ≥${POSE_TIERS[0]} pose`, true)}
        ${kpi(s.lolos, "Pose lolos QC")}
        ${kpi(`${s.mv}<small>/${MV_MIN}</small>`, "Footage MV")}
        ${kpi(s.wait, "Menunggu QC")}
      </div>
      <div class="panels">
        <section class="panel">
          <div class="lp-ph"><div><h3 class="panel__title">Footage MV</h3><p class="panel__sub">Minimal ${MV_MIN} video per kakak asuh.</p></div>${mvPill(s.mv)}</div>
          <p class="lp-mvnum"><span class="lp-big">${s.mv}</span><span class="mono dim">/ ${MV_MIN} video</span></p>
          ${mvBar(s.mv)}
          <div class="lp-actions">
            ${canUp ? (ka.clipId ? upBtn(destMv(ka), "Upload footage MV") : UP_ON ? `<button type="button" class="btn btn--sm btn--accent" data-ensure-mv="${esc(ka.id)}">${ICON.plus} Siapkan folder HASIL CLIP</button>` : `<span class="dim">Folder VIDEO CLIP/${lpName(ka.nama)}/HASIL CLIP belum ada.</span>`) : ""}
            ${mvList.length ? `<button type="button" class="btn btn--sm btn--ghost" data-lp-open="mv" data-k="0">Lihat semua (${mvList.length}) ${ICON.arrow}</button>` : ""}
          </div>
          ${ka.clipId ? `<p class="dim lp-small">Masuk ke folder <b>VIDEO CLIP / ${lpName(ka.nama)} / HASIL CLIP</b>.</p>` : ""}
          ${loose ? `<p class="upr__note">${ICON.alert}<span>${loose} file ada di luar folder HASIL CLIP (upload lama). Tetap dihitung.${UP_ON && canUp ? ` <button type="button" class="btn btn--sm" data-ensure-mv="${esc(ka.id)}">Pindahkan ke HASIL CLIP</button>` : ""}</span></p>` : ""}
          ${mvList.length ? `<div class="lp-strip">${mvList.slice(0, 8).map((f, k) => `<button type="button" class="lp-th" data-lp-open="mv" data-k="${k}" aria-label="Lihat ${esc(f.nama)}">${f.thumb ? `<img src="${esc(thumbAt(f.thumb, 200))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : (f.kind === "video" ? ICON.play : ICON.file)}</button>`).join("")}${mvList.length > 8 ? `<span class="mono dim">+${mvList.length - 8}</span>` : ""}</div>` : ""}
          ${mvAll.length > s.mv ? `<p class="dim lp-small">${mvAll.length - s.mv} file lain (mis. lagu / foto) tidak dihitung sebagai footage.</p>` : ""}
        </section>
        ${timelineHTML(eventsOfKA(ka), ["ajar", "pose", "mv"])}
      </div>
      <div class="lp-sec">
        <div class="lp-ph">
          <h2 class="lp-h2">Adek asuh <span class="mono dim">${ms.length}</span></h2>
          <div class="lp-ph__act">
            ${ms.length ? `<button type="button" class="chip ${st.below ? "is-on" : ""}" id="lp-below" aria-pressed="${st.below}">Belum ${POSE_TIERS[0]} pose</button>` : ""}
            ${isAdmin() ? `<a class="btn btn--sm" href="#/laporan/pembagian">Atur pembagian ${ICON.arrow}</a>` : ""}
          </div>
        </div>
        ${rows.length ? `<div class="lp-pcards">${rows.map(({ p, d, s: x }) => `
          <article class="lp-pc">
            <div class="lp-pc__top">
              <a class="lp-pc__name" href="#/laporan/p/${esc(p.id)}"><span class="lp-who__av">${esc(initials(p.nama))}</span><span>${lpName(p.nama)}</span></a>
              ${levelPill(x)}
            </div>
            ${poseProg(x)}
            <dl class="lp-stats">
              <div><dt>Video mengarahkan</dt><dd>${x.ajar}</dd></div>
              <div><dt>Video berpose</dt><dd>${x.pose}</dd></div>
              <div><dt>Antre QC</dt><dd>${x.wait}</dd></div>
            </dl>
            <div class="lp-dayline">${dayLine(p)}</div>
            ${x.missing ? `<p class="lp-miss dim">${ICON.alert} Subfolder ${!d.ajarId ? esc(SUB_AJAR) : esc(SUB_POSE)} belum ada${isAdmin() && UP_ON ? ` <button type="button" class="btn btn--sm btn--ghost" data-fix-p="${esc(p.id)}">Lengkapi</button>` : " (hubungi admin)"}</p>` : ""}
            <div class="lp-pc__act">
              ${canUp ? upBtn(destAjar(p), "Upload mengarahkan") + upBtn(destPose(p), "Upload berpose", "btn btn--sm") : ""}
              <a class="btn btn--sm btn--ghost" href="#/laporan/p/${esc(p.id)}">Detail ${ICON.arrow}</a>
            </div>
          </article>`).join("")}</div>`
        : ms.length ? `<p class="dim lp-empty">Semua adek asuh sudah mencapai ${POSE_TIERS[0]} pose. Mantap.</p>`
        : emptyHTML("Belum ada adek asuh.", isAdmin() ? "Bagi adek asuh ke KA ini di tab Pembagian KA." : "Admin belum membagi adek asuh ke kakak asuh ini. Kamu tetap bisa upload lewat pencarian di bawah.",
          isAdmin() ? `<a class="btn btn--accent" href="#/laporan/pembagian">Atur pembagian ${ICON.arrow}</a>` : "")}
      </div>
      ${canUp ? `<section class="lp-sec">
        <h2 class="lp-h2">Cari adek asuh lain</h2>
        <p class="dim lp-small">Upload video mengarahkan atau berpose untuk adek asuh mana pun.</p>
        <label class="field-search lp-pfind">${ICON.search}<span class="sr">Cari adek asuh</span><input class="input" id="lp-pq" type="search" placeholder="Ketik nama adek asuh…" autocomplete="off" value="${esc(st.pq || "")}" /></label>
        <div class="lp-plist" id="lp-plist"></div>
      </section>` : ""}`;
    $("#lp-below")?.addEventListener("click", () => { st.below = !st.below; paint(); });
    const pq = $("#lp-pq"), pl = $("#lp-plist");
    const fillP = () => {
      const q = keyName(st.pq || "");
      if (!q) { pl.innerHTML = `<p class="dim lp-small">${(LP.ps || []).length} adek asuh. Ketik minimal 2 huruf.</p>`; return; }
      const hit = (LP.ps || []).filter((p) => keyName(p.nama).includes(q));
      pl.innerHTML = hit.length ? hit.slice(0, 30).map((p) => { const k = kaById(p.kaId);
        return `<a class="lp-prow" href="#/laporan/p/${esc(p.id)}/pose"><span class="lp-who__av">${esc(initials(p.nama))}</span><span class="lp-prow__n">${lpName(p.nama)}<small class="mono dim">${k ? `Kak ${lpName(k.nama)}` : "Belum dibagi"}</small></span>${ICON.arrow}</a>`; }).join("")
          + (hit.length > 30 ? `<p class="dim lp-small">+${hit.length - 30} lagi, perjelas namanya.</p>` : "")
        : `<p class="dim lp-small">Tidak ada adek asuh bernama “${esc(st.pq)}”.</p>`;
    };
    if (pq) {
      fillP();
      if (pqFocus >= 0) { pq.focus({ preventScroll: true }); pq.setSelectionRange(pqFocus, pqFocus); }
      pq.addEventListener("input", () => { st.pq = pq.value; if (keyName(st.pq).length >= 2 || !st.pq) fillP(); });
    }
  }
}

// Satu Day dokumentasi harian KA: #/laporan/ka/<id>/day/<dayId>
async function lpViewKADay(kaId, dayId, token) {
  const u = LP.user;
  const own = u?.role === "ka" && u.kaId === kaId;
  const body = lpShell({ eyebrow: "Dokumentasi harian", title: esc(pretty(names.get(dayId) || "Day")), crumbs: crumbsHTML([["", "…"]]) });
  body.innerHTML = skel(3);
  let ka;
  try {
    await lpLists();
    ka = kaById(kaId);
    if (!ka) throw new Error("Kakak asuh tidak ditemukan di folder Kakak Pembimbing.");
    if (token !== routeToken) return;
    if (LP.docs.has(ka.id)) paint();
    await lpLoadDocs(ka, "all");
  } catch (err) {
    if (token !== routeToken) return;
    body.innerHTML = errorHTML(err); wireRetry(() => { lpReset(); lpRerender(); });
    return;
  }
  if (token !== routeToken) return;
  LP.repaint = paint;
  paint();
  function paint() {
    LP.lists.clear(); LP.dests.clear();
    const base = `#/laporan/ka/${ka.id}`, home = own ? "#/" : base;
    const d = docStats(ka)?.days.find((x) => x.id === dayId);
    const lbl = d ? pretty(d.nama) : "Day";
    document.title = `${lbl} · ${pretty(ka.nama)} · Laporan`;
    $(".lp__title").innerHTML = esc(lbl);
    $(".lp__crumbs").innerHTML = crumbsHTML([...(own ? [] : [[base, `Kak ${lpName(ka.nama)}`]]), ["", esc(lbl)]]);
    body.innerHTML = dayPageHTML(ka, dayId, own || isAdmin(), base, home);
  }
}

// ============================================================
// VIEW: admin
// ============================================================
async function lpViewAdmin(tab, token) {
  const tabs = `<nav class="dtabs" aria-label="Tab laporan">${LP_TABS.map(([k, l]) =>
    `<a class="dtab ${tab === k ? "is-on" : ""}" href="#/laporan/${k}" ${tab === k ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
  const title = { qc: "Laporan <em>QC.</em>", pembagian: "Pembagian <em>KA.</em>", harian: "Dokumentasi <em>harian.</em>" }[tab] || "Laporan <em>konten.</em>";
  const body = lpShell({ eyebrow: "Dashboard admin", title, tabs });
  // Di HP tab bisa digeser: pastikan tab aktif terlihat.
  const bar = $(".dtabs"), on = $(".dtab.is-on");
  if (bar && on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2;
  if (UP_ON) $(".dash__ctrl").insertAdjacentHTML("afterbegin", `<button type="button" class="btn btn--sm btn--accent" data-add-p>${ICON.plus} Tambah adek asuh</button><button type="button" class="btn btn--sm" data-add-ka>${ICON.plus} Tambah KA</button>`);
  if (!(LP.user.exp > Date.now())) {
    body.insertAdjacentHTML("beforebegin", `<p class="upr__note">${ICON.alert}<span>Sesi admin habis. Data tetap bisa dilihat; QC, hapus &amp; pembagian akan meminta password lagi.</span></p>`);
  }
  const paint = () => paintAdmin(tab, body);
  try {
    if (tab === "pembagian" || tab === "harian") {
      // Pembagian & harian hanya butuh daftar KA & adek asuh (cepat).
      if (!LP.ps) body.innerHTML = skel(2);
      await Promise.all([lpLists(), lpCfg()]);
    } else {
      if (allLoaded()) paint(); else body.innerHTML = skel(4);
      await lpLoadAll((done, total) => { if (token === routeToken) progress(done, total); });
    }
  } catch (err) {
    if (token !== routeToken) return;
    body.innerHTML = errorHTML(err);
    wireRetry(() => { lpReset(); lpRerender(); });
    return;
  }
  if (token !== routeToken) return;
  progress(0, 0);
  LP.repaint = paint;
  paint();
}

const allRows = () => (LP.ps || []).map((p) => ({ p, ka: kaById(p.kaId), s: pStats(pd(p)) }));

function paintAdmin(tab, body) {
  LP.lists.clear(); LP.dests.clear();
  if (tab === "pembagian") return paintPembagian(body);
  if (tab === "per-ka") return paintPerKA(body);
  if (tab === "per-peserta") return paintPerPeserta(body);
  if (tab === "qc") return paintQC(body);
  if (tab === "timeline") return paintTimeline(body);
  if (tab === "harian") return paintHarian(body);
  return paintSummary(body);
}

function paintSummary(body) {
  const kas = LP.kas || [];
  const rows = allRows();
  const T = { lolos: 0, reach: 0, wait: 0, mvOk: 0, noKa: rows.filter((r) => !r.ka).length };
  rows.forEach((r) => { T.lolos += r.s.lolos; T.wait += r.s.wait; if (r.s.level) T.reach++; });
  const ks = kas.map((ka) => ({ ka, s: kaStats(ka) }));
  ks.forEach((k) => { if (k.s.mvOk) T.mvOk++; });
  const pct = rows.length ? Math.round((T.reach / rows.length) * 100) : 0;
  const dist = [["Belum " + POSE_TIERS[0], rows.filter((r) => !r.s.level).length],
    ...POSE_TIERS.map((t, i) => [`Level ${i + 1} · ≥${t}`, rows.filter((r) => r.s.level === i + 1).length])];
  const maxD = Math.max(1, ...dist.map((x) => x[1]));
  const behind = rows.filter((r) => !r.s.level).sort((a, b) => a.s.lolos - b.s.lolos || coll.compare(a.p.nama, b.p.nama));
  const mvBehind = ks.filter((k) => !k.s.mvOk).sort((a, b) => a.s.mv - b.s.mv);

  body.innerHTML = `
    <div class="kpis">
      ${kpi(kas.length, "Kakak asuh")}
      ${kpi(rows.length, "Adek asuh")}
      ${kpi(`${pct}<small>%</small>`, `Adek asuh ≥${POSE_TIERS[0]} pose`, true)}
      ${kpi(`${T.mvOk}<small>/${kas.length}</small>`, `KA MV ≥${MV_MIN}`)}
      ${kpi(T.wait, "Menunggu QC")}
    </div>
    <div class="lp-actions">
      ${T.wait ? `<a class="btn btn--accent btn--sm" href="#/laporan/qc">${ICON.check} QC ${T.wait} video yang menunggu ${ICON.arrow}</a>` : ""}
      ${T.noKa ? `<a class="btn btn--sm" href="#/laporan/pembagian">${ICON.alert} ${T.noKa} adek asuh belum dibagi ke KA ${ICON.arrow}</a>` : ""}
      <a class="btn btn--sm" href="#/laporan/harian">${ICON.image} Dokumentasi harian ${ICON.arrow}</a>
    </div>
    <div class="dgrid">
      ${ks.map(({ ka, s }) => `
        <a class="dcard" href="#/laporan/ka/${esc(ka.id)}">
          <div class="dcard__top"><span class="dcard__name">${lpName(ka.nama)}</span><span class="dcard__pct">${s.peserta ? Math.round((s.reach / s.peserta) * 100) : 0}%</span></div>
          <div class="bar" role="img" aria-label="${s.reach} dari ${s.peserta} adek asuh capai ${POSE_TIERS[0]} pose"><i style="width:${s.peserta ? (s.reach / s.peserta) * 100 : 0}%"></i></div>
          <div class="dcard__row mono"><span><b>${s.reach}</b>/${s.peserta} ≥${POSE_TIERS[0]}</span><span>MV <b>${s.mv}</b>/${MV_MIN}</span>${s.wait ? `<span><b>${s.wait}</b> QC</span>` : ""}</div>
        </a>`).join("")}
    </div>
    <div class="panels">
      <section class="panel">
        <h3 class="panel__title">Sebaran tingkatan</h3>
        <p class="panel__sub">Adek asuh per tingkatan, dihitung dari pose yang lolos QC.</p>
        <ol class="rank">${dist.map(([l, n]) => `<li><span class="rank__name">${esc(l)}</span><span class="rank__val">${n}</span><div class="bar"><i style="width:${(n / maxD) * 100}%"></i></div></li>`).join("")}</ol>
      </section>
      <section class="panel">
        <h3 class="panel__title">Perlu dikejar</h3>
        <p class="panel__sub">KA dengan MV di bawah ${MV_MIN}, dan adek asuh di bawah ${POSE_TIERS[0]} pose lolos.</p>
        ${behind.length || mvBehind.length ? `<ul class="todo">
          ${mvBehind.map((k) => `<li><span class="todo__dot"></span><a class="todo__name" href="#/laporan/ka/${esc(k.ka.id)}">MV · Kak ${lpName(k.ka.nama)}</a><span class="todo__cat mono">${k.s.mv}/${MV_MIN}</span></li>`).join("")}
          ${behind.map((r) => `<li><span class="todo__dot"></span><a class="todo__name" href="#/laporan/p/${esc(r.p.id)}">${lpName(r.p.nama)}</a><span class="todo__cat mono">${r.s.lolos}/${POSE_TIERS[0]}${r.ka ? ` · ${lpName(r.ka.nama)}` : ""}</span></li>`).join("")}
        </ul>` : `<p class="dim">Semua sudah mencapai target minimal. Mantap.</p>`}
      </section>
    </div>`;
}

const thS = (k, l, cls = "") => `<th data-sort="${k}" class="${cls} ${LP.st.sort === k ? "is-sorted" : ""}">${l}${LP.st.sort === k ? (LP.st.dir > 0 ? " ↑" : " ↓") : ""}</th>`;
function sortRows(rows, get) {
  const { sort, dir } = LP.st;
  return rows.sort((a, b) => {
    const x = get(a, sort), y = get(b, sort);
    return (typeof x === "string" ? coll.compare(x, y) : x - y) * dir;
  });
}
function wireSort(body, repaint) {
  $$("th[data-sort]", body).forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.sort;
    if (LP.st.sort === k) LP.st.dir *= -1; else { LP.st.sort = k; LP.st.dir = k === "nama" || k === "ka" ? 1 : -1; }
    repaint();
  }));
}
// Kotak cari yang tetap fokus walau tabel digambar ulang.
function wireSearch(body, id, repaint) {
  const q = $("#" + id, body);
  q.addEventListener("input", debounce(() => { LP.st.q = q.value; repaint(); }, 150));
  if (q.dataset.f) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
const wasFocused = (id) => document.activeElement?.id === id;

function paintPerKA(body) {
  const keys = ["nama", "peserta", "lolos", "avg", "reach", "mv", "wait"];
  if (!keys.includes(LP.st.sort)) { LP.st.sort = "nama"; LP.st.dir = 1; }
  const rows = sortRows((LP.kas || []).map((ka) => ({ ka, s: kaStats(ka) })), (r, k) => k === "nama" ? r.ka.nama : r.s[k] ?? 0);
  body.innerHTML = `
    <div class="dtool"><span class="dim">${rows.length} kakak asuh · target ≥${POSE_TIERS[0]} pose per adek asuh, MV ≥${MV_MIN}</span>
      <button type="button" class="btn btn--sm" data-csv="ka" style="margin-left:auto">${ICON.download} Unduh CSV</button></div>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>No</th>${thS("nama", "Kakak asuh")}${thS("peserta", "Adek asuh", "td-num")}${thS("reach", `≥${POSE_TIERS[0]} pose`, "td-num")}${thS("lolos", "Pose lolos", "td-num")}${thS("avg", "Rata-rata", "td-num")}${thS("mv", "Footage MV", "td-num")}<th>Status MV</th>${thS("wait", "Antre QC", "td-num")}<th></th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr>
        <td class="td-no">${pad(i + 1, 3)}</td>
        <td class="td-name">${lpName(r.ka.nama)}</td>
        <td class="td-num">${r.s.peserta}</td><td class="td-num">${r.s.reach}/${r.s.peserta}</td><td class="td-num">${r.s.lolos}</td><td class="td-num">${r.s.avg.toFixed(1)}</td><td class="td-num">${r.s.mv}/${MV_MIN}</td><td>${mvPill(r.s.mv)}</td><td class="td-num">${r.s.wait}</td>
        <td class="td-act"><a class="btn btn--sm" href="#/laporan/ka/${esc(r.ka.id)}">Buka ${ICON.arrow}</a></td>
      </tr>`).join("")}</tbody>
    </table></div>`;
  wireSort(body, () => paintPerKA(body));
}

function paintPerPeserta(body) {
  const st = LP.st;
  const keys = ["nama", "ka", "ajar", "pose", "pairs", "lolos", "wait"];
  if (!keys.includes(st.sort)) { st.sort = "nama"; st.dir = 1; }
  let rows = allRows();
  const total = rows.length;
  if (st.q.trim()) { const q = keyName(st.q); rows = rows.filter((r) => keyName(r.p.nama).includes(q) || (r.ka && keyName(r.ka.nama).includes(q))); }
  if (st.below) rows = rows.filter((r) => !r.s.level);
  rows = sortRows(rows, (r, k) => k === "nama" ? r.p.nama : k === "ka" ? (r.ka?.nama || "~") : r.s[k] ?? 0);
  const focused = wasFocused("lp-pq");
  body.innerHTML = `
    <div class="dtool">
      <label class="field-search">${ICON.search}<span class="sr">Cari</span><input class="input" id="lp-pq" type="search" placeholder="Cari adek asuh / KA…" autocomplete="off" value="${esc(st.q)}" ${focused ? 'data-f="1"' : ""} /></label>
      <button type="button" class="chip ${st.below ? "is-on" : ""}" id="lp-below" aria-pressed="${st.below}">Belum ${POSE_TIERS[0]} pose</button>
      <span class="dim mono">${rows.length}/${total}</span>
      <button type="button" class="btn btn--sm" data-csv="peserta" style="margin-left:auto">${ICON.download} Unduh CSV</button>
    </div>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th>No</th>${thS("nama", "Adek asuh")}${thS("ka", "Kakak asuh")}${thS("ajar", "Mengarahkan", "td-num")}${thS("pose", "Berpose", "td-num")}${thS("pairs", "Terkumpul", "td-num")}${thS("lolos", "Lolos QC", "td-num")}${thS("wait", "Antre QC", "td-num")}<th>Tingkatan</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map((r, i) => `<tr>
        <td class="td-no">${pad(i + 1, 3)}</td>
        <td class="td-name">${lpName(r.p.nama)}</td>
        <td>${r.ka ? lpName(r.ka.nama) : `<span class="dim">—</span>`}</td>
        <td class="td-num">${r.s.ajar}</td><td class="td-num">${r.s.pose}</td><td class="td-num">${r.s.pairs}</td><td class="td-num"><b>${r.s.lolos}</b></td><td class="td-num">${r.s.wait}</td>
        <td>${levelPill(r.s)}</td>
        <td class="td-act"><a class="btn btn--sm" href="#/laporan/p/${esc(r.p.id)}">Buka ${ICON.arrow}</a></td>
      </tr>`).join("") : `<tr><td colspan="10" class="dim" style="text-align:center;padding:40px">Tidak ada hasil.</td></tr>`}</tbody>
    </table></div>`;
  wireSearch(body, "lp-pq", () => paintPerPeserta(body));
  $("#lp-below").addEventListener("click", () => { st.below = !st.below; paintPerPeserta(body); });
  wireSort(body, () => paintPerPeserta(body));
}

function paintQC(body) {
  const st = LP.st;
  const all = [];
  allRows().forEach(({ p, ka }) => {
    const d = pd(p);
    vids(d.ajar).forEach((f) => all.push({ f, ka, p, type: "ajar" }));
    vids(d.pose).forEach((f) => all.push({ f, ka, p, type: "pose" }));
  });
  const cnt = { wait: 0, lolos: 0, tolak: 0, all: all.length };
  all.forEach((x) => { cnt[x.f.qc || "wait"]++; });
  let list = all.filter((x) => st.qc === "all" || (x.f.qc || "wait") === st.qc);
  if (st.qcType !== "all") list = list.filter((x) => x.type === st.qcType);
  if (st.q.trim()) { const q = keyName(st.q); list = list.filter((x) => keyName(x.p.nama).includes(q) || (x.ka && keyName(x.ka.nama).includes(q)) || keyName(x.f.nama).includes(q)); }
  // Urut per adek asuh → mengarahkan dulu → tanggal, supaya pasangan berdekatan.
  list.sort((a, b) => coll.compare(a.p.nama, b.p.nama) || a.type.localeCompare(b.type) || (a.f.at || "").localeCompare(b.f.at || ""));
  const shown = list.slice(0, st.qcShown);
  regList("qc", shown.map((x) => x.f));
  const focused = wasFocused("lp-qq");
  body.innerHTML = `
    <div class="dtool">
      <div class="chips">${[["wait", "Menunggu"], ["lolos", "Lolos"], ["tolak", "Ditolak"], ["all", "Semua"]].map(([k, l]) =>
        `<button type="button" class="chip ${st.qc === k ? "is-on" : ""}" data-qf="${k}" aria-pressed="${st.qc === k}">${l}<span class="chip__n">${cnt[k]}</span></button>`).join("")}</div>
      <div class="chips">${[["all", "Semua jenis"], ["ajar", "Mengarahkan"], ["pose", "Berpose"]].map(([k, l]) =>
        `<button type="button" class="chip ${st.qcType === k ? "is-on" : ""}" data-qt="${k}" aria-pressed="${st.qcType === k}">${l}</button>`).join("")}</div>
      <label class="field-search">${ICON.search}<span class="sr">Cari</span><input class="input" id="lp-qq" type="search" placeholder="Cari adek asuh / KA / file…" autocomplete="off" value="${esc(st.q)}" ${focused ? 'data-f="1"' : ""} /></label>
    </div>
    <p class="dim lp-qchelp">Klik video untuk menonton, lalu tandai <b>✓ Lolos</b> atau <b>✕ Tolak</b>. Klik tanda yang sama lagi untuk membatalkan. Pose terhitung bila video mengarahkan &amp; berposenya sama-sama lolos.</p>
    ${shown.length ? `<div class="media lp-media">${shown.map((x, k) => lpCard(x.f, k, "qc", `${esc(LP_TYPES[x.type])} · ${lpName(x.p.nama)}${x.ka ? ` · ${lpName(x.ka.nama)}` : ""}`)).join("")}</div>`
      : emptyHTML(st.qc === "wait" ? "Antrean QC kosong." : "Tidak ada video.", st.qc === "wait" ? "Semua video pose sudah dinilai." : "Coba ubah filter.")}
    ${list.length > shown.length ? `<div class="more"><span class="more__info mono">${shown.length} / ${list.length}</span><button type="button" class="btn btn--sm" id="lp-more">Muat lebih banyak</button></div>` : ""}`;
  $$("[data-qf]", body).forEach((b) => b.addEventListener("click", () => { st.qc = b.dataset.qf; st.qcShown = 60; paintQC(body); }));
  $$("[data-qt]", body).forEach((b) => b.addEventListener("click", () => { st.qcType = b.dataset.qt; st.qcShown = 60; paintQC(body); }));
  wireSearch(body, "lp-qq", () => { st.qcShown = 60; paintQC(body); });
  $("#lp-more")?.addEventListener("click", () => { st.qcShown += 60; paintQC(body); });
}

function paintTimeline(body) {
  const st = LP.st;
  const kas = LP.kas || [];
  const scoped = st.tlKa ? kas.filter((k) => k.id === st.tlKa) : kas;
  const events = scoped.flatMap(eventsOfKA).concat(st.tlKa ? [] : (LP.ps || []).filter((p) => !p.kaId).flatMap(eventsOfP));
  // Matriks KA × hari (total file) untuk melihat siapa yang belum upload hari itu.
  const perKa = new Map(kas.map((k) => {
    const m = new Map();
    eventsOfKA(k).forEach((e) => { if (e.at) { const dk = dayKey(e.at); m.set(dk, (m.get(dk) || 0) + 1); } });
    return [k.id, m];
  }));
  const days = dayBuckets(kas.flatMap(eventsOfKA), ["ajar", "pose", "mv"]).slice(-14);
  body.innerHTML = `
    <div class="dtool">
      <label class="lp-sel"><span class="mono dim">Kakak asuh</span>
        <select class="input" id="lp-tlka"><option value="">Semua KA</option>${kas.map((k) => `<option value="${esc(k.id)}" ${st.tlKa === k.id ? "selected" : ""}>${lpName(k.nama)}</option>`).join("")}</select>
      </label>
    </div>
    ${timelineHTML(events, ["ajar", "pose", "mv"], { sub: st.tlKa ? "File masuk per hari untuk KA ini." : "File masuk per hari dari semua KA & adek asuh." })}
    ${days.length ? `<section class="panel lp-sec">
      <h3 class="panel__title">Per KA per hari</h3>
      <p class="panel__sub">Jumlah file masuk (mengarahkan + berpose + MV), ${days.length} hari terakhir. Titik merah = belum ada upload hari itu.</p>
      <div class="tbl-wrap"><table class="tbl tbl--sm lp-mx">
        <thead><tr><th>Kakak asuh</th>${days.map((d) => `<th class="td-num" title="${esc(dayLabel(d.key))}">${esc(dayLabel(d.key, { day: "numeric", month: "short" }))}</th>`).join("")}</tr></thead>
        <tbody>${kas.map((k) => `<tr><td class="td-name"><a href="#/laporan/ka/${esc(k.id)}">${lpName(k.nama)}</a></td>${days.map((d) => { const n = perKa.get(k.id).get(d.key) || 0; return `<td class="td-num ${n ? "" : "lp-mx__0"}">${n || "·"}</td>`; }).join("")}</tr>`).join("")}</tbody>
      </table></div>
    </section>` : ""}`;
  $("#lp-tlka").addEventListener("change", (e) => { st.tlKa = e.target.value; paintTimeline(body); });
}

// ============================================================
// Admin: PEMBAGIAN KA → adek asuh (manual + impor CSV / Excel / tempel)
// ============================================================
const curKa = (p) => p.kaId ? kaById(p.kaId).nama : "";
const pendKa = (p) => LP.pend.has(p.id) ? LP.pend.get(p.id) : curKa(p);

function paintPembagian(body) {
  const st = LP.st;
  const kas = LP.kas, ps = LP.ps;
  const assigned = ps.filter((p) => pendKa(p)).length;
  const count = new Map(kas.map((k) => [k.nama, 0]));
  ps.forEach((p) => { const k = pendKa(p); if (k) count.set(k, (count.get(k) || 0) + 1); });
  const maxC = Math.max(1, ...count.values());
  let rows = ps;
  if (st.q.trim()) { const q = keyName(st.q); rows = rows.filter((p) => keyName(p.nama).includes(q)); }
  if (st.noKa) rows = rows.filter((p) => !pendKa(p));
  if (st.fKa) rows = rows.filter((p) => pendKa(p) === st.fKa);
  const opts = (sel) => `<option value="">— belum ada —</option>${kas.map((k) => `<option value="${esc(k.nama)}" ${sel === k.nama ? "selected" : ""}>${lpName(k.nama)}</option>`).join("")}`;
  const focused = wasFocused("lp-bq");
  const imp = LP.imp;
  body.innerHTML = `
    <div class="kpis">
      ${kpi(`${assigned}<small>/${ps.length}</small>`, "Adek asuh punya KA", true)}
      ${kpi(ps.length - assigned, "Belum dibagi")}
      ${kpi(kas.length, "Kakak asuh")}
      ${kpi(kas.filter((k) => !count.get(k.nama)).length, "KA tanpa adek asuh")}
      ${kpi(LP.pend.size, "Belum disimpan")}
    </div>
    <div class="panels">
      <section class="panel">
        <h3 class="panel__title">Impor dari file</h3>
        <p class="panel__sub">CSV, Excel (.xlsx/.xls), atau tempel langsung dari Excel / Google Sheets. Nama dicocokkan otomatis dengan folder di Drive.</p>
        <div class="lp-actions" style="margin-top:0">
          <button type="button" class="btn btn--accent btn--sm" id="lp-file">${ICON.upload} Pilih file CSV / Excel</button>
          <button type="button" class="btn btn--sm" id="lp-tpl">${ICON.download} Unduh pembagian sekarang (CSV)</button>
        </div>
        <details class="lp-paste"><summary>atau tempel tabel</summary>
          <textarea class="input lp-ta" id="lp-paste" rows="6" placeholder="Salin sel dari Excel / Google Sheets lalu tempel di sini.&#10;Contoh:&#10;Armadi&#9;Abelia Rahajeng Mira Asmara&#10;Armadi&#9;Abiyyu Fawwaz Alman"></textarea>
          <button type="button" class="btn btn--sm" id="lp-paste-go">Proses tempelan</button>
        </details>
        <p class="lp-small dim">Format bebas: 2 kolom <b>Kakak asuh | Adek asuh</b> (urutan kolom boleh terbalik), atau 1 baris per KA dengan nama-nama adek asuh ke samping. Baris judul dilewati otomatis.</p>
        ${imp ? `<div class="lp-imp">
          <p><b>${imp.changed}</b> perubahan dari ${imp.matched} nama cocok${imp.same ? ` · ${imp.same} sudah sama` : ""}${imp.fuzzy.length ? ` · ${imp.fuzzy.length} dicocokkan sebagian` : ""}.</p>
          ${imp.unknown.length ? `<p class="lp-miss">${ICON.alert} ${imp.unknown.length} nama tidak dikenali: <span class="dim">${imp.unknown.slice(0, 12).map(esc).join(", ")}${imp.unknown.length > 12 ? ", …" : ""}</span></p>` : ""}
          ${imp.fuzzy.length ? `<details><summary class="dim">Lihat yang dicocokkan sebagian</summary><ul class="lp-fz">${imp.fuzzy.map(([a, b]) => `<li><span class="dim">${esc(a)}</span> → ${lpName(b)}</li>`).join("")}</ul></details>` : ""}
          ${imp.conflict ? `<p class="dim">${imp.conflict} adek asuh muncul di lebih dari satu KA, dipakai yang terakhir.</p>` : ""}
        </div>` : ""}
      </section>
      <section class="panel">
        <h3 class="panel__title">Jumlah adek asuh per KA</h3>
        <p class="panel__sub">Termasuk perubahan yang belum disimpan. Klik nama untuk menyaring.</p>
        <ol class="rank lp-kacount">${kas.map((k) => [k, count.get(k.nama) || 0]).sort((a, b) => b[1] - a[1] || coll.compare(a[0].nama, b[0].nama)).map(([k, n]) =>
          `<li><button type="button" class="rank__name lp-kc ${st.fKa === k.nama ? "is-on" : ""}" data-fka="${esc(k.nama)}">${lpName(k.nama)}</button><span class="rank__val">${n}</span><div class="bar"><i style="width:${(n / maxC) * 100}%"></i></div></li>`).join("")}</ol>
      </section>
    </div>
    <div class="dtool">
      <label class="field-search">${ICON.search}<span class="sr">Cari</span><input class="input" id="lp-bq" type="search" placeholder="Cari adek asuh…" autocomplete="off" value="${esc(st.q)}" ${focused ? 'data-f="1"' : ""} /></label>
      <button type="button" class="chip ${st.noKa ? "is-on" : ""}" id="lp-noka" aria-pressed="${st.noKa}">Belum dibagi<span class="chip__n">${ps.length - assigned}</span></button>
      ${st.fKa ? `<button type="button" class="chip is-on" id="lp-fka-x">Kak ${lpName(st.fKa)} ✕</button>` : ""}
      <span class="dim mono">${rows.length}/${ps.length}</span>
    </div>
    <div class="tbl-wrap"><table class="tbl tbl--sm lp-bagi">
      <thead><tr><th>No</th><th>Adek asuh</th><th>Kakak asuh</th></tr></thead>
      <tbody>${rows.length ? rows.map((p, i) => `<tr class="${LP.pend.has(p.id) ? "is-pend" : ""}">
        <td class="td-no">${pad(i + 1, 3)}</td>
        <td class="td-name"><a href="#/laporan/p/${esc(p.id)}">${lpName(p.nama)}</a></td>
        <td><select class="input lp-kasel" data-p="${esc(p.id)}" aria-label="Kakak asuh untuk ${esc(pretty(p.nama))}">${opts(pendKa(p))}</select>${LP.pend.has(p.id) ? `<span class="mono lp-was">dulu: ${curKa(p) ? lpName(curKa(p)) : "—"}</span>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="3" class="dim" style="text-align:center;padding:40px">Tidak ada hasil.</td></tr>`}</tbody>
    </table></div>
    ${LP.pend.size ? `<div class="lp-savebar" role="region" aria-label="Simpan pembagian">
      <span><b>${LP.pend.size}</b> perubahan belum disimpan</span>
      <button type="button" class="btn btn--sm btn--ghost" id="lp-undo">Batal</button>
      <button type="button" class="btn btn--sm btn--accent" id="lp-save">Simpan ke Drive ${ICON.arrow}</button>
    </div>` : ""}`;

  const repaint = () => paintPembagian(body);
  wireSearch(body, "lp-bq", repaint);
  $("#lp-noka").addEventListener("click", () => { st.noKa = !st.noKa; repaint(); });
  $("#lp-fka-x")?.addEventListener("click", () => { st.fKa = ""; repaint(); });
  $$("[data-fka]", body).forEach((b) => b.addEventListener("click", () => { st.fKa = st.fKa === b.dataset.fka ? "" : b.dataset.fka; repaint(); }));
  $$(".lp-kasel", body).forEach((s) => s.addEventListener("change", () => {
    const p = pById(s.dataset.p);
    if (s.value === curKa(p)) LP.pend.delete(p.id); else LP.pend.set(p.id, s.value);
    repaint();
  }));
  $("#lp-tpl").addEventListener("click", () => exportCSV("pembagian"));
  $("#lp-file").addEventListener("click", () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".csv,.tsv,.txt,.xlsx,.xls,.ods,text/csv";
    inp.addEventListener("change", async () => {
      const f = inp.files[0]; if (!f) return;
      try { applyImport(await readTable(f)); repaint(); }
      catch (err) { toast(err.message, "err", null, 6000); }
    });
    inp.click();
  });
  $("#lp-paste-go").addEventListener("click", () => {
    const t = $("#lp-paste").value;
    if (!t.trim()) return toast("Tempel tabel dulu.");
    applyImport(parseDelimited(t)); repaint();
  });
  $("#lp-undo")?.addEventListener("click", () => { LP.pend.clear(); LP.imp = null; repaint(); });
  $("#lp-save")?.addEventListener("click", (e) => savePembagian(e.currentTarget, repaint));
}

async function savePembagian(btn, repaint) {
  const token = await adminToken(); if (!token) return;
  btn.disabled = true; btn.innerHTML = `${ICON.spinner} Menyimpan…`;
  const items = [...LP.pend].map(([id, ka]) => ({ id, ka }));
  try {
    let saved = 0; const failed = [];
    for (let i = 0; i < items.length; i += 150) {
      const d = await lpApi("setKa", { token, items: items.slice(i, i + 150) });
      saved += d.saved; failed.push(...(d.failed || []));
    }
    // Perbarui data lokal (tanpa baca ulang Drive).
    items.forEach(({ id, ka }) => {
      if (failed.includes(id)) return;
      const p = pById(id); if (p) p.ka = ka;
      (childData.get(POSE_ID) || []).forEach((x) => { if (x.id === id) x.ka = ka; });
      LP.pend.delete(id);
    });
    linkKa();
    LP.imp = null;
    toast(failed.length ? `${saved} tersimpan, ${failed.length} gagal` : `${saved} pembagian tersimpan`, failed.length ? "err" : "ok", null, 5000);
  } catch (err) { toast(err.message, "err", null, 6000); }
  repaint();
}

// --- Baca tabel dari file ---
async function readTable(file) {
  if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer());
    const ws = wb.Sheets[wb.SheetNames[0]];
    return X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
  }
  return parseDelimited(await file.text());
}
// Pembaca Excel (SheetJS) dimuat hanya saat dibutuhkan.
function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
    s.onload = () => resolve(window.XLSX);
    s.onerror = () => reject(new Error("Gagal memuat pembaca Excel. Simpan file sebagai CSV lalu coba lagi."));
    document.head.appendChild(s);
  });
}
// CSV / TSV / titik koma, dengan tanda kutip.
function parseDelimited(text) {
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/).find((l) => l.trim()) || "";
  const delim = first.includes("\t") ? "\t" : (first.split(";").length > first.split(",").length ? ";" : ",");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && !cell) q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Cocokkan nama: persis → awalan unik → mengandung unik (min 2 kata).
function makeMatcher(list) {
  const items = list.map((x) => ({ x, k: keyName(x.nama) }));
  const exact = new Map(items.map((i) => [i.k, i.x]));
  return (raw) => {
    const k = keyName(raw);
    if (!k || k.length < 3) return null;
    if (exact.has(k)) return { x: exact.get(k), fuzzy: false };
    const pre = items.filter((i) => i.k.startsWith(k + " ") || k.startsWith(i.k + " "));
    if (pre.length === 1) return { x: pre[0].x, fuzzy: true };
    const inc = items.filter((i) => i.k.includes(k));
    if (inc.length === 1 && k.split(" ").length >= 2) return { x: inc[0].x, fuzzy: true };
    return null;
  };
}

// Baris → pembagian. Tiap sel diperiksa: nama KA atau nama adek asuh
// (urutan kolom bebas). Baris tanpa KA memakai KA baris sebelumnya
// (mis. sel KA yang digabung di Excel).
function applyImport(rows) {
  const mKa = makeMatcher(LP.kas), mP = makeMatcher(LP.ps);
  const HEAD = /^(no|nomor|nama|kakak|kakak asuh|ka|adek|adik|adek asuh|adik asuh|peserta|nama peserta|nama ka|pembimbing|kakak pembimbing|kelompok)$/;
  const pick = new Map(), unknown = new Set(), fuzzy = [];
  let lastKa = null, conflict = 0;
  rows.forEach((r) => {
    const cells = r.map((c) => String(c ?? "").trim()).filter((c) => c && !/^\d+[.)]?$/.test(c));
    if (!cells.length) return;
    let ka = null; const ps = [];
    cells.forEach((c) => {
      if (HEAD.test(keyName(c))) return;
      const k = mKa(c), p = mP(c);
      if (k && !ka && (!p || (!k.fuzzy && p.fuzzy))) { ka = k.x; if (k.fuzzy) fuzzy.push([c, k.x.nama]); return; }
      if (p) { ps.push(p.x); if (p.fuzzy) fuzzy.push([c, p.x.nama]); return; }
      if (k) return;
      unknown.add(c);
    });
    if (ka) lastKa = ka; else ka = lastKa;
    if (!ka) return;
    ps.forEach((p) => { if (pick.has(p.id) && pick.get(p.id) !== ka.nama) conflict++; pick.set(p.id, ka.nama); });
  });
  let changed = 0, same = 0;
  pick.forEach((ka, id) => {
    const p = pById(id);
    if (curKa(p) === ka) { LP.pend.delete(id); same++; } else { LP.pend.set(id, ka); changed++; }
  });
  LP.imp = { matched: pick.size, changed, same, unknown: [...unknown], fuzzy, conflict };
  LP.st.noKa = false; LP.st.fKa = ""; LP.st.q = "";
  toast(pick.size ? `${changed} perubahan siap disimpan` : "Tidak ada nama yang cocok", pick.size ? "ok" : "err", null, 4000);
}

// --- Ekspor CSV (buka di Excel / Google Sheets) ---
function exportCSV(kind) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  let head, rows;
  if (kind === "ka") {
    head = ["Kakak asuh", "Adek asuh", `Capai >=${POSE_TIERS[0]}`, "Pose lolos", "Rata-rata", "Footage MV", `MV >=${MV_MIN}`, "Antre QC"];
    rows = (LP.kas || []).map((ka) => { const s = kaStats(ka); return [pretty(ka.nama), s.peserta, s.reach, s.lolos, s.avg.toFixed(1), s.mv, s.mvOk ? "Ya" : "Belum", s.wait]; });
  } else if (kind === "harian") {
    head = ["Adek asuh", "Kakak asuh", "Day hari ini", "Status hari ini", "Day terlambat", "Day lengkap", "Day terbuka", "Foto hari ini", "Video hari ini"];
    rows = (LP.ps || []).map((p) => { const s = docStats(p); const ka = kaById(p.kaId);
      if (!s) return [pretty(p.nama), ka ? pretty(ka.nama) : "", "", "belum diperiksa", "", "", "", "", ""];
      if (s.none) return [pretty(p.nama), ka ? pretty(ka.nama) : "", "", "folder tidak ada", "", "", "", "", ""];
      const t = s.today;
      return [pretty(p.nama), ka ? pretty(ka.nama) : "", t ? t.nama : "", !t ? (s.before ? "belum mulai" : "-") : !t.loaded ? "belum diperiksa" : dayDone(t) ? "lengkap" : "belum",
        s.lateReady ? s.late.map((d) => d.nama).join("; ") : "belum diperiksa", s.lateReady ? s.done : "", s.open, t?.loaded ? t.foto.length : "", t?.loaded ? t.video.length : ""]; });
  } else if (kind === "pembagian") {
    head = ["Kakak asuh", "Adek asuh"];
    rows = (LP.ps || []).map((p) => [pendKa(p), p.nama]).sort((a, b) => coll.compare(a[0] || "~", b[0] || "~") || coll.compare(a[1], b[1]));
  } else {
    head = ["Adek asuh", "Kakak asuh", "Mengarahkan", "Berpose", "Terkumpul", "Lolos QC", "Antre QC", "Ditolak", "Tingkatan"];
    rows = allRows().map((r) => [pretty(r.p.nama), r.ka ? pretty(r.ka.nama) : "", r.s.ajar, r.s.pose, r.s.pairs, r.s.lolos, r.s.wait, r.s.tolak, r.s.level ? `Level ${r.s.level} (>=${POSE_TIERS[r.s.level - 1]})` : `Belum ${POSE_TIERS[0]}`]);
  }
  const csv = "\uFEFF" + [head, ...rows].map((r) => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `laporan-${kind}-${dayKey(new Date())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
