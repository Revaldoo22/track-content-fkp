// ============================================================
// app.js — Arsip dokumentasi, dibaca langsung dari Google Drive.
// Tergantung data.js (GOOGLE_API_KEY, DRIVE_ROOT_ID, UPLOAD_ENDPOINT).
//
// Rute (hash):
//   #/                 pilih peran (masuk) → beranda sesuai peran (laporan.js)
//   #/laporan/...      laporan pose & MV (laporan.js)
//   #/arsip            arsip: hero + indeks kategori (subfolder root)   [admin]
//   #/f/<id>/<id>/...  isi folder; jalur id = breadcrumb (bisa dibagikan) [admin;
//                      CAMERA (CAMERA_ID) juga untuk kakak/adek asuh: lihat & unduh]
//   #/pantau           dashboard pemantauan konten (alias lama: #/admin) [admin]
//   #/cari             buka palet pencarian                              [admin]
//
// Akses per peran diatur lpGate() di laporan.js: kakak asuh & adek asuh
// hanya melihat halaman laporannya sendiri; admin melihat semuanya.
// ============================================================

const app = document.getElementById("app");
const ROOT = DRIVE_ROOT_ID;
const FOLDER_MIME = "application/vnd.google-apps.folder";
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const PAGE = 60; // item per "muat lebih banyak"
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const FINE_POINTER = matchMedia("(pointer: fine)").matches;
const coll = new Intl.Collator("id", { numeric: true, sensitivity: "base" });

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// --- Ikon SVG inline ---
const sv = (d, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const ICON = {
  folder: sv(`<path d="M3.5 6.5a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.4.6L12 6.6h6.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>`),
  file: sv(`<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/>`),
  image: sv(`<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L5 21"/>`),
  back: sv(`<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>`),
  fwd: sv(`<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>`),
  arrow: sv(`<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>`),
  external: sv(`<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>`),
  search: sv(`<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>`),
  close: sv(`<path d="M18 6 6 18"/><path d="m6 6 12 12"/>`),
  download: sv(`<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>`),
  play: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>`,
  grid: sv(`<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>`),
  list: sv(`<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3.5 6h.01"/><path d="M3.5 12h.01"/><path d="M3.5 18h.01"/>`),
  refresh: sv(`<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>`),
  chevron: sv(`<path d="m6 9 6 6 6-6"/>`),
  user: sv(`<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>`),
  home: sv(`<path d="M3.5 10.5 12 4l8.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-6v6H5A1.5 1.5 0 0 1 3.5 19z"/>`),
  clock: sv(`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`),
  install: sv(`<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><rect x="3" y="17" width="18" height="4" rx="1.5"/>`),
  share: sv(`<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>`),
  plusSq: sv(`<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>`),
  lock: sv(`<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>`),
  trash: sv(`<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/>`),
  star: sv(`<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>`),
  check: sv(`<path d="M20 6 9 17l-5-5"/>`),
  sort: sv(`<path d="m7 4-3.5 3.5"/><path d="M7 4l3.5 3.5"/><path d="M7 4v16"/><path d="m17 20-3.5-3.5"/><path d="m17 20 3.5-3.5"/><path d="M17 20V4"/>`),
  driveOrder: sv(`<path d="M3.5 6.5a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.4.6L12 6.6h6.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M8 12.5h8"/><path d="M8 16h5"/>`),
  sortUp: sv(`<path d="M4 7h9"/><path d="M4 12h6"/><path d="M4 17h3"/><path d="M18 19V5"/><path d="m15 8 3-3 3 3"/>`),
  sortDown: sv(`<path d="M4 7h3"/><path d="M4 12h6"/><path d="M4 17h9"/><path d="M18 5v14"/><path d="m15 16 3 3 3-3"/>`),
  link: sv(`<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`),
  upload: sv(`<path d="M12 20V8"/><path d="m7 13 5-5 5 5"/><path d="M5 4h14"/>`),
  alert: sv(`<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>`),
  plus: sv(`<path d="M12 5v14"/><path d="M5 12h14"/>`),
  spinner: `<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>`,
};

// ============================================================
// Util
// ============================================================
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const pad = (n, w = 2) => String(n).padStart(w, "0");
const hashNum = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

// "KAKAK PEMBIMBING" → "Kakak Pembimbing" (hanya nama yg seluruhnya kapital).
function pretty(name) {
  const s = String(name).trim();
  if (s.length > 2 && s === s.toUpperCase() && /[A-Z]{2}/.test(s)) {
    return s.toLowerCase().replace(/(^|[\s\-_.(/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  }
  return s;
}
function initials(name) {
  const w = pretty(name).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (!w.length) return "·";
  if (/^\d+$/.test(w[w.length - 1])) return w[w.length - 1].slice(-2); // "Day 03" → "03"
  return (w[0][0] + (w[1]?.[0] || "")).toUpperCase();
}
const firstLetter = (name) => {
  const c = norm(pretty(name)).match(/[a-z]/);
  return c ? c[0].toUpperCase() : "#";
};
function fmtSize(b) {
  if (!b) return "";
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b < 10 && i ? b.toFixed(1) : Math.round(b)} ${u[i]}`;
}
function fmtDur(ms) {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}
const extOf = (name) => (String(name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toUpperCase();
const fmtNum = (n) => new Intl.NumberFormat("id-ID").format(n);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// Jalankan fn dengan batas paralel n.
async function pool(items, n, fn) {
  let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// ============================================================
// Lapisan Google Drive
// ============================================================
// Pembatas request global: maks 8 paralel. Antrian "hi" (UI) didahulukan
// dari "lo" (sampul & dashboard) supaya navigasi tetap cepat. "bg" (pindai
// dokumentasi harian) paling akhir & maks BG_MAX slot: selalu ada slot sisa
// untuk halaman yang sedang dibuka.
const MAX_REQ = 8;
const BG_MAX = MAX_REQ - 3;
let reqActive = 0;
const reqWait = { hi: [], lo: [], bg: [] };
function acquire(lo) {
  const q = lo === "bg" ? "bg" : lo ? "lo" : "hi";
  if (reqActive < (q === "bg" ? BG_MAX : MAX_REQ)) { reqActive++; return Promise.resolve(); }
  return new Promise((r) => reqWait[q].push(r));
}
function release() {
  const next = reqWait.hi.shift() || reqWait.lo.shift() || (reqActive <= BG_MAX ? reqWait.bg.shift() : null);
  if (next) next(); else reqActive--;        // slot langsung diserahkan
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function driveJSON(params, path = "", lo = false) {
  const p = new URLSearchParams({ ...params, key: GOOGLE_API_KEY });
  let res, data = {};
  for (let attempt = 0; ; attempt++) {
    await acquire(lo);
    try { res = await fetch(`${DRIVE_API}${path}?${p}`); data = await res.json().catch(() => ({})); }
    finally { release(); }
    // 429 / 5xx / rate limit → coba lagi dgn jeda bertingkat.
    const limited = res.status === 429 || res.status >= 500 ||
      (res.status === 403 && /rate|quota/i.test(data?.error?.errors?.[0]?.reason || ""));
    if (!limited || attempt >= 3) break;
    await sleep(700 * 2 ** attempt + Math.random() * 300);
  }
  if (!res.ok) {
    const msg = data?.error?.message || `Google Drive menolak permintaan (${res.status})`;
    throw new Error(res.status === 404 ? "Folder tidak ditemukan atau belum dibagikan publik." : msg);
  }
  return data;
}

const kindOf = (mime) =>
  mime === FOLDER_MIME ? "folder" : /^image\//.test(mime) ? "image" : /^video\//.test(mime) ? "video" : "file";

// thumbnailLink Drive berakhiran =s220 — ganti ukuran sesuai kebutuhan.
const thumbAt = (url, s) => (url ? url.replace(/=s\d+(-[\w-]*)?$/, "") + `=s${s}` : "");

const names = new Map([[ROOT, "Arsip"]]); // id → nama folder
const childData = new Map();               // id → items (sudah selesai)
const childReq = new Map();                // id → Promise items

function listChildren(id, lo = false) {
  if (!childReq.has(id)) {
    const p = fetchChildren(id, lo).then((items) => { childData.set(id, items); return items; })
      .catch((e) => { childReq.delete(id); throw e; });
    childReq.set(id, p);
  }
  return childReq.get(id);
}
function forgetChildren(id) { childReq.delete(id); childData.delete(id); }

async function fetchChildren(id, lo) {
  const items = [];
  let pageToken = "";
  do {
    const params = {
      q: `'${id}' in parents and trashed=false`,
      fields: "nextPageToken,files(id,name,mimeType,thumbnailLink,webViewLink,size,createdTime,properties,videoMediaMetadata(durationMillis))",
      orderBy: "folder,name_natural",
      pageSize: "1000",
    };
    if (pageToken) params.pageToken = pageToken;
    const d = await driveJSON(params, "", lo);
    for (const f of d.files || []) {
      const kind = kindOf(f.mimeType);
      names.set(f.id, f.name);
      items.push({
        id: f.id, nama: f.name, kind, mime: f.mimeType,
        thumb: f.thumbnailLink || "",
        link: kind === "folder" ? `https://drive.google.com/drive/folders/${f.id}`
                                : (f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`),
        size: +f.size || 0,
        dur: +(f.videoMediaMetadata?.durationMillis || 0),
        at: f.createdTime || "",                  // tanggal masuk (timeline laporan)
        qc: f.properties?.qc || "",               // lolos | tolak | "" (QC admin)
        qcNote: f.properties?.qcNote || "",
        ka: f.properties?.ka || "",               // folder adek asuh: nama KA-nya
      });
    }
    pageToken = d.nextPageToken || "";
  } while (pageToken);
  return items;
}

const nameReq = new Map();
function folderName(id) {
  if (names.has(id) && id !== ROOT) return Promise.resolve(names.get(id));
  if (!nameReq.has(id)) {
    nameReq.set(id, driveJSON({ fields: "name" }, `/${id}`)
      .then((d) => { names.set(id, d.name); return d.name; })
      .catch(() => names.get(id) || "Folder"));
  }
  return nameReq.get(id);
}

// Kategori = subfolder langsung dari root.
const loadCats = () => listChildren(ROOT).then((items) => items.filter((i) => i.kind === "folder"));

// Hitung isi folder (rekursif opsional). Pakai cache listChildren.
async function countTree(id, recursive) {
  const kids = await listChildren(id, true);
  const r = { files: 0, images: 0, videos: 0, folders: 0 };
  const subs = [];
  for (const k of kids) {
    if (k.kind === "folder") { r.folders++; subs.push(k.id); continue; }
    r.files++;
    if (k.kind === "image") r.images++;
    if (k.kind === "video") r.videos++;
  }
  if (recursive && subs.length) {
    // Paralel; laju dibatasi oleh pembatas global di driveJSON.
    for (const c of await Promise.all(subs.map((s) => countTree(s, true)))) {
      r.files += c.files; r.images += c.images; r.videos += c.videos; r.folders += c.folders;
    }
  }
  return r;
}

// --- Sampul folder: thumbnail media pertama (cari s/d 2 level ke dalam) ---
const COVER_KEY = "arsip-covers";
const coverMem = new Map(Object.entries(JSON.parse(sessionStorage.getItem(COVER_KEY) || "{}")));
const saveCovers = debounce(() => {
  try { sessionStorage.setItem(COVER_KEY, JSON.stringify(Object.fromEntries(coverMem))); } catch {}
}, 800);
const coverReq = new Map();

// Hemat kuota: cek media langsung; bila kosong, cek maks 3 subfolder
// pertama (rekursif s/d `depth`). Hasil (termasuk "tidak ada") di-cache.
function findCover(id, depth = 1) {
  if (coverMem.has(id)) return Promise.resolve(coverMem.get(id));
  if (!coverReq.has(id)) {
    coverReq.set(id, (async () => {
      let url = "";
      const known = childData.get(id);
      if (known) {
        const m = known.find((k) => k.thumb && k.kind !== "folder");
        if (m) url = thumbAt(m.thumb, 520);
      } else {
        const d = await driveJSON({
          q: `'${id}' in parents and trashed=false and (mimeType contains 'image/' or mimeType contains 'video/')`,
          fields: "files(thumbnailLink)", pageSize: "6", orderBy: "name_natural",
        }, "", true);
        const hit = (d.files || []).find((f) => f.thumbnailLink);
        if (hit) url = thumbAt(hit.thumbnailLink, 520);
      }
      if (!url && depth > 0) {
        const subs = known ? known.filter((k) => k.kind === "folder").slice(0, 3)
          : (await driveJSON({
              q: `'${id}' in parents and trashed=false and mimeType='${FOLDER_MIME}'`,
              fields: "files(id)", pageSize: "3", orderBy: "name_natural",
            }, "", true)).files || [];
        const found = await Promise.all(subs.map((sub) => findCover(sub.id, depth - 1)));
        url = found.find(Boolean) || "";
      }
      coverMem.set(id, url); saveCovers();
      return url;
    })().catch(() => ""));
  }
  return coverReq.get(id);
}

// Antrian sampul: hanya untuk tile yang terlihat, maks 3 request paralel.
const coverQ = [];
let coverActive = 0;
const coverIO = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { coverIO.unobserve(e.target); coverQ.push(e.target); }
  pumpCovers();
}, { rootMargin: "400px 0px" }) : null;

function pumpCovers() {
  while (coverActive < 3 && coverQ.length) {
    const el = coverQ.shift();
    if (!el.isConnected) continue;
    coverActive++;
    findCover(el.dataset.cover).then((url) => { if (url && el.isConnected) applyCover(el, url); })
      .finally(() => { coverActive--; pumpCovers(); });
  }
}
function applyCover(tile, url) {
  const art = tile.querySelector(".tile__art");
  if (!art || art.querySelector(".tile__img")) return;
  const img = new Image();
  img.className = "tile__img"; img.alt = ""; img.referrerPolicy = "no-referrer"; img.decoding = "async";
  img.onload = () => img.classList.add("is-in");
  img.onerror = () => { img.remove(); coverMem.set(tile.dataset.cover, ""); };
  img.src = url;
  art.appendChild(img);
}
function observeCovers(root) {
  $$("[data-cover]", root).forEach((el) => {
    const known = coverMem.get(el.dataset.cover);
    if (known) applyCover(el, known);
    else if (known === undefined) coverIO ? coverIO.observe(el) : (coverQ.push(el), pumpCovers());
  });
}

// ============================================================
// Unduh dengan progres (Drive API mendukung CORS → bisa jadi blob)
// ============================================================
const mediaUrl = (id) => `${DRIVE_API}/${id}?alt=media&key=${GOOGLE_API_KEY}`;
const fallbackUrl = (id) => `https://drive.google.com/uc?export=download&id=${id}`;

async function downloadFile(id, nama, btn) {
  if (btn?.dataset.busy === "1") return;
  const orig = btn ? btn.innerHTML : "";
  if (btn) { btn.dataset.busy = "1"; btn.classList.add("is-busy"); btn.innerHTML = ICON.spinner; }
  try {
    const res = await fetch(mediaUrl(id));
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = +res.headers.get("content-length") || 0;
    const reader = res.body.getReader();
    const chunks = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      if (btn) btn.innerHTML = `<span class="prog">${total ? Math.floor((got / total) * 100) + "%" : fmtSize(got)}</span>`;
    }
    const url = URL.createObjectURL(new Blob(chunks));
    const a = Object.assign(document.createElement("a"), { href: url, download: nama || "unduhan" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Tersimpan: ${nama}`, "ok");
  } catch (err) {
    console.warn("[unduh] gagal lewat API, buka Drive:", err);
    window.open(fallbackUrl(id), "_blank", "noopener");
    toast("Dibuka lewat Google Drive di tab baru");
  } finally {
    if (btn) { btn.dataset.busy = ""; btn.classList.remove("is-busy"); btn.innerHTML = orig; }
  }
}

// ============================================================
// Dropdown kustom (pengganti <select>) — pola ARIA listbox:
// tombol aria-haspopup + menu role=listbox, aria-activedescendant.
// Keyboard: ↑/↓/Home/End pindah, Enter/Spasi pilih, Esc/Tab tutup,
// ketik huruf untuk lompat ke opsi.
// ============================================================
let ddSeq = 0;
// icon (opsional): ikon tetap utk tombol; tanpa itu tombol memakai ikon opsi terpilih.
function dropdown(host, { label, options, value, onChange, icon }) {
  const uid = `dd${++ddSeq}`;
  let cur = Math.max(0, options.findIndex((o) => o.value === value));
  let active = cur;
  host.innerHTML = `
    <button type="button" class="dd__btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${uid}-menu">
      <span class="dd__ico"></span><span class="dd__val"></span><span class="dd__chev">${ICON.chevron}</span>
    </button>
    <div class="dd__menu" id="${uid}-menu" role="listbox" tabindex="-1" aria-label="${esc(label)}">
      <p class="dd__head mono" aria-hidden="true">${esc(label)}</p>
      ${options.map((o, k) => `
        <div class="dd__opt" role="option" id="${uid}-${k}" data-k="${k}" aria-selected="false">
          <span class="dd__ico">${o.icon || ""}</span><span class="dd__lbl">${esc(o.label)}</span><span class="dd__check">${ICON.check}</span>
        </div>`).join("")}
    </div>`;
  const btn = host.querySelector(".dd__btn"), menu = host.querySelector(".dd__menu");
  const opts = [...host.querySelectorAll(".dd__opt")];

  const paint = () => {
    const o = options[cur];
    host.querySelector(".dd__btn .dd__ico").innerHTML = icon || o.icon || "";
    host.classList.toggle("is-changed", cur !== 0);   // titik penanda: bukan pilihan bawaan
    host.querySelector(".dd__val").textContent = o.label;
    btn.setAttribute("aria-label", `${label}: ${o.label}`);
    opts.forEach((el, k) => {
      el.setAttribute("aria-selected", k === cur);
      el.classList.toggle("is-active", k === active);
    });
    menu.setAttribute("aria-activedescendant", `${uid}-${active}`);
  };
  const isOpen = () => host.classList.contains("is-open");
  const open = () => {
    if (isOpen()) return;
    active = cur; paint();
    host.classList.add("is-open");
    btn.setAttribute("aria-expanded", "true");
    // Buka ke atas bila ruang di bawah tidak cukup.
    const r = btn.getBoundingClientRect();
    host.classList.toggle("is-up", innerHeight - r.bottom < menu.scrollHeight + 16 && r.top > menu.scrollHeight + 16);
    // Rata kanan bawaan; bila menu keluar layar kiri (mis. di HP), rata kiri.
    host.classList.toggle("is-left", r.right - menu.offsetWidth < 8);
    menu.focus({ preventScroll: true });
    document.addEventListener("pointerdown", onOutside, true);
  };
  const close = (refocus = true) => {
    if (!isOpen()) return;
    host.classList.remove("is-open");
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (refocus) btn.focus({ preventScroll: true });
  };
  const choose = (k) => {
    const changed = k !== cur;
    cur = active = k; paint(); close();
    if (changed) onChange(options[k].value);
  };
  const onOutside = (e) => { if (!host.contains(e.target)) close(false); };

  btn.addEventListener("click", () => (isOpen() ? close() : open()));
  btn.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); open(); }
  });
  menu.addEventListener("keydown", (e) => {
    const n = options.length;
    if (e.key === "ArrowDown") { e.preventDefault(); active = (active + 1) % n; paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = (active - 1 + n) % n; paint(); }
    else if (e.key === "Home") { e.preventDefault(); active = 0; paint(); }
    else if (e.key === "End") { e.preventDefault(); active = n - 1; paint(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") close(false);
    else if (e.key.length === 1) {
      const k = options.findIndex((o, i) => i > active && norm(o.label).startsWith(norm(e.key)));
      const j = k >= 0 ? k : options.findIndex((o) => norm(o.label).startsWith(norm(e.key)));
      if (j >= 0) { active = j; paint(); }
    }
  });
  opts.forEach((el, k) => {
    el.addEventListener("click", () => choose(k));
    el.addEventListener("pointermove", () => { if (active !== k) { active = k; paint(); } });
  });
  paint();
  return { close };
}

// ============================================================
// Toast
// ============================================================
// action (opsional): { label, fn } → tombol di dalam toast.
function toast(msg, type = "", action = null, ms = 3200) {
  const host = $("#toasts");
  const t = document.createElement("div");
  t.className = `toast${type ? ` toast--${type}` : ""}${action ? " toast--action" : ""}`;
  t.innerHTML = `<span>${esc(msg)}</span>`;
  const out = () => { t.classList.add("is-out"); setTimeout(() => t.remove(), 400); };
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast__btn"; b.textContent = action.label;
    b.addEventListener("click", () => { out(); action.fn(); });
    t.appendChild(b);
  }
  host.appendChild(t);
  setTimeout(out, action ? Math.max(ms, 8000) : ms);
}

// ============================================================
// Riwayat di perangkat ini (localStorage, tidak dikirim ke mana pun)
//   folders  : id → {path, nama, parent, cat, count, last}
//   searches : [{q, scope, at}] — 10 pencarian terakhir
// ============================================================
const HIST_KEY = "arsip-riwayat-v1";
const hist = (() => {
  try {
    const h = JSON.parse(localStorage.getItem(HIST_KEY) || "null");
    if (h && h.root === ROOT) return h;
  } catch {}
  return { root: ROOT, folders: {}, searches: [] };
})();
const saveHist = () => { try { localStorage.setItem(HIST_KEY, JSON.stringify(hist)); } catch {} };

function trackFolder(ids) {
  const id = ids[ids.length - 1];
  const now = Date.now();
  const e = hist.folders[id] || { id, count: 0 };
  if (!e.last || now - e.last > 60_000) e.count++;   // buka ulang < 1 menit tidak dihitung
  Object.assign(e, {
    path: ids, last: now,
    nama: names.get(id) || e.nama || "Folder",
    parent: ids.length > 2 ? (names.get(ids[ids.length - 2]) || e.parent || "") : "",
    cat: names.get(ids[0]) || e.cat || "",
  });
  hist.folders[id] = e;
  const all = Object.values(hist.folders);
  if (all.length > 80) all.sort((a, b) => a.last - b.last).slice(0, all.length - 80).forEach((x) => delete hist.folders[x.id]);
  saveHist();
}
function trackSearch(q, scope = "") {
  q = String(q).trim();
  if (q.length < 2) return;
  hist.searches = [{ q, scope, at: Date.now() }, ...hist.searches.filter((x) => norm(x.q) !== norm(q))].slice(0, 10);
  saveHist();
}
function clearHist(part) {
  if (!part || part === "folders") hist.folders = {};
  if (!part || part === "searches") hist.searches = [];
  saveHist();
}
// minDepth 2 → lewati kategori utama (sudah ada di indeks beranda).
const histRecent = (n = 10) => Object.values(hist.folders).filter((e) => e.path.length >= 2)
  .sort((a, b) => b.last - a.last).slice(0, n);
const histFrequent = (n = 6) => Object.values(hist.folders).filter((e) => e.path.length >= 2 && e.count >= 2)
  .sort((a, b) => b.count - a.count || b.last - a.last).slice(0, n);
const histHref = (e) => `#/f/${e.path.map(esc).join("/")}`;
const histTitle = (e) => (e.parent ? `${pretty(e.parent)} · ${pretty(e.nama)}` : pretty(e.nama));
const hasHist = () => histRecent(1).length > 0 || hist.searches.length > 0;

const rtf = new Intl.RelativeTimeFormat("id", { numeric: "auto" });
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 45) return "baru saja";
  const steps = [[3600, 60, "minute"], [86400, 3600, "hour"], [604800, 86400, "day"], [2629800, 604800, "week"], [Infinity, 2629800, "month"]];
  for (const [lim, div, unit] of steps) if (s < lim) return rtf.format(-Math.round(s / div), unit);
}

// Blok "Lanjutkan menjelajah" (beranda & sheet Riwayat).
function histHTML({ compact = false } = {}) {
  const recent = histRecent(compact ? 8 : 12);
  const freq = histFrequent(6);
  const searches = hist.searches.slice(0, 8);
  if (!recent.length && !searches.length) {
    return compact ? emptyHTML("Belum ada riwayat.", "Folder yang kamu buka dan kata yang kamu cari akan muncul di sini. Hanya tersimpan di perangkat ini.") : "";
  }
  return `
    ${recent.length ? `
      <div class="hist__block">
        <p class="block-lbl mono">${ICON.clock} Terakhir dibuka</p>
        <div class="rail">${recent.map((e, i) => `
          <a class="tile tile--rail${compact ? "" : " rv"}" href="${histHref(e)}" data-cover="${esc(e.id)}" style="--h:${hashNum(e.nama) % 360};--i:${i}">
            <span class="tile__art">
              <span class="tile__mono ${/^\d+$/.test(initials(e.nama)) ? "tile__mono--sans" : ""}">${esc(initials(e.nama))}</span>
            </span>
            <span class="tile__name">${esc(histTitle(e))}</span>
            <span class="tile__meta mono">${esc(pretty(e.cat))} · ${esc(ago(e.last))}</span>
          </a>`).join("")}</div>
      </div>` : ""}
    ${freq.length || searches.length ? `
      <div class="hist__cols">
        ${freq.length ? `
          <div class="hist__block">
            <p class="block-lbl mono">${ICON.star} Sering dibuka</p>
            <ol class="freq">${freq.map((e, i) => `
              <li><a href="${histHref(e)}">
                <span class="freq__n mono">${pad(i + 1)}</span>
                <span class="freq__name">${esc(histTitle(e))}<small class="mono">${esc(pretty(e.cat))}</small></span>
                <span class="freq__c mono">${e.count}×</span>
              </a></li>`).join("")}</ol>
          </div>` : ""}
        ${searches.length ? `
          <div class="hist__block">
            <p class="block-lbl mono">${ICON.search} Terakhir dicari</p>
            <div class="chips chips--wrap">${searches.map((x) =>
              `<button type="button" class="chip" data-hq="${esc(x.q)}">${esc(x.q)}${x.scope ? `<span class="chip__n">${esc(pretty(x.scope))}</span>` : ""}</button>`).join("")}</div>
          </div>` : ""}
      </div>` : ""}
    <div class="hist__foot">
      <span class="mono dim">Tersimpan hanya di perangkat ini</span>
      <button type="button" class="btn btn--sm btn--ghost" data-clear-hist>${ICON.trash} Hapus riwayat</button>
    </div>`;
}
function wireHist(root, onChange) {
  observeCovers(root);
  $$("[data-hq]", root).forEach((b) => b.addEventListener("click", () => { closeSheets(); openPalette(b.dataset.hq); }));
  $("[data-clear-hist]", root)?.addEventListener("click", () => {
    const backup = JSON.stringify(hist);
    clearHist();
    onChange?.();
    toast("Riwayat dihapus", "", { label: "Urungkan", fn: () => { Object.assign(hist, JSON.parse(backup)); saveHist(); onChange?.(); } });
  });
}

// ============================================================
// Bottom sheet (mobile): Kategori, Riwayat, panduan pasang iOS
// ============================================================
function openSheet(title, html, wire) {
  closeSheets();
  const el = document.createElement("div");
  el.className = "sheet";
  el.innerHTML = `
    <div class="sheet__panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet__grab" aria-hidden="true"></div>
      <div class="sheet__head">
        <h2 class="sheet__title">${title}</h2>
        <button type="button" class="ibtn" data-sheet-close aria-label="Tutup">${ICON.close}</button>
      </div>
      <div class="sheet__body">${html}</div>
    </div>`;
  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  const panel = $(".sheet__panel", el);
  const prevFocus = document.activeElement;
  const close = () => {
    if (el.classList.contains("is-out")) return;
    el.classList.add("is-out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => { el.remove(); if (!$(".lb, .cmd, .sheet")) document.body.style.overflow = ""; }, REDUCED ? 0 : 320);
    prevFocus?.focus?.({ preventScroll: true });
  };
  el._close = close;
  const onKey = (e) => { if (e.key === "Escape") el._close(); };
  document.addEventListener("keydown", onKey);
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-sheet-close]") || e.target.closest("a[href^='#']")) el._close(); });
  // Tarik ke bawah untuk menutup.
  let y0 = null, dy = 0;
  const head = $(".sheet__grab", el).parentElement;
  head.addEventListener("touchstart", (e) => {
    if (e.target.closest(".sheet__body") && $(".sheet__body", el).scrollTop > 0) return;
    y0 = e.touches[0].clientY; dy = 0; panel.style.transition = "none";
  }, { passive: true });
  head.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  head.addEventListener("touchend", () => {
    if (y0 == null) return;
    panel.style.transition = ""; panel.style.transform = "";
    if (dy > 90) el._close();
    y0 = null;
  });
  wire?.(el);
  $("[data-sheet-close]", el).focus({ preventScroll: true });
  return el;
}
function closeSheets() { $$(".sheet").forEach((s) => s._close?.()); }

function openCatsSheet() {
  const html = cats.length ? `<ol class="sheet-cats">${cats.map((c, i) => {
    const n = childData.get(c.id)?.filter((x) => x.kind === "folder").length;
    return `<li><a href="#/f/${esc(c.id)}"><span class="mono dim">${pad(i + 1)}</span><span class="sheet-cats__name">${esc(pretty(c.nama))}</span><span class="mono dim">${n != null ? `${n} folder` : ""}</span>${ICON.arrow}</a></li>`;
  }).join("")}</ol>` : `<div class="empty">${ICON.spinner}</div>`;
  openSheet("Kategori", html);
  if (!cats.length) loadCats().then((c) => { cats = c; if ($(".sheet")) openCatsSheet(); }).catch(() => {});
}
function openHistSheet() {
  const paint = (el) => {
    const body = $(".sheet__body", el);
    body.innerHTML = histHTML({ compact: true });
    wireHist(body, () => { paint(el); refreshHomeHist(); });
  };
  openSheet("Riwayat <em>kamu</em>", "", paint);
}

// ============================================================
// PWA: service worker, tombol pasang, notifikasi versi baru
// ============================================================
let installEvt = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canInstall = () => !isStandalone() && (!!installEvt || isIOS);
function syncInstallUI() { $$("[data-install]").forEach((b) => { b.hidden = !canInstall(); }); }

addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; syncInstallUI(); });
addEventListener("appinstalled", () => { installEvt = null; syncInstallUI(); toast("Aplikasi terpasang di perangkat", "ok"); });
document.addEventListener("click", (e) => { if (e.target.closest("[data-install]")) doInstall(); });

async function doInstall() {
  if (installEvt) {
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice.catch(() => ({}));
    installEvt = null; syncInstallUI();
    if (outcome === "accepted") toast("Memasang aplikasi…", "ok");
  } else if (isIOS) {
    openSheet("Pasang di <em>iPhone</em>", `
      <ol class="steps">
        <li><span class="steps__n">1</span><span>Ketuk tombol <b>Bagikan</b> ${ICON.share} di bilah Safari.</span></li>
        <li><span class="steps__n">2</span><span>Gulir lalu pilih <b>Tambahkan ke Layar Utama</b> ${ICON.plusSq}</span></li>
        <li><span class="steps__n">3</span><span>Ketuk <b>Tambah</b>. Arsip muncul sebagai aplikasi di layar utama.</span></li>
      </ol>`);
  }
}

function registerSW() {
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
  addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const offerUpdate = (w) => toast("Versi baru tersedia", "", {
        label: "Muat ulang", fn: () => w.postMessage("skipWaiting"),
      });
      if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w?.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) offerUpdate(w);
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
    } catch (err) { console.warn("[pwa] gagal daftar service worker:", err); }
  });
}
addEventListener("offline", () => toast("Kamu offline. Menampilkan data yang tersimpan"));
addEventListener("online", () => toast("Kembali online", "ok"));

// ============================================================
// Router
// ============================================================
let routeToken = 0;
let navPush = true;                // true = navigasi baru (scroll ke atas)
const viewMem = new Map();         // hash → {scroll, filter, q, ...}
const keyNow = () => location.hash || "#/";
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (a && !e.metaKey && !e.ctrlKey) navPush = true;
}, true);

window.addEventListener("hashchange", (e) => {
  const old = new URL(e.oldURL).hash || "#/";
  viewMem.set(old, { ...(viewMem.get(old) || {}), scroll: scrollY });
  route();
});

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "f" && parts.length > 1) return { view: "folder", ids: parts.slice(1) };
  if (parts[0] === "pantau" || parts[0] === "admin") return { view: "admin" };
  if (parts[0] === "laporan") return { view: "laporan", sub: parts[1] || "", ids: parts.slice(2) };
  if (parts[0] === "cari") return { view: "home", search: true };
  if (parts[0] === "arsip") return { view: "home" };
  return { view: "laporan", sub: "", ids: [] };          // #/ = pilih peran / beranda peran
}

function route() {
  const token = ++routeToken;
  const restore = !navPush;
  navPush = false;
  closeOverlays();
  let r = parseRoute();
  // Batasi halaman sesuai peran (laporan.js); arahkan ke beranda peran bila tidak berhak.
  const to = lpGate(r);
  if (to) { history.replaceState(null, "", to); r = parseRoute(); }
  applyRole();
  setActiveNav(r);
  const render = () => {
    if (!restore) scrollTo(0, 0);
    if (r.view === "folder") return viewFolder(r.ids, token, restore);
    if (r.view === "admin") return viewAdmin(token);
    if (r.view === "laporan") return viewLaporan(r, token, restore);   // laporan.js
    return viewHome(token, restore);
  };
  if (document.startViewTransition && !REDUCED && app.childElementCount) {
    document.startViewTransition(() => { render(); });
  } else render();
  if (r.search) { history.replaceState(null, "", "#/arsip"); setTimeout(() => openPalette(), 300); }
}

// Kembalikan posisi scroll bila kembali via tombol back.
function settle(token, restore) {
  if (token !== routeToken || !restore) return;
  const y = viewMem.get(keyNow())?.scroll;
  if (y) requestAnimationFrame(() => scrollTo(0, y));
}

// ============================================================
// Shell: nav, footer, kursor, shortcut
// ============================================================
let cats = [];
let brand = "Arsip";

async function bootShell() {
  folderName(ROOT).then((n) => {
    brand = pretty(n);
    names.set(ROOT, n);
    $(".nav__brand-full").textContent = brand;
    // Versi pendek utk layar sempit: "Youth Character Summit 2026" → "YCS 2026".
    const w = brand.split(/\s+/);
    const short = w.length > 2 ? w.filter((x) => !/^\d+$/.test(x)).map((x) => x[0]).join("").toUpperCase() + w.filter((x) => /^\d+$/.test(x)).map((x) => " " + x).join("") : brand;
    $(".nav__brand-short").textContent = short;
    document.title = `${brand} · Arsip Dokumentasi`;
    drawFoot();
  });
  syncInstallUI();
  registerSW();
  try {
    cats = await loadCats();
    drawNav();
    setActiveNav(parseRoute());
  } catch {}
}

// Peran aktif: "admin" | "ka" | "peserta" | "none" (dari laporan.js).
// Nav, dock & footer hanya menampilkan yang dibutuhkan peran itu.
let shellRole = null;
const isArsipRole = () => lpRole() === "admin";
function applyRole() {
  const role = lpRole();
  if (role === shellRole) return;
  shellRole = role;
  document.body.dataset.role = role;
  drawNav(); drawDock(); drawFoot();
}

function drawNav() {
  const role = lpRole();
  if (role === "ka" || role === "peserta") {
    $("#nav-links").innerHTML = `<a class="nav__link" href="#/" data-cat="laporan">Beranda</a>`
      + `<a class="nav__link" href="#/f/${esc(CAMERA_ID)}" data-cat="${esc(CAMERA_ID)}">Dokumentasi</a>`;
    return;
  }
  $("#nav-links").innerHTML = !isArsipRole() ? "" :
    `<a class="nav__link nav__link--lp" href="#/" data-cat="laporan">Laporan</a>`
    + `<a class="nav__link" href="#/arsip" data-cat="arsip">Arsip</a>`
    + cats.map((c) => `<a class="nav__link" href="#/f/${esc(c.id)}" data-cat="${esc(c.id)}">${esc(pretty(c.nama))}</a>`).join("");
}

function setActiveNav(r) {
  const cur = r.view === "folder" ? r.ids[0] : r.view === "laporan" ? "laporan" : r.view === "home" ? "arsip" : "";
  $$(".nav__link").forEach((a) => a.classList.toggle("is-active", a.dataset.cat === cur));
  $$("[data-dock]").forEach((b) => b.classList.toggle("is-on",
    (b.dataset.dock === "home" && r.view === "laporan")
    || (b.dataset.dock === "arsip" && r.view === "home") || (b.dataset.dock === "cats" && r.view === "folder")
    || (b.dataset.dock === "cam" && r.view === "folder")));
}

// Dock bawah (mobile). Admin: Laporan · Arsip · Kategori · Cari · Riwayat.
// Kakak/adek asuh: Beranda · Akun. Belum masuk: tidak ada dock.
function drawDock() {
  const item = (key, icon, lbl, href) => href
    ? `<a class="dock__item" href="${href}" data-dock="${key}">${icon}<span>${lbl}</span></a>`
    : `<button type="button" class="dock__item" data-dock="${key}">${icon}<span>${lbl}</span></button>`;
  const role = lpRole();
  $("#dock").innerHTML = role === "admin"
    ? item("home", ICON.upload, "Laporan", "#/") + item("arsip", ICON.home, "Arsip", "#/arsip")
      + item("cats", ICON.grid, "Kategori") + item("search", ICON.search, "Cari") + item("hist", ICON.clock, "Riwayat")
    : role === "none" ? ""
    : item("home", ICON.home, "Beranda", "#/") + item("cam", ICON.image, "Dokumentasi", `#/f/${CAMERA_ID}`) + item("akun", ICON.user, "Akun");
  setActiveNav(parseRoute());
}
$("#dock").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dock]"); if (!b) return;
  if (b.dataset.dock === "cats") openCatsSheet();
  if (b.dataset.dock === "search") openPalette();
  if (b.dataset.dock === "hist") openHistSheet();
  if (b.dataset.dock === "akun") openWhoSheet();          // laporan.js
});

function drawFoot() {
  const words = brand.split(/\s+/);
  const big = words.length > 1
    ? `${esc(words.slice(0, -1).join(" "))} <em>${esc(words[words.length - 1])}</em>`
    : `${esc(brand)}<em>.</em>`;
  $("#foot").innerHTML = `
    <div class="foot__big">${big}</div>
    <div class="foot__row mono">
      <span>© ${new Date().getFullYear()} · Sinkron langsung dari Google Drive</span>
      ${isArsipRole() ? `<a href="#/" class="foot__top">Laporan pose &amp; MV</a>
      <a href="#/arsip" class="foot__top">Arsip</a>
      <a href="#/pantau" class="foot__top">Pantau konten</a>
      <a href="https://drive.google.com/drive/folders/${esc(ROOT)}" target="_blank" rel="noopener" class="foot__top">Folder Google Drive ${ICON.external}</a>` : ""}
      <button type="button" class="foot__top mono" id="to-top">${ICON.back} Ke atas</button>
    </div>`;
  $("#to-top").addEventListener("click", () => scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" }));
}

// Nav: latar saat scroll, sembunyi saat scroll turun.
(() => {
  const nav = $("#nav");
  let lastY = 0;
  addEventListener("scroll", () => {
    const y = scrollY;
    nav.classList.toggle("is-scrolled", y > 8);
    nav.classList.toggle("is-hidden", y > 320 && y > lastY + 4 && !document.querySelector(".lb, .cmd, .sheet"));
    if (y < lastY - 4 || y < 320) nav.classList.remove("is-hidden");
    lastY = y;
  }, { passive: true });
})();

// Kursor kustom + gambar intip (desktop).
(() => {
  if (!FINE_POINTER || REDUCED) return;
  const cur = $("#cursor"), lbl = $(".cursor__lbl", cur), peek = $("#peek");
  let x = -100, y = -100, cx = x, cy = y, px = x, py = y;
  addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; cur.classList.add("is-on"); }, { passive: true });
  document.addEventListener("pointerleave", () => cur.classList.remove("is-on"));
  document.addEventListener("pointerover", (e) => {
    const t = e.target;
    const labeled = t.closest("[data-cursor]");
    const inFrame = t.closest(".lb__media iframe, .cmd__box");
    cur.classList.toggle("is-hidden", !!inFrame);
    cur.classList.toggle("is-label", !!labeled);
    lbl.textContent = labeled ? labeled.dataset.cursor : "";
    cur.classList.toggle("is-hover", !labeled && !!t.closest("a, button, input, select, label, [role=button]"));
    const pk = t.closest("[data-peek]");
    if (pk && pk.dataset.peek) { peek.style.backgroundImage = `url("${pk.dataset.peek}")`; peek.classList.add("is-on"); }
    else peek.classList.remove("is-on");
  });
  const tick = () => {
    cx += (x - cx) * 0.22; cy += (y - cy) * 0.22;
    px += (x - px) * 0.1; py += (y - py) * 0.1;
    cur.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
    const rot = Math.max(-12, Math.min(12, (x - px) * 0.15));
    peek.style.transform = `translate3d(${px - 130}px, ${py - 162}px, 0) rotate(${rot}deg) scale(${peek.classList.contains("is-on") ? 1 : .6})`;
    requestAnimationFrame(tick);
  };
  tick();
})();

// Shortcut global: Ctrl/⌘+K = palet cari, "/" = cari di halaman.
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if (!isArsipRole()) return;                              // cari arsip hanya untuk admin
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
  if (typing || document.querySelector(".lb, .cmd, .sheet")) return;
  if (e.key === "/") {
    e.preventDefault();
    const q = $("#q");
    q ? q.focus() : openPalette();
  }
});
$("#open-cmd").addEventListener("click", () => openPalette());

function closeOverlays() { $$(".lb, .cmd, .sheet").forEach((el) => el._close?.()); }

// ============================================================
// VIEW: Beranda
// ============================================================
async function viewHome(token, restore) {
  app.innerHTML = `
    <section class="hero">
      <span class="eyebrow mono fade" style="--d:100ms"><span class="live"></span> <span id="hero-eyebrow">Arsip dokumentasi · sinkron Google Drive</span></span>
      <h1 class="hero__title">
        <span class="line"><span style="--i:0">Setiap momen,</span></span>
        <span class="line"><span style="--i:1">tersimpan <em>rapi.</em></span></span>
      </h1>
      <div class="hero__foot">
        <div class="fade" style="--d:450ms">
          <p class="hero__lede">Telusuri <strong>foto &amp; video dokumentasi</strong> per kategori dan per orang. Lihat langsung di sini, unduh dengan satu ketukan. Tanpa login, tanpa buka Drive.</p>
          <div class="hero__cta">
            <a class="btn btn--accent" href="#/">${ICON.upload} Upload &amp; laporan</a>
            <a class="btn" href="#index">Jelajahi arsip ${ICON.arrow}</a>
            <button type="button" class="btn btn--ghost" id="hero-search">${ICON.search} Cari nama</button>
            <button type="button" class="btn btn--ghost" data-install hidden>${ICON.install} Pasang aplikasi</button>
          </div>
        </div>
        <div class="stats fade" style="--d:600ms" id="stats">
          ${["Kategori", "Folder", "Diperbarui"].map((l) =>
            `<div class="stat"><span class="stat__num">··</span><span class="stat__lbl mono">${l}</span></div>`).join("")}
        </div>
      </div>
    </section>
    <div class="marquee" id="marq" aria-hidden="true"></div>
    <section class="sec sec--hist" id="hist" hidden></section>
    <section class="sec" id="index" tabindex="-1">
      <div class="sec__head">
        <h2 class="sec__title">Indeks <em>kategori</em></h2>
        <span class="mono eyebrow" id="cat-count">Memuat…</span>
      </div>
      <ol class="cats" id="cats">
        ${[0, 1, 2, 3].map((i) => `
          <li><div class="cat cat--skel"><span class="cat__no mono">${pad(i + 1)}</span>
            <span class="cat__name"><span class="sk">&nbsp;</span></span><span></span><span></span></div></li>`).join("")}
      </ol>
    </section>`;

  $("#hero-search").addEventListener("click", () => openPalette());
  syncInstallUI();
  refreshHomeHist();
  app.querySelector('a[href="#index"]').addEventListener("click", (e) => {
    e.preventDefault();
    $("#index").scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" });
  });

  let list;
  try {
    list = cats.length ? cats : (cats = await loadCats());
  } catch (err) {
    if (token !== routeToken) return;
    $("#cats").innerHTML = `<li>${errorHTML(err)}</li>`;
    wireRetry(() => { forgetChildren(ROOT); viewHome(token, false); });
    return;
  }
  if (token !== routeToken) return;

  const catsEl = $("#cats");
  catsEl.innerHTML = list.length ? list.map((c, i) => `
    <li class="rv" style="--i:${i}">
      <a class="cat" href="#/f/${esc(c.id)}" data-id="${esc(c.id)}">
        <span class="cat__no mono">${pad(i + 1)}</span>
        <span class="cat__name"><span>${esc(pretty(c.nama))}</span><span>${esc(pretty(c.nama))}</span></span>
        <span class="cat__meta mono" data-meta>…</span>
        <span class="cat__arrow">${ICON.arrow}</span>
      </a>
    </li>`).join("")
    : `<li>${emptyHTML("Belum ada kategori.", "Buat subfolder di folder Drive induk untuk memulai.")}</li>`;
  $("#cat-count").textContent = `${pad(list.length)} kategori`;
  settle(token, restore);

  // Hitung isi tiap kategori + nama untuk marquee + gambar intip.
  const results = await Promise.all(list.map((c) => listChildren(c.id).catch(() => [])));
  if (token !== routeToken) return;
  let totalFolders = 0;
  const marqNames = [];
  results.forEach((items, i) => {
    const f = items.filter((x) => x.kind === "folder").length;
    const m = items.length - f;
    totalFolders += f;
    const meta = catsEl.querySelector(`[data-id="${list[i].id}"] [data-meta]`);
    if (meta) meta.textContent = [f && `${f} folder`, m && `${m} file`].filter(Boolean).join(" · ") || "kosong";
    items.filter((x) => x.kind === "folder").forEach((x) => marqNames.push(pretty(x.nama)));
  });
  const now = new Date();
  $("#stats").innerHTML = [
    [pad(list.length), "Kategori"],
    [fmtNum(totalFolders), "Folder"],
    [`${pad(now.getHours())}.${pad(now.getMinutes())}`, "Diperbarui"],
  ].map(([n, l]) => `<div class="stat"><span class="stat__num">${n}</span><span class="stat__lbl mono">${l}</span></div>`).join("");

  // Marquee: nama-nama acak (stabil per sesi).
  const uniq = [...new Set(marqNames)].sort((a, b) => hashNum(a) - hashNum(b)).slice(0, 28);
  if (uniq.length) {
    const run = uniq.map((n) => `<span class="marquee__item">${esc(n)}</span>`).join("");
    $("#marq").innerHTML = `<div class="marquee__track" style="--dur:${Math.max(40, uniq.length * 4)}s">${run}${run}</div>`;
  }

  // Gambar intip saat hover baris kategori (desktop).
  if (FINE_POINTER) list.forEach((c) => findCover(c.id, 2).then((url) => {
    const a = catsEl.querySelector(`[data-id="${c.id}"]`);
    if (a && url) a.dataset.peek = url;
  }));
}

// Isi ulang blok riwayat di beranda (bila beranda sedang tampil).
function refreshHomeHist() {
  const sec = $("#hist");
  if (!sec) return;
  const html = histHTML();
  sec.hidden = !html;
  sec.innerHTML = html ? `
    <div class="sec__head">
      <h2 class="sec__title">Lanjutkan <em>menjelajah</em></h2>
      <span class="mono eyebrow">${ICON.clock} Riwayat kamu</span>
    </div>${html}` : "";
  if (html) wireHist(sec, refreshHomeHist);
}

// ============================================================
// VIEW: Isi folder
// ============================================================
async function viewFolder(ids, token, restore) {
  const id = ids[ids.length - 1];
  const key = keyNow();
  const st = Object.assign({ filter: "all", q: "", letter: "", sort: "default", shown: PAGE, layout: "" },
    restore ? viewMem.get(key) : {});
  st.layout = st.layout || localStorage.getItem("arsip-layout") || "grid";
  const remember = () => viewMem.set(key, { ...(viewMem.get(key) || {}), ...st });

  const known = names.get(id);
  app.innerHTML = `
    <section class="fhead">
      <nav class="crumbs mono" id="crumbs" aria-label="Lokasi"></nav>
      <div class="fhead__row">
        ${known ? `<h1 class="fhead__title"><span class="line"><span>${esc(pretty(known))}</span></span></h1>`
                : `<div class="sk sk-title"></div>`}
        <span class="fhead__count" id="fcount"></span>
      </div>
      <div class="fhead__meta mono" id="fmeta"></div>
    </section>
    <div class="toolbar" id="toolbar">
      <label class="field-search">
        ${ICON.search}
        <span class="sr">Cari di folder ini</span>
        <input class="input" id="q" type="search" placeholder="Cari di folder ini…" autocomplete="off" value="${esc(st.q)}" />
        <kbd>/</kbd>
      </label>
      <div class="chips" id="chips"></div>
      <div class="toolbar__end">
        <div class="dd" id="sort"></div>
        <div class="seg" role="group" aria-label="Tampilan">
          <button type="button" data-layout="grid" aria-label="Grid" title="Grid">${ICON.grid}</button>
          <button type="button" data-layout="list" aria-label="Daftar" title="Daftar">${ICON.list}</button>
        </div>
        ${upArsip() ? `<button type="button" class="btn btn--accent btn--sm tb-up" data-upload>${ICON.upload}<span>Unggah</span></button>` : ""}
        <a class="ibtn" id="open-drive" href="https://drive.google.com/drive/folders/${esc(id)}" target="_blank" rel="noopener" title="Buka di Google Drive" aria-label="Buka di Google Drive">${ICON.external}</a>
      </div>
    </div>
    <div class="az" id="az" hidden></div>
    <div class="grid-wrap ${st.layout === "list" ? "is-list" : ""}" id="gwrap">
      <div class="tiles">${Array.from({ length: 10 }, () => `<div><div class="sk sk-tile"></div><div class="sk sk-line"></div></div>`).join("")}</div>
    </div>
    ${upArsip() ? `<button type="button" class="fab" data-upload aria-label="Unggah foto atau video">${ICON.upload}<span>Unggah</span></button>` : ""}`;


  // Breadcrumb (nama diambil dari cache / API).
  const drawCrumbs = () => {
    $("#crumbs").innerHTML = [isArsipRole() ? `<a href="#/arsip">Arsip</a>` : `<a href="#/">Beranda</a>`, ...ids.map((x, i) => {
      const nm = esc(pretty(names.get(x) || "…"));
      return i === ids.length - 1 ? `<span class="crumbs__cur" aria-current="page">${nm}</span>`
                                  : `<a href="#/f/${ids.slice(0, i + 1).map(esc).join("/")}">${nm}</a>`;
    })].join(`<span class="crumbs__sep">/</span>`);
  };
  drawCrumbs();
  Promise.all(ids.map(folderName)).then((nm) => {
    if (token !== routeToken) return;
    drawCrumbs();
    const title = pretty(names.get(id) || nm[nm.length - 1] || "Folder");
    const t = app.querySelector(".fhead__row > .sk-title");
    if (t) t.outerHTML = `<h1 class="fhead__title"><span class="line"><span>${esc(title)}</span></span></h1>`;
    document.title = `${title} · ${brand}`;
    trackFolder(ids);
  });

  let items;
  try {
    items = await listChildren(id);
  } catch (err) {
    if (token !== routeToken) return;
    $("#gwrap").innerHTML = errorHTML(err);
    wireRetry(() => { forgetChildren(id); viewFolder(ids, token, false); });
    return;
  }
  if (token !== routeToken) return;

  // --- Ringkasan ---
  const counts = { folder: 0, image: 0, video: 0, file: 0 };
  items.forEach((i) => counts[i.kind]++);
  $("#fcount").textContent = `(${fmtNum(items.length)})`;
  $("#fmeta").innerHTML = ([
    counts.folder && `<span><b>${counts.folder}</b> folder</span>`,
    counts.image && `<span><b>${counts.image}</b> foto</span>`,
    counts.video && `<span><b>${counts.video}</b> video</span>`,
    counts.file && `<span><b>${counts.file}</b> file lain</span>`,
  ].filter(Boolean).join("") || "<span>Folder kosong</span>")
    + `<a class="fhead__drive" href="https://drive.google.com/drive/folders/${esc(id)}" target="_blank" rel="noopener">Buka di Drive ${ICON.external}</a>`;

  // --- Chip filter (hanya jenis yg ada) ---
  const kinds = [["all", "Semua", items.length], ["folder", "Folder", counts.folder],
    ["image", "Foto", counts.image], ["video", "Video", counts.video], ["file", "Lainnya", counts.file]]
    .filter(([k, , n]) => k === "all" || n > 0);
  if (!kinds.some(([k]) => k === st.filter)) st.filter = "all";
  const chipsEl = $("#chips");
  chipsEl.innerHTML = kinds.length > 2 ? kinds.map(([k, l, n]) =>
    `<button type="button" class="chip ${st.filter === k ? "is-on" : ""}" data-filter="${k}" aria-pressed="${st.filter === k}">${l}<span class="chip__n">${n}</span></button>`).join("") : "";

  // --- Rel A–Z (bila banyak folder) ---
  const azEl = $("#az");
  const letters = [...new Set(items.filter((i) => i.kind === "folder").map((i) => firstLetter(i.nama)))].sort();
  if (counts.folder >= 24 && letters.length > 3) {
    azEl.hidden = false;
    azEl.innerHTML = letters.map((l) =>
      `<button type="button" data-letter="${l}" class="${st.letter === l ? "is-on" : ""}" aria-pressed="${st.letter === l}">${l}</button>`).join("");
  }

  $$("[data-layout]").forEach((b) => b.classList.toggle("is-on", b.dataset.layout === st.layout));

  const gwrap = $("#gwrap");
  let viewList = [];   // daftar non-folder (urutan tampil) utk lightbox
  let moreIO = null;

  function filtered() {
    let list = items;
    if (st.filter !== "all") list = list.filter((i) => i.kind === st.filter);
    if (st.letter) list = list.filter((i) => i.kind !== "folder" || firstLetter(i.nama) === st.letter);
    if (st.letter && st.filter === "all") list = list.filter((i) => i.kind === "folder");
    if (st.q.trim()) { const q = norm(st.q.trim()); list = list.filter((i) => norm(pretty(i.nama)).includes(q)); }
    if (st.sort !== "default") {
      const dir = st.sort === "za" ? -1 : 1;
      list = [...list].sort((a, b) =>
        ((a.kind === "folder") === (b.kind === "folder") ? 0 : a.kind === "folder" ? -1 : 1) || coll.compare(a.nama, b.nama) * dir);
    }
    return list;
  }

  function draw(animateFrom = 0) {
    moreIO?.disconnect();
    const list = filtered();
    const shown = list.slice(0, st.shown);
    viewList = list.filter((i) => i.kind !== "folder");
    const vIndex = new Map(viewList.map((it, k) => [it.id, k]));
    const folders = shown.filter((i) => i.kind === "folder");
    const others = shown.filter((i) => i.kind !== "folder");
    const base = `#/f/${ids.map(esc).join("/")}`;

    if (!list.length) {
      gwrap.innerHTML = items.length
        ? emptyHTML("Tidak ditemukan.", st.q ? `Tidak ada yang cocok dengan “${esc(st.q)}”.` : "Coba ubah filter.")
        : emptyHTML("Folder ini masih kosong.", upArsip()
          ? `Unggah foto atau video dari perangkat ini${FINE_POINTER ? ", atau seret file ke halaman ini" : ""}.`
          : "Konten yang diunggah ke folder Drive ini akan muncul otomatis.",
          upArsip() ? `<button type="button" class="btn btn--accent" data-upload>${ICON.upload} Unggah foto &amp; video</button>` : "");
      return;
    }
    let n = 0;
    const both = folders.length && others.length;
    gwrap.innerHTML =
      (folders.length ? `${both ? `<p class="block-lbl mono">Folder · ${folders.length}</p>` : ""}
        <div class="tiles">${folders.map((it) => {
          const k = n++;
          const hue = hashNum(it.nama) % 360;
          const ini = initials(it.nama);
          return `<a class="tile${k >= animateFrom ? " rv" : ""}" href="${base}/${esc(it.id)}" data-cover="${esc(it.id)}" data-cursor="Buka" style="--h:${hue}${k >= animateFrom ? `;--i:${Math.min(k - animateFrom, 14)}` : ""}">
            <span class="tile__art">
              <span class="tile__mono ${/^\d+$/.test(ini) ? "tile__mono--sans" : ""}">${esc(ini)}</span>
              <span class="tile__no mono">${pad(items.indexOf(it) + 1, 3)}</span>
              <span class="tile__go">${ICON.arrow}</span>
              ${hist.folders[it.id] ? `<span class="tile__seen mono" title="Pernah dibuka ${esc(ago(hist.folders[it.id].last))}">${ICON.clock}${hist.folders[it.id].count > 1 ? `${hist.folders[it.id].count}×` : "Dibuka"}</span>` : ""}
            </span>
            <span class="tile__name">${esc(pretty(it.nama))}</span>
          </a>`;
        }).join("")}</div>` : "") +
      (others.length ? `${both ? `<p class="block-lbl mono">File · ${viewList.length}</p>` : ""}
        <div class="media">${others.map((it) => mediaHTML(it, vIndex.get(it.id), n++, animateFrom)).join("")}</div>` : "") +
      (list.length > st.shown ? `
        <div class="more" id="more">
          <div class="more__bar"><i style="width:${(shown.length / list.length) * 100}%"></i></div>
          <span class="more__info mono">${shown.length} / ${list.length}</span>
          <button type="button" class="btn btn--sm" id="more-btn">Muat lebih banyak</button>
        </div>` : "");

    observeCovers(gwrap);
    const moreBtn = $("#more-btn");
    if (moreBtn) {
      const loadMore = () => { const from = st.shown; st.shown += PAGE; remember(); draw(from); };
      moreBtn.addEventListener("click", loadMore);
      if ("IntersectionObserver" in window) {
        moreIO = new IntersectionObserver((es) => { if (es[0].isIntersecting) loadMore(); }, { rootMargin: "600px 0px" });
        moreIO.observe(moreBtn);
      }
    }
  }

  // Klik kartu media → lightbox; tombol unduh → unduh.
  gwrap.addEventListener("click", (e) => {
    const dl = e.target.closest("[data-dl]");
    if (dl) { e.preventDefault(); downloadFile(dl.dataset.dl, dl.dataset.name, dl); return; }
    const hit = e.target.closest("[data-idx]");
    if (hit) openLightbox(viewList, +hit.dataset.idx, hit, UP_ON && isArsipRole() ? { side: {
      // Admin: hapus file dari arsip (masuk Sampah Drive).
      html: () => `<button type="button" class="qbtn qbtn--del" data-del title="Hapus file" aria-label="Hapus file ini">${ICON.trash}</button>`,
      click: async (ev, f) => {
        if (!ev.target.closest("[data-del]") || !(await lpTrash(f))) return;
        $(".lb")?._close?.(); forgetChildren(id); route();
      },
    } } : {});
  });

  // --- Kontrol toolbar ---
  const qEl = $("#q");
  qEl.addEventListener("input", debounce(() => { st.q = qEl.value; st.shown = PAGE; remember(); draw(); }, 120));
  qEl.addEventListener("change", () => trackSearch(qEl.value, names.get(id) || ""));
  qEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { qEl.value = ""; st.q = ""; remember(); draw(); qEl.blur(); }
    if (e.key === "Enter") { const first = gwrap.querySelector(".tile, [data-idx]"); first?.click(); }
  });
  chipsEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-filter]"); if (!b) return;
    st.filter = b.dataset.filter; st.shown = PAGE; remember();
    $$("[data-filter]", chipsEl).forEach((c) => { c.classList.toggle("is-on", c === b); c.setAttribute("aria-pressed", c === b); });
    draw();
  });
  azEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-letter]"); if (!b) return;
    st.letter = st.letter === b.dataset.letter ? "" : b.dataset.letter; st.shown = PAGE; remember();
    $$("[data-letter]", azEl).forEach((c) => { const on = c.dataset.letter === st.letter; c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", on); });
    draw();
  });
  dropdown($("#sort"), {
    label: "Urutkan",
    icon: ICON.sort,
    value: st.sort,
    options: [
      { value: "default", label: "Urutan Drive", icon: ICON.driveOrder },
      { value: "az", label: "Nama A–Z", icon: ICON.sortUp },
      { value: "za", label: "Nama Z–A", icon: ICON.sortDown },
    ],
    onChange: (v) => { st.sort = v; remember(); draw(); },
  });
  $$("[data-layout]").forEach((b) => b.addEventListener("click", () => {
    st.layout = b.dataset.layout; localStorage.setItem("arsip-layout", st.layout); remember();
    gwrap.classList.toggle("is-list", st.layout === "list");
    $$("[data-layout]").forEach((x) => x.classList.toggle("is-on", x === b));
  }));

  draw();
  settle(token, restore);
}

function mediaHTML(it, idx, n, animateFrom) {
  const label = it.kind === "image" ? "Foto" : it.kind === "video" ? "Video" : (extOf(it.nama) || "File");
  const t = thumbAt(it.thumb, 640);
  const tag = [it.kind === "video" && it.dur ? fmtDur(it.dur) : label, fmtSize(it.size)].filter(Boolean).join(" · ");
  const anim = n >= animateFrom ? ` rv" style="--i:${Math.min(n - animateFrom, 14)}` : "";
  return `
    <article class="m m--${it.kind}${anim}">
      <button type="button" class="m__hit" data-idx="${idx}" data-cursor="${it.kind === "video" ? "Putar" : "Lihat"}" aria-label="Lihat ${esc(it.nama)}"></button>
      <div class="m__art">
        ${t ? `<img src="${esc(t)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"
                onload="this.classList.add('is-in')" onerror="this.remove()">` : ""}
        <span class="m__ph">${it.kind === "file" ? `<span class="m__ext">${esc(extOf(it.nama) || "File")}</span>` : ICON[it.kind === "video" ? "play" : "image"]}</span>
        ${it.kind === "video" ? `<span class="m__play">${ICON.play}</span>` : ""}
        ${it.kind === "video" && it.dur ? `<span class="m__badge mono">${fmtDur(it.dur)}</span>` : ""}
      </div>
      <button type="button" class="m__dl" data-dl="${esc(it.id)}" data-name="${esc(it.nama)}" title="Unduh" aria-label="Unduh ${esc(it.nama)}">${ICON.download}</button>
      <div class="m__meta">
        <span class="m__name" title="${esc(it.nama)}">${esc(it.nama)}</span>
        <span class="m__tag mono">${esc(tag)}</span>
      </div>
    </article>`;
}

const emptyHTML = (big, txt, extra = "") =>
  `<div class="empty"><p class="empty__big">${big}</p><p class="empty__txt">${txt}</p>${extra}</div>`;
const errorHTML = (err) =>
  `<div class="empty"><p class="empty__big">Gagal memuat.</p><p class="empty__txt">${esc(err.message)}</p>
   <button type="button" class="btn btn--sm" data-retry>${ICON.refresh} Coba lagi</button></div>`;
function wireRetry(fn) { const b = $("[data-retry]"); if (b) b.addEventListener("click", fn); }

// ============================================================
// UNGGAH foto & video (tanpa login)
//   1. Apps Script (UPLOAD_ENDPOINT) membuat sesi resumable Drive.
//   2. Browser mengirim isi file langsung ke Google per potongan 16 MB
//      (progres per byte). Bila diblokir browser, otomatis lewat Apps
//      Script per potongan 4 MB.
//   3. Putus koneksi → posisi terakhir ditanyakan ke Google, lanjut
//      dari situ (tidak mulai dari nol).
//   4. Selesai → ukuran file di Drive dicocokkan dgn ukuran asli.
// ============================================================
const UP_ON = typeof UPLOAD_ENDPOINT === "string" && /^https:\/\/script\.google(usercontent)?\.com\//.test(UPLOAD_ENDPOINT);
const UP_MAX = (typeof UPLOAD_MAX_MB === "number" && UPLOAD_MAX_MB > 0 ? UPLOAD_MAX_MB : 4096) * 1024 * 1024;
const UP_CHUNK = 16 * 1024 * 1024;       // kirim langsung (kelipatan 256 KB)
const UP_PROXY_CHUNK = 4 * 1024 * 1024;  // lewat Apps Script
const UP_PAR = 3;                        // file paralel
const UP_TRIES = 6;
const EXT_MIME = {
  jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", avif: "image/avif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
  dng: "image/x-adobe-dng", cr2: "image/x-canon-cr2", cr3: "image/x-canon-cr3", nef: "image/x-nikon-nef",
  arw: "image/x-sony-arw", raf: "image/x-fuji-raf", orf: "image/x-olympus-orf", rw2: "image/x-panasonic-rw2",
  mp4: "video/mp4", m4v: "video/x-m4v", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  avi: "video/x-msvideo", "3gp": "video/3gpp", mts: "video/mp2t", m2ts: "video/mp2t", wmv: "video/x-ms-wmv",
  mpg: "video/mpeg", mpeg: "video/mpeg",
};
const UP_ACCEPT = "image/*,video/*," + Object.keys(EXT_MIME).map((e) => "." + e).join(",");
const WEB_IMG = /^image\/(jpeg|png|gif|webp|bmp)$/;   // wajib bisa dibaca browser

const up = {
  items: [],          // semua item di panel (antrian + selesai)
  proxy: false,       // true = kirim lewat Apps Script
  directOK: false,    // pernah sukses kirim langsung
  running: 0,
  open: !matchMedia("(max-width: 640px)").matches,
  speed: 0, lastBytes: 0, lastAt: 0, samples: 0,
  lock: null,
};
let upSeq = 0;

const mimeOf = (file) => {
  if (/^(image|video)\//.test(file.type)) return file.type;
  return EXT_MIME[extOf(file.name).toLowerCase()] || "";
};
const fmtEta = (s) => !isFinite(s) || s <= 0 ? "" : s < 60 ? `sisa ${Math.max(1, Math.round(s))} dtk`
  : s < 3600 ? `sisa ${Math.round(s / 60)} mnt` : `sisa ${Math.floor(s / 3600)} j ${Math.round((s % 3600) / 60)} mnt`;

// Pilih file lewat dialog bawaan (harus dipanggil dari klik pengguna).
function pickFiles(onPick, accept = UP_ACCEPT) {
  const inp = document.createElement("input");
  inp.type = "file"; inp.multiple = true; inp.accept = accept;
  inp.style.display = "none";
  inp.addEventListener("change", () => { const f = [...inp.files]; inp.remove(); if (f.length) onPick(f); });
  document.body.appendChild(inp);
  inp.click();
}

// Tujuan unggah = folder yang sedang dibuka.
// Unggah ke folder arsip (bukan laporan) hanya untuk admin.
const upArsip = () => UP_ON && isArsipRole();
function upTarget() {
  const r = parseRoute();
  if (r.view !== "folder" || !isArsipRole()) return null;
  const id = r.ids[r.ids.length - 1];
  return { id, ids: r.ids, nama: names.get(id) || "folder ini" };
}

// ---------- Tahap 1: tinjau sebelum unggah ----------
// destOverride = tujuan tetap dari halaman laporan: {id, ids, nama, only?: "video"}.
function openUploader(files, destOverride) {
  const dest = destOverride || upTarget();
  if (!dest || !UP_ON) return;
  const sheetOpen = $(".sheet--up");
  if (sheetOpen && sheetOpen._dest?.id === dest.id) { sheetOpen._add(files); return; }

  const pending = [];        // item yang sedang ditinjau
  const children = childData.get(dest.id) || [];
  const hasSub = !destOverride && children.some((c) => c.kind === "folder");   // laporan: tujuan sudah pasti
  const path = dest.ids.map((x) => pretty(names.get(x) || "…")).join(" / ");

  const html = `
    <div class="upr">
      <p class="upr__dest mono">${ICON.folder}<span>${esc(path)}</span></p>
      ${hasSub ? `<p class="upr__note">${ICON.alert}<span>Folder ini berisi subfolder. Pastikan ini tujuan yang benar, atau buka subfolder (mis. nama orang / Day) dulu.</span></p>` : ""}
      <div class="upr__drop" id="upr-drop" role="button" tabindex="0">
        <span class="upr__drop-ic">${ICON.upload}</span>
        <span>${FINE_POINTER ? "<b>Tambah file</b> atau seret ke sini" : "<b>Pilih foto / video</b> dari galeri"}</span>
        <span class="mono">Foto &amp; video · maks ${fmtSize(UP_MAX)} per file · bisa banyak sekaligus</span>
      </div>
      <div class="upr__grid" id="upr-grid"></div>
      <div class="upr__foot">
        <span class="upr__sum mono" id="upr-sum"></span>
        <button type="button" class="btn btn--accent" id="upr-go" disabled>Unggah</button>
      </div>
    </div>`;

  const sheet = openSheet(`Unggah ke <em>${esc(pretty(dest.nama))}</em>`, html, (el) => {
    el.classList.add("sheet--up");
    const grid = $("#upr-grid", el), sum = $("#upr-sum", el), go = $("#upr-go", el), drop = $("#upr-drop", el);

    const add = (list) => {
      let twin = 0;
      for (const file of list) {
        // File yang sama dipilih dua kali → lewati.
        if (pending.some((p) => p.file.name === file.name && p.file.size === file.size && p.file.lastModified === file.lastModified)) { twin++; continue; }
        const it = makeItem(file, dest, children);
        pending.push(it);
        grid.insertAdjacentHTML("beforeend", cardHTML(it));
        thumbQueue(it, () => { const c = grid.querySelector(`[data-k="${it.k}"]`); if (c) c.outerHTML = cardHTML(it); paintSum(); });
      }
      if (twin) toast(`${twin} file yang sama dilewati`);
      paintSum();
      grid.lastElementChild?.scrollIntoView({ block: "nearest", behavior: REDUCED ? "auto" : "smooth" });
    };
    el._add = add;
    el._dest = dest;

    const paintSum = () => {
      const ok = pending.filter(isSendable);
      const skip = pending.length - ok.length;
      const bytes = ok.reduce((n, p) => n + p.size, 0);
      sum.innerHTML = pending.length
        ? `<b>${ok.length}</b> siap · ${fmtSize(bytes) || "0 B"}${skip ? ` · <span class="is-warn">${skip} dilewati</span>` : ""}`
        : "Belum ada file dipilih";
      go.disabled = !ok.length;
      go.innerHTML = ok.length ? `Unggah ${ok.length} file ${ICON.arrow}` : "Unggah";
    };

    drop.addEventListener("click", () => pickFiles(add));
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickFiles(add); } });
    // Seret ke dalam sheet.
    el.addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); drop.classList.add("is-over"); } });
    el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) drop.classList.remove("is-over"); });
    el.addEventListener("drop", (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); drop.classList.remove("is-over"); add([...e.dataTransfer.files]); });

    grid.addEventListener("click", (e) => {
      const card = e.target.closest("[data-k]"); if (!card) return;
      const it = pending.find((p) => p.k === +card.dataset.k); if (!it) return;
      if (e.target.closest("[data-rm]")) {
        pending.splice(pending.indexOf(it), 1);
        if (it.thumb) URL.revokeObjectURL(it.thumb);
        card.classList.add("is-out"); setTimeout(() => card.remove(), REDUCED ? 0 : 220);
        paintSum(); return;
      }
      if (e.target.closest("[data-force]")) { it.force = true; card.outerHTML = cardHTML(it); paintSum(); return; }
      if (e.target.closest("[data-prev]")) previewLocal(it);
    });

    go.addEventListener("click", () => {
      const ok = pending.filter(isSendable);
      pending.filter((p) => !ok.includes(p)).forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb));
      pending.length = 0;
      el._close();
      enqueue(ok);
    });

    // Tutup tanpa unggah → bebaskan memori pratinjau.
    const close0 = el._close;
    el._close = () => { pending.forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb)); pending.length = 0; close0(); };
    add(files);
  });
  return sheet;
}

function makeItem(file, dest, children) {
  const mime = mimeOf(file);
  const kind = /^video\//.test(mime) ? "video" : /^image\//.test(mime) ? "image" : "file";
  const it = {
    k: ++upSeq, file, name: file.name, size: file.size, mime, kind,
    folderId: dest.id, ids: dest.ids, folderName: dest.nama,
    thumb: "", dur: 0, err: "", warn: "", dupe: false, force: false,
    status: "ready", sent: 0, cur: 0, session: "", tries: 0, xhr: null, note: "",
  };
  if (kind === "file") it.err = file.size === 0 && !file.type ? "Folder tidak bisa diunggah, pilih file di dalamnya" : "Bukan foto atau video";
  else if (dest.only === "video" && kind !== "video") it.err = "Folder ini khusus video";
  else if (dest.only === "image" && kind !== "image") it.err = "Folder ini khusus foto";
  else if (!file.size) it.err = "File kosong (0 byte)";
  else if (file.size > UP_MAX) it.err = `Terlalu besar (maks ${fmtSize(UP_MAX)})`;
  else if (children.some((c) => c.nama === file.name && (!c.size || c.size === file.size))) it.dupe = true;
  else if (up.items.some((u) => u.folderId === dest.id && u.name === file.name && u.size === file.size && u.status !== "failed" && u.status !== "canceled")) it.dupe = true;
  return it;
}
const isSendable = (it) => !it.err && (!it.dupe || it.force);
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");

function cardHTML(it) {
  const st = it.err ? "is-err" : it.dupe && !it.force ? "is-dupe" : it.warn ? "is-warn" : "is-ok";
  const art = it.thumb ? `<img src="${it.thumb}" alt="" decoding="async">`
    : `<span class="upc__ph">${it.kind === "video" ? ICON.play : it.kind === "image" ? ICON.image : ICON.file}<i class="mono">${esc(extOf(it.name) || "?")}</i></span>`;
  const msg = it.err ? `<span class="upc__msg">${ICON.alert}${esc(it.err)}</span>`
    : it.dupe && !it.force ? `<span class="upc__msg">Sudah ada di folder ini <button type="button" class="upc__force" data-force>Unggah juga</button></span>`
    : it.warn ? `<span class="upc__msg">${esc(it.warn)}</span>` : "";
  return `
    <figure class="upc ${st}" data-k="${it.k}">
      <button type="button" class="upc__art" data-prev ${it.kind === "file" ? "disabled" : ""} aria-label="Pratinjau ${esc(it.name)}">
        ${art}
        ${it.kind === "video" ? `<span class="upc__badge mono">${ICON.play}${it.dur ? fmtDur(it.dur * 1000) : "Video"}</span>` : ""}
        ${it.thumb === "" && it.status === "ready" && !it.err && it.kind !== "file" && !it.noPrev ? `<span class="upc__load">${ICON.spinner}</span>` : ""}
      </button>
      <button type="button" class="upc__x" data-rm aria-label="Hapus ${esc(it.name)} dari daftar">${ICON.close}</button>
      <figcaption>
        <span class="upc__name" title="${esc(it.name)}">${esc(it.name)}</span>
        <span class="upc__meta mono">${fmtSize(it.size) || "0 B"} · ${esc(extOf(it.name) || it.kind)}</span>
        ${msg}
      </figcaption>
    </figure>`;
}

// ---------- Pratinjau & validasi isi (2 paralel, thumbnail kecil) ----------
const thumbJobs = [];
let thumbBusy = 0;
function thumbQueue(it, done) {
  if (it.err || it.kind === "file") return;
  thumbJobs.push([it, done]);
  pumpThumbs();
}
function pumpThumbs() {
  while (thumbBusy < 2 && thumbJobs.length) {
    const [it, done] = thumbJobs.shift();
    thumbBusy++;
    makeThumb(it).catch(() => {}).finally(() => { thumbBusy--; done(); pumpThumbs(); });
  }
}
function canvasThumb(src, w, h) {
  const W = 360, s = Math.min(1, W / Math.max(w, h || 1));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob((b) => r(b ? URL.createObjectURL(b) : ""), "image/jpeg", .78));
}
async function makeThumb(it) {
  if (it.kind === "image") {
    try {
      const bmp = await createImageBitmap(it.file);
      it.thumb = await canvasThumb(bmp, bmp.width, bmp.height);
      bmp.close?.();
      return;
    } catch {}
    // Cadangan: <img> (mis. HEIC di Safari).
    const url = URL.createObjectURL(it.file);
    const ok = await new Promise((r) => {
      const im = new Image();
      im.onload = async () => { it.thumb = await canvasThumb(im, im.naturalWidth, im.naturalHeight).catch(() => ""); r(true); };
      im.onerror = () => r(false);
      im.src = url;
    });
    URL.revokeObjectURL(url);
    if (!ok) {
      if (WEB_IMG.test(it.mime)) it.err = "Gambar rusak atau tidak bisa dibaca";
      else { it.noPrev = true; it.warn = "Pratinjau tidak tersedia di browser ini (tetap bisa diunggah)"; }
    }
    return;
  }
  // Video: durasi + 1 frame sebagai sampul.
  const url = URL.createObjectURL(it.file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "metadata";
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error("timeout")), 10000);
      v.onloadedmetadata = () => {
        it.dur = isFinite(v.duration) ? v.duration : 0;
        v.currentTime = Math.min(1, (it.dur || 2) / 3);
      };
      v.onseeked = async () => { clearTimeout(t); it.thumb = await canvasThumb(v, v.videoWidth || 320, v.videoHeight || 180).catch(() => ""); res(); };
      v.onerror = () => { clearTimeout(t); rej(new Error("decode")); };
      v.src = url;
    });
    if (!v.videoWidth) { it.noPrev = true; it.warn = "Hanya audio / format tidak dikenali browser (tetap bisa diunggah)"; }
  } catch {
    it.noPrev = true;
    it.warn = "Tidak bisa diputar di browser ini (tetap bisa diunggah)";
  } finally {
    v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
  }
}

// Lihat file lokal sebelum diunggah.
function previewLocal(it) {
  const url = URL.createObjectURL(it.file);
  const el = document.createElement("div");
  el.className = "upv";
  el.innerHTML = `
    <div class="upv__bar"><span class="upv__name">${esc(it.name)}<i class="mono">${fmtSize(it.size)}</i></span>
      <button type="button" class="ibtn" data-x aria-label="Tutup pratinjau">${ICON.close}</button></div>
    <div class="upv__stage">${it.kind === "video"
      ? `<video src="${url}" controls autoplay playsinline></video>`
      : `<img src="${url}" alt="${esc(it.name)}">`}</div>`;
  document.body.appendChild(el);
  const close = () => { document.removeEventListener("keydown", onKey, true); el.remove(); URL.revokeObjectURL(url); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-x]") || e.target.classList.contains("upv__stage")) close(); });
  const m = $("img, video", el);
  m.addEventListener("error", () => { $(".upv__stage", el).innerHTML = `<p class="upv__na">Pratinjau tidak tersedia untuk format ini.<br><span class="mono">${esc(it.mime || extOf(it.name))}</span></p>`; });
  $("[data-x]", el).focus();
}

// ---------- Tahap 2: antrian & pengiriman ----------
function enqueue(list) {
  if (!list.length) return;
  list.forEach((it) => { it.status = "queued"; up.items.push(it); });
  if (!up.items.some((i) => i.status === "uploading")) { up.speed = 0; up.lastAt = 0; up.samples = 0; }
  up.open = up.open || list.length <= 3 || !matchMedia("(max-width: 640px)").matches;
  holdAwake(true);
  pumpUploads();
  paintUp(true);
}

function pumpUploads() {
  while (up.running < UP_PAR) {
    const it = up.items.find((i) => i.status === "queued");
    if (!it) break;
    up.running++;
    it.status = "uploading";
    runItem(it).finally(() => { up.running--; afterItem(it); pumpUploads(); });
  }
  paintUp(true);
}

const upErr = (msg, extra = {}) => Object.assign(new Error(msg), extra);

// XHR kecil dengan progres unggah.
function xhrSend(it, { method, url, headers = {}, body = null, onProgress }) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    it.xhr = x;
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    if (onProgress) x.upload.onprogress = (e) => onProgress(e.loaded, e.total);
    // Range hanya dibaca bila diizinkan CORS (hindari peringatan konsol).
    x.onload = () => { it.xhr = null; resolve({ status: x.status, text: x.responseText, range: /^range:\s*(.+)$/im.exec(x.getAllResponseHeaders())?.[1].trim() || "" }); };
    x.onerror = () => { it.xhr = null; reject(upErr("Koneksi terputus", { net: true })); };
    x.ontimeout = () => { it.xhr = null; reject(upErr("Waktu habis", { net: true })); };
    x.onabort = () => { it.xhr = null; reject(upErr("Dibatalkan", { aborted: true })); };
    x.send(body);
  });
}

// Panggil Apps Script (POST text/plain → tanpa preflight CORS).
async function gas(it, action, data, onProgress) {
  const r = await xhrSend(it, {
    method: "POST", url: UPLOAD_ENDPOINT,
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, ...data }), onProgress,
  });
  let d;
  try { d = JSON.parse(r.text); } catch { throw upErr(r.status >= 500 || !r.status ? "Server unggah sibuk" : "Server unggah tidak merespons dengan benar", { net: r.status >= 500 || !r.status }); }
  if (!d.ok) throw upErr(d.error || "Server unggah menolak", { fatal: true });
  return d;
}

// Hasil PUT ke sesi Drive → {done:file} | {next:offset}
function readPut(code, range, text, fallbackNext) {
  if (code === 200 || code === 201) {
    let file = text; if (typeof text === "string") { try { file = JSON.parse(text); } catch { file = {}; } }
    return { file: file || {} };
  }
  if (code === 308) {
    const m = /bytes=(\d+)-(\d+)/.exec(range || "");
    // Range tak terbaca (CORS) saat kirim langsung → anggap potongan diterima utuh.
    return { next: m ? +m[2] + 1 : (fallbackNext ?? 0) };
  }
  if (code === 404 || code === 410) throw upErr("Sesi unggah kedaluwarsa", { gone: true });
  if (code === 429 || code >= 500 || code === 0) throw upErr(`Google sibuk (${code})`, { net: true });
  throw upErr(`Ditolak Google (${code})`, { fatal: true });
}

async function sendChunk(it, start, end) {
  const len = end - start;
  const prog = (loaded, total) => { it.cur = start + Math.min(len, Math.round(len * (loaded / (total || 1)))); paintUp(); };
  if (!up.proxy) {
    try {
      const r = await xhrSend(it, {
        method: "PUT", url: it.session,
        headers: { "Content-Range": `bytes ${start}-${end - 1}/${it.size}` },
        body: it.file.slice(start, end),
        onProgress: (l) => prog(l, len),
      });
      const out = readPut(r.status, r.range, r.text, end);
      up.directOK = true;
      return out;
    } catch (err) {
      // Kirim langsung belum pernah berhasil → kemungkinan diblokir CORS/jaringan → pakai jalur Apps Script.
      if (err.net && !up.directOK && navigator.onLine) { up.proxy = true; throw upErr("Beralih ke jalur cadangan", { net: true, switched: true }); }
      throw err;
    }
  }
  const b64 = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(",")[1] || "");
    fr.onerror = () => rej(upErr("File tidak bisa dibaca dari perangkat", { fatal: true }));
    fr.readAsDataURL(it.file.slice(start, end));
  });
  const d = await gas(it, "chunk", { session: it.session, start, total: it.size, data: b64 }, prog);
  return readPut(d.code, d.range, d.file, end);
}

// Tanya Google sudah sampai byte ke berapa.
async function probe(it) {
  const d = await gas(it, "status", { session: it.session, total: it.size });
  return readPut(d.code, d.range, d.file, null);
}

async function runItem(it) {
  it.err = ""; it.note = "";
  for (;;) {
    if (it.status === "canceled") return;
    try {
      if (!it.session) {
        it.note = "Menyiapkan…"; paintUp(true);
        const d = await gas(it, "init", { folderId: it.folderId, name: it.name, mimeType: it.mime, size: it.size, origin: location.origin });
        it.session = d.session; it.sent = 0; it.cur = 0;
      }
      it.note = "";
      while (it.sent < it.size) {
        const end = Math.min(it.sent + (up.proxy ? UP_PROXY_CHUNK : UP_CHUNK), it.size);
        const r = await sendChunk(it, it.sent, end);
        if (r.file) return finishItem(it, r.file);
        it.sent = it.cur = Math.min(r.next, it.size);
        it.tries = 0;
      }
      const r = await probe(it);
      if (r.file) return finishItem(it, r.file);
      if (r.next >= it.size) throw upErr("Menunggu konfirmasi Google", { net: true });
      it.sent = it.cur = r.next;
    } catch (err) {
      if (it.status === "canceled" || err.aborted) return;
      if (err.fatal) return failItem(it, err.message);
      if (err.gone) { it.session = ""; it.sent = it.cur = 0; }
      if (!err.switched) {
        if (++it.tries > UP_TRIES) return failItem(it, `${err.message}. Coba lagi nanti.`);
        it.note = navigator.onLine ? `${err.message}, mencoba lagi (${it.tries}/${UP_TRIES})…` : "Menunggu koneksi internet…";
        paintUp(true);
        await waitRetry(1000 * 2 ** (it.tries - 1));
        if (it.status === "canceled") return;
      }
      // Sinkronkan posisi dgn Google sebelum lanjut.
      if (it.session) {
        try {
          const r = await probe(it);
          if (r.file) return finishItem(it, r.file);
          it.sent = it.cur = r.next;
        } catch (e) {
          if (e.gone) { it.session = ""; it.sent = it.cur = 0; }
          else if (e.fatal) return failItem(it, e.message);
        }
      }
    }
  }
}

// Tunggu jeda (maks 30 dtk) dan koneksi kembali online.
async function waitRetry(ms) {
  await sleep(Math.min(30000, ms) + Math.random() * 400);
  if (!navigator.onLine) await new Promise((r) => addEventListener("online", r, { once: true }));
}

function finishItem(it, file) {
  const got = file && file.size != null ? +file.size : null;
  it.sent = it.cur = it.size;
  if (got != null && got !== it.size) { it.session = ""; it.sent = it.cur = 0; return failItem(it, `Ukuran di Drive tidak cocok (${fmtNum(got)} dari ${fmtNum(it.size)} byte). Ulangi.`); }
  it.status = "done";
  it.driveId = file?.id || "";
  it.verified = got === it.size;
  it.note = "";
  paintUp(true);
}
function failItem(it, msg) {
  it.status = "failed"; it.err = msg; it.note = "";
  paintUp(true);
}
function cancelItem(it) {
  if (it.status !== "queued" && it.status !== "uploading") return;
  it.status = "canceled"; it.note = "";
  it.xhr?.abort();
  paintUp(true);
}
function retryItem(it) {
  if (it.status !== "failed" && it.status !== "canceled") return;
  it.status = "queued"; it.err = ""; it.tries = 0;
  holdAwake(true);
  pumpUploads();
}

// Setelah satu folder selesai semua → muat ulang isi folder itu.
function afterItem(it) {
  const fid = it.folderId;
  const busy = up.items.some((i) => i.folderId === fid && (i.status === "queued" || i.status === "uploading"));
  if (!busy) {
    const done = up.items.filter((i) => i.folderId === fid && i.status === "done" && !i.counted);
    if (done.length) {
      done.forEach((i) => { i.counted = true; });
      forgetChildren(fid);
      it.ids.forEach((x) => coverMem.delete(x)); saveCovers();
      dash.loaded = false; try { localStorage.removeItem(DASH_KEY); } catch {}
      if (typeof lpUploaded === "function") lpUploaded(it);   // laporan.js
      const here = upTarget()?.id === fid;
      if (here) refreshFolder();
      toast(`${done.length} file terunggah ke ${pretty(names.get(fid) || it.folderName)}`, "ok",
        here ? null : { label: "Lihat", fn: () => { location.hash = `#/f/${it.ids.join("/")}`; } });
    }
  }
  if (!up.items.some((i) => i.status === "queued" || i.status === "uploading")) holdAwake(false);
}

// Muat ulang tampilan folder tanpa kehilangan posisi scroll & filter.
async function refreshFolder() {
  const r = parseRoute();
  if (r.view !== "folder") return;
  const key = keyNow();
  try { await listChildren(r.ids[r.ids.length - 1]); } catch {}
  if (keyNow() !== key) return;
  viewMem.set(key, { ...(viewMem.get(key) || {}), scroll: scrollY });
  viewFolder(r.ids, ++routeToken, true);
}

// Layar tetap menyala & peringatan saat menutup tab selama mengunggah.
async function holdAwake(on) {
  try {
    if (on && !up.lock && "wakeLock" in navigator && document.visibilityState === "visible") {
      up.lock = await navigator.wakeLock.request("screen");
      up.lock.addEventListener("release", () => { up.lock = null; });
    } else if (!on && up.lock) { await up.lock.release(); up.lock = null; }
  } catch {}
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && up.items.some((i) => i.status === "uploading")) holdAwake(true);
});
addEventListener("beforeunload", (e) => {
  if (up.items.some((i) => i.status === "queued" || i.status === "uploading")) { e.preventDefault(); e.returnValue = ""; }
});

// ---------- Panel progres (realtime) ----------
let upPaintT = 0, upPaintRaf = 0;
function paintUp(now) {
  if (now) { cancelAnimationFrame(upPaintRaf); upPaintRaf = 0; return drawUp(); }
  if (upPaintRaf) return;
  const wait = Math.max(0, 120 - (performance.now() - upPaintT));
  upPaintRaf = requestAnimationFrame(() => setTimeout(() => { upPaintRaf = 0; drawUp(); }, wait));
}

function upStats() {
  const live = up.items.filter((i) => i.status !== "canceled");
  const total = live.reduce((n, i) => n + i.size, 0);
  const sent = live.reduce((n, i) => n + (i.status === "failed" ? 0 : i.cur), 0);
  const c = (s) => up.items.filter((i) => i.status === s).length;
  return { total, sent, done: c("done"), failed: c("failed"), active: c("uploading") + c("queued"), count: live.length };
}

function drawUp() {
  upPaintT = performance.now();
  let el = $("#upm");
  if (!up.items.length) { el?.remove(); return; }
  if (!el) {
    el = document.createElement("aside");
    el.id = "upm"; el.className = "upm";
    el.setAttribute("aria-label", "Unggahan");
    el.innerHTML = `
      <button type="button" class="upm__head" data-act="toggle">
        <span class="upm__ring"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle class="upm__ring-v" cx="18" cy="18" r="15.5" pathLength="100"/></svg><span class="upm__ring-ic"></span></span>
        <span class="upm__ttl"><b></b><span class="mono upm__sub"></span></span>
        <span class="upm__chev">${ICON.chevron}</span>
      </button>
      <div class="upm__bar"><i></i></div>
      <div class="upm__body">
        <ul class="upm__list" role="list"></ul>
        <div class="upm__foot"></div>
      </div>
      <p class="sr" aria-live="polite" id="upm-live"></p>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const it = up.items.find((i) => i.k === +b.closest("[data-k]")?.dataset.k);
      const act = b.dataset.act;
      if (act === "toggle") { up.open = !up.open; paintUp(true); }
      else if (act === "cancel" && it) cancelItem(it);
      else if (act === "retry" && it) retryItem(it);
      else if (act === "retry-all") up.items.filter((i) => i.status === "failed").forEach(retryItem);
      else if (act === "cancel-all") { if (confirm("Batalkan semua unggahan yang belum selesai?")) up.items.forEach(cancelItem); }
      else if (act === "clear") {
        up.items.filter((i) => i.status !== "queued" && i.status !== "uploading").forEach((i) => i.thumb && URL.revokeObjectURL(i.thumb));
        up.items = up.items.filter((i) => i.status === "queued" || i.status === "uploading");
        paintUp(true);
      } else if (act === "open" && it) location.hash = `#/f/${it.ids.join("/")}`;
    });
  }

  const s = upStats();
  const pct = s.total ? Math.min(100, Math.floor((s.sent / s.total) * 100)) : 0;
  // Kecepatan (rata-rata bergerak) & sisa waktu.
  const t = performance.now();
  if (s.active) {
    if (up.lastAt && t - up.lastAt >= 900) {
      const inst = Math.max(0, (s.sent - up.lastBytes) / ((t - up.lastAt) / 1000));
      up.speed = up.speed ? up.speed * .7 + inst * .3 : inst;
      up.lastBytes = s.sent; up.lastAt = t; up.samples++;
    } else if (!up.lastAt) { up.lastBytes = s.sent; up.lastAt = t; }
  } else { up.lastAt = 0; up.speed = 0; up.samples = 0; }
  // Kecepatan & sisa waktu baru ditampilkan setelah ≥3 sampel (stabil).
  const steady = up.samples >= 3 && up.speed > 1;
  const eta = steady ? (s.total - s.sent) / up.speed : Infinity;

  el.classList.toggle("is-open", up.open);
  el.classList.toggle("is-done", !s.active);
  el.classList.toggle("has-err", !!s.failed);
  $(".upm__head", el).setAttribute("aria-expanded", up.open);
  $(".upm__ring-v", el).style.strokeDasharray = `${s.active ? pct : 100} 100`;
  $(".upm__ring-ic", el).innerHTML = s.active ? `<span class="mono">${pct}</span>` : s.failed ? ICON.alert : ICON.check;
  $(".upm__ttl b", el).textContent = s.active
    ? `Mengunggah · ${s.done}/${s.count} selesai`
    : s.failed ? `${s.done} berhasil, ${s.failed} gagal` : `${s.done} file berhasil diunggah`;
  $(".upm__sub", el).textContent = s.active
    ? [`${pct}%`, `${fmtSize(s.sent) || "0 B"} / ${fmtSize(s.total)}`, steady && `${fmtSize(up.speed)}/s`, fmtEta(eta)].filter(Boolean).join(" · ")
    : `Terverifikasi di Google Drive${up.proxy ? " · jalur cadangan" : ""}`;
  $(".upm__bar i", el).style.width = `${s.active ? pct : 100}%`;

  // Baris per file (dibuat sekali, diperbarui di tempat).
  const ul = $(".upm__list", el);
  const seen = new Set();
  for (const it of up.items) {
    seen.add(String(it.k));
    let li = ul.querySelector(`[data-k="${it.k}"]`);
    if (!li) {
      li = document.createElement("li");
      li.className = "upi"; li.dataset.k = it.k;
      li.innerHTML = `
        <span class="upi__thumb">${it.thumb ? `<img src="${it.thumb}" alt="">` : it.kind === "video" ? ICON.play : ICON.image}</span>
        <span class="upi__main">
          <span class="upi__name" title="${esc(it.name)}">${esc(it.name)}</span>
          <span class="upi__sub mono"></span>
          <span class="upi__pb"><i></i></span>
        </span>
        <span class="upi__act"></span>`;
      ul.appendChild(li);
    }
    const p = it.size ? Math.min(100, (it.cur / it.size) * 100) : 0;
    li.className = `upi is-${it.status}`;
    $(".upi__pb i", li).style.width = `${it.status === "done" ? 100 : p}%`;
    const sub = it.status === "done" ? `${it.verified ? "Terverifikasi" : "Terkirim"} · ${fmtSize(it.size)} · ${pretty(it.folderName)}`
      : it.status === "failed" ? it.err
      : it.status === "canceled" ? "Dibatalkan"
      : it.status === "queued" ? `Menunggu · ${fmtSize(it.size)}`
      : it.note || `${Math.floor(p)}% · ${fmtSize(it.cur) || "0 B"} / ${fmtSize(it.size)}`;
    const subEl = $(".upi__sub", li);
    if (subEl.textContent !== sub) subEl.textContent = sub;
    const act = it.status === "uploading" || it.status === "queued"
      ? `<button type="button" class="upi__btn" data-act="cancel" aria-label="Batalkan ${esc(it.name)}" title="Batalkan">${ICON.close}</button>`
      : it.status === "failed" || it.status === "canceled"
        ? `<button type="button" class="upi__btn" data-act="retry" aria-label="Ulangi ${esc(it.name)}" title="Ulangi">${ICON.refresh}</button>`
        : `<button type="button" class="upi__btn upi__btn--ok" data-act="open" aria-label="Buka folder ${esc(pretty(it.folderName))}" title="Buka folder">${ICON.check}</button>`;
    const actEl = $(".upi__act", li);
    if (actEl.dataset.s !== it.status) { actEl.dataset.s = it.status; actEl.innerHTML = act; }
  }
  $$(".upi", ul).forEach((li) => { if (!seen.has(li.dataset.k)) li.remove(); });

  const foot = s.active
    ? `<button type="button" class="btn btn--sm btn--ghost" data-act="cancel-all">Batalkan semua</button>`
    : `${s.failed ? `<button type="button" class="btn btn--sm" data-act="retry-all">${ICON.refresh} Ulangi yang gagal</button>` : ""}
       <button type="button" class="btn btn--sm btn--ghost" data-act="clear">Tutup</button>`;
  const footEl = $(".upm__foot", el);
  const fkey = `${!!s.active}${s.failed}`;
  if (footEl.dataset.s !== fkey) { footEl.dataset.s = fkey; footEl.innerHTML = foot; }

  const live = !s.active ? (s.failed ? `${s.failed} file gagal diunggah` : "Semua unggahan selesai") : "";
  const liveEl = $("#upm-live", el);
  if (liveEl.textContent !== live) liveEl.textContent = live;
}

// Semua tombol [data-upload] → dialog pilih file → tinjau.
document.addEventListener("click", (e) => {
  if (upArsip() && e.target.closest("[data-upload]")) pickFiles(openUploader);
});

// ---------- Seret & lepas file ke halaman folder (desktop) ----------
(() => {
  if (!UP_ON) return;
  let depth = 0, overlay = null;
  const show = () => {
    const dest = upTarget();
    if (!dest || overlay) return;
    overlay = document.createElement("div");
    overlay.className = "drop";
    overlay.innerHTML = `<div class="drop__box"><span class="drop__ic">${ICON.upload}</span>
      <p class="drop__big">Lepas untuk <em>mengunggah</em></p>
      <p class="drop__to mono">ke ${esc(pretty(dest.nama))} · foto &amp; video</p></div>`;
    document.body.appendChild(overlay);
  };
  const hide = () => { depth = 0; overlay?.remove(); overlay = null; };
  addEventListener("dragenter", (e) => { if (!hasFiles(e) || $(".sheet--up")) return; depth++; show(); });
  addEventListener("dragleave", () => { if (--depth <= 0) hide(); });
  // Selalu cegah browser membuka file yang dilepas (pindah halaman).
  addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const had = !!overlay; hide();
    if (had && e.dataTransfer.files.length) openUploader([...e.dataTransfer.files]);
  });
})();

// ============================================================
// Lightbox (foto: gambar progresif; video & file lain: player Drive)
// ============================================================
// opts.side = {html(it) → tombol tambahan (mis. QC), click(e, it, rerender)} — dipakai laporan.js.
function openLightbox(list, start, opener, opts = {}) {
  if (!list.length) return;
  let i = start;
  const el = document.createElement("div");
  el.className = "lb";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Pratinjau file");
  const many = list.length > 1;
  el.innerHTML = `
    <div class="lb__top">
      <span class="lb__count mono" id="lb-count"></span>
      <span class="lb__name" id="lb-name"></span>
      <div class="lb__act">
        ${opts.side ? `<div class="lb__side" id="lb-side"></div>` : ""}
        <button type="button" class="ibtn" id="lb-dl" title="Unduh" aria-label="Unduh">${ICON.download}</button>
        <a class="ibtn" id="lb-open" target="_blank" rel="noopener" title="Buka di Google Drive" aria-label="Buka di Google Drive">${ICON.external}</a>
        <button type="button" class="ibtn" id="lb-close" title="Tutup (Esc)" aria-label="Tutup">${ICON.close}</button>
      </div>
    </div>
    <div class="lb__stage">
      ${many ? `<button type="button" class="lb__nav lb__nav--prev" id="lb-prev" aria-label="Sebelumnya">${ICON.back}</button>` : ""}
      <div class="lb__media" id="lb-media"></div>
      ${many ? `<button type="button" class="lb__nav lb__nav--next" id="lb-next" aria-label="Berikutnya">${ICON.fwd}</button>` : ""}
    </div>
    ${many && list.length <= 400 ? `<div class="lb__strip" id="lb-strip">${list.map((it, k) =>
      `<button type="button" class="lb__th" data-k="${k}" aria-label="${esc(it.nama)}">${it.thumb
        ? `<img src="${esc(thumbAt(it.thumb, 120))}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : (it.kind === "video" ? ICON.play : ICON.file)}</button>`).join("")}</div>` : "<div></div>"}`;
  document.body.appendChild(el);
  document.body.style.overflow = "hidden";

  const media = $("#lb-media", el), strip = $("#lb-strip", el), dlBtn = $("#lb-dl", el), side = $("#lb-side", el);
  side?.addEventListener("click", (e) => opts.side.click(e, list[i], () => { side.innerHTML = opts.side.html(list[i]); }));

  function show(k, dir = 1) {
    i = (k + list.length) % list.length;
    const it = list[i];
    $("#lb-count", el).textContent = `${pad(i + 1)} / ${pad(list.length)}`;
    $("#lb-name", el).textContent = it.nama;
    $("#lb-open", el).href = it.link;
    if (side) side.innerHTML = opts.side.html(it);
    media.style.setProperty("--dir", dir);
    media.classList.remove("is-enter"); void media.offsetWidth; media.classList.add("is-enter");
    if (it.kind === "image" && it.thumb) {
      media.innerHTML = `<img class="lb__hi" alt="${esc(it.nama)}" referrerpolicy="no-referrer">
        <img class="lb__low" src="${esc(thumbAt(it.thumb, 400))}" alt="" referrerpolicy="no-referrer">`;
      const hi = $(".lb__hi", media);
      hi.onload = () => hi.classList.add("is-in");
      hi.onerror = () => { if (list[i] === it) embed(it); };
      hi.src = thumbAt(it.thumb, 2000);
    } else embed(it);
    if (strip) {
      $$(".lb__th", strip).forEach((t) => t.classList.toggle("is-on", +t.dataset.k === i));
      strip.querySelector(".is-on")?.scrollIntoView({ inline: "center", block: "nearest", behavior: REDUCED ? "auto" : "smooth" });
    }
    // Pramuat tetangga.
    [list[i + 1], list[i - 1]].forEach((n) => { if (n?.kind === "image" && n.thumb) new Image().src = thumbAt(n.thumb, 2000); });
  }
  function embed(it) {
    media.innerHTML = `<div class="lb__load">${ICON.spinner}</div>
      <iframe src="https://drive.google.com/file/d/${esc(it.id)}/preview" title="${esc(it.nama)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
  }

  const close = () => {
    el.classList.add("is-out");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => { el.remove(); if (!$(".lb, .cmd")) document.body.style.overflow = ""; }, REDUCED ? 0 : 280);
    opener?.focus?.({ preventScroll: true });
  };
  el._close = close;
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight" && many) show(i + 1, 1);
    else if (e.key === "ArrowLeft" && many) show(i - 1, -1);
    else if (e.key === "Tab") { // jebak fokus di dialog
      const f = $$("button, a[href]", el).filter((x) => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener("keydown", onKey);
  $("#lb-close", el).addEventListener("click", close);
  $("#lb-prev", el)?.addEventListener("click", () => show(i - 1, -1));
  $("#lb-next", el)?.addEventListener("click", () => show(i + 1, 1));
  dlBtn.addEventListener("click", () => downloadFile(list[i].id, list[i].nama, dlBtn));
  strip?.addEventListener("click", (e) => { const t = e.target.closest("[data-k]"); if (t) show(+t.dataset.k, +t.dataset.k > i ? 1 : -1); });
  $(".lb__stage", el).addEventListener("click", (e) => { if (e.target.classList.contains("lb__stage") || e.target === media) close(); });

  // Geser (swipe) di layar sentuh.
  let sx = 0, sy = 0;
  media.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  media.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (many && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close();
  }, { passive: true });

  show(i);
  $("#lb-close", el).focus({ preventScroll: true });
}

// ============================================================
// Palet pencarian global (Ctrl/⌘+K): kategori + semua subfolder
// ============================================================
let paletteIndex = null;
function buildIndex() {
  if (!paletteIndex) {
    paletteIndex = (async () => {
      const list = cats.length ? cats : (cats = await loadCats());
      const groups = await Promise.all(list.map((c) => listChildren(c.id).catch(() => [])));
      const out = list.map((c) => ({ label: pretty(c.nama), sub: "Kategori", href: `#/f/${c.id}`, cat: true }));
      groups.forEach((items, k) => items.filter((x) => x.kind === "folder").forEach((x) =>
        out.push({ label: pretty(x.nama), sub: pretty(list[k].nama), href: `#/f/${list[k].id}/${x.id}` })));
      return out;
    })().catch((e) => { paletteIndex = null; throw e; });
  }
  return paletteIndex;
}

function openPalette(initial = "") {
  if ($(".cmd")) {
    const i = $(".cmd__input");
    if (initial) { i.value = initial; i.dispatchEvent(new Event("input")); }
    i?.focus(); return;
  }
  closeSheets();
  const el = document.createElement("div");
  el.className = "cmd";
  el.innerHTML = `
    <div class="cmd__box" role="dialog" aria-modal="true" aria-label="Cari">
      <div class="cmd__head">${ICON.search}
        <input class="cmd__input" type="search" enterkeyhint="search" placeholder="Cari nama peserta, pembimbing, hari…" autocomplete="off" spellcheck="false"
               role="combobox" aria-expanded="true" aria-controls="cmd-list" value="${esc(initial)}" />
        <kbd class="cmd__esc">Esc</kbd>
        <button type="button" class="cmd__cancel">Batal</button>
      </div>
      <div class="cmd__list" id="cmd-list" role="listbox"><div class="cmd__empty">${ICON.spinner}</div></div>
      <div class="cmd__foot mono"><span><kbd>↑</kbd><kbd>↓</kbd> pilih</span><span><kbd>Enter</kbd> buka</span><span><kbd>Esc</kbd> tutup</span></div>
    </div>`;
  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  const input = $(".cmd__input", el), listEl = $(".cmd__list", el);
  const prevFocus = document.activeElement;
  let index = [], results = [], sel = 0, ready = false;

  const close = () => {
    el.remove();
    if (!$(".lb, .sheet")) document.body.style.overflow = "";
    prevFocus?.focus?.({ preventScroll: true });
  };
  el._close = close;
  el.addEventListener("mousedown", (e) => { if (e.target === el) close(); });
  $(".cmd__cancel", el).addEventListener("click", close);

  const hl = (label, q) => {
    if (!q) return esc(label);
    const p = norm(label).indexOf(q);
    if (p < 0) return esc(label);
    return esc(label.slice(0, p)) + `<mark>${esc(label.slice(p, p + q.length))}</mark>` + esc(label.slice(p + q.length));
  };

  // Saat kotak cari kosong: riwayat perangkat ini + kategori.
  function suggestions() {
    const out = [];
    hist.searches.slice(0, 4).forEach((x) =>
      out.push({ type: "q", label: x.q, sub: x.scope ? pretty(x.scope) : "", group: "Pencarian terakhir" }));
    const recent = histRecent(4);
    recent.forEach((e) => out.push({ label: histTitle(e), sub: `${pretty(e.cat)} · ${ago(e.last)}`, href: histHref(e), group: "Terakhir dibuka", hist: true }));
    const seen = new Set(recent.map((e) => e.id));
    histFrequent(4).filter((e) => !seen.has(e.id)).forEach((e) =>
      out.push({ label: histTitle(e), sub: `${pretty(e.cat)} · ${e.count}×`, href: histHref(e), group: "Sering dibuka", hist: true }));
    index.filter((x) => x.cat).forEach((x) => out.push({ ...x, group: "Kategori" }));
    return out;
  }

  function render() {
    const q = norm(input.value.trim());
    results = !q ? suggestions()
      : index.filter((x) => norm(x.label).includes(q))
          .sort((a, b) => (norm(a.label).startsWith(q) ? 0 : 1) - (norm(b.label).startsWith(q) ? 0 : 1) || coll.compare(a.label, b.label))
          .slice(0, 60);
    sel = Math.min(sel, Math.max(0, results.length - 1));
    if (!results.length) {
      listEl.innerHTML = !ready ? `<div class="cmd__empty">${ICON.spinner}</div>`
        : `<div class="cmd__empty">Tidak ada yang cocok dengan “${esc(input.value)}”.</div>`;
      return;
    }
    let lastGroup = "";
    listEl.innerHTML = results.map((r, k) => {
      const head = !q && r.group !== lastGroup
        ? `<div class="cmd__group mono"><span>${esc(r.group)}</span>${r.group === "Pencarian terakhir" ? `<button type="button" class="cmd__clear" data-clear-q>Hapus</button>` : ""}</div>` : "";
      lastGroup = r.group;
      const ico = r.type === "q" || r.hist ? ICON[r.type === "q" ? "search" : "clock"] : esc(initials(r.label));
      const inner = `<span class="cmd__ico ${r.type === "q" || r.hist ? "cmd__ico--svg" : ""}">${ico}</span>
        <span class="cmd__lbl">${hl(r.label, q)}</span>
        <span class="cmd__sub mono">${esc(r.sub)}</span>`;
      const on = k === sel ? "is-on" : "";
      return r.type === "q"
        ? `${head}<button type="button" class="cmd__item ${on}" role="option" aria-selected="${k === sel}" data-k="${k}">${inner}</button>`
        : `${head}<a class="cmd__item ${on}" href="${r.href}" role="option" aria-selected="${k === sel}" data-k="${k}">${inner}</a>`;
    }).join("");
  }
  const move = (d) => {
    if (!results.length) return;
    sel = (sel + d + results.length) % results.length;
    $$(".cmd__item", listEl).forEach((a) => { const on = +a.dataset.k === sel; a.classList.toggle("is-on", on); a.setAttribute("aria-selected", on); });
    listEl.querySelector(".is-on")?.scrollIntoView({ block: "nearest" });
  };
  const choose = (k) => {
    const r = results[k]; if (!r) return;
    if (r.type === "q") { input.value = r.label; sel = 0; render(); input.focus(); return; }
    trackSearch(input.value);
    navPush = true; close(); location.hash = r.href;
  };
  input.addEventListener("input", () => { sel = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
    else if (e.key === "Escape") close();
  });
  listEl.addEventListener("mousemove", (e) => {
    const a = e.target.closest("[data-k]"); if (a && +a.dataset.k !== sel) { sel = +a.dataset.k; move(0); }
  });
  listEl.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-q]")) { clearHist("searches"); render(); input.focus(); refreshHomeHist(); return; }
    const it = e.target.closest("[data-k]"); if (!it) return;
    e.preventDefault();
    choose(+it.dataset.k);
  });

  render();              // riwayat tampil seketika, kategori menyusul
  input.focus();
  buildIndex().then((ix) => { index = ix; ready = true; if (el.isConnected) render(); })
    .catch((err) => { ready = true; if (!results.length) listEl.innerHTML = `<div class="cmd__empty">${esc(err.message)}</div>`; });
}

// ============================================================
// VIEW: Pantau konten — folder mana yg sudah/belum berisi
// ============================================================
const dash = {
  recursive: true, running: false, loaded: false,
  cats: [],                 // [{id, nama, folders:[{id,nama}]}]
  counts: new Map(),        // folderId → {files,images,videos,folders} | {failed:true}
  tab: "ringkasan", sort: { key: "no", dir: 1 }, q: "", onlyEmpty: false,
  done: 0, total: 0, at: 0,  // at = waktu hasil terakhir (ms)
};
const DASH_KEY = "arsip-dash";

// Simpan/muat hasil hitung terakhir (localStorage) → dashboard instan.
function saveDash() {
  try {
    localStorage.setItem(DASH_KEY, JSON.stringify({
      at: dash.at, recursive: dash.recursive, root: ROOT,
      cats: dash.cats.map((c) => ({ id: c.id, nama: c.nama, folders: c.folders.map((f) => ({ id: f.id, nama: f.nama, link: f.link })) })),
      counts: Object.fromEntries(dash.counts),
    }));
  } catch {}
}
function loadDash() {
  try {
    const d = JSON.parse(localStorage.getItem(DASH_KEY) || "null");
    if (!d || d.root !== ROOT) return false;
    Object.assign(dash, { at: d.at, recursive: d.recursive, cats: d.cats, counts: new Map(Object.entries(d.counts)), loaded: true });
    dash.total = dash.done = d.cats.reduce((n, c) => n + c.folders.length, 0);
    return true;
  } catch { return false; }
}

function viewAdmin(token) {
  app.innerHTML = `
    <section class="dash">
      <header class="dash__head">
        <div>
          <span class="eyebrow mono"><span class="live"></span> Pantau konten</span>
          <h1 class="dash__title">Pantau <em>konten.</em></h1>
        </div>
        <div class="dash__ctrl">
          <label class="switch"><input type="checkbox" id="dash-rec" ${dash.recursive ? "checked" : ""} /><span class="switch__ui"></span>Hitung subfolder</label>
          <button type="button" class="btn btn--sm" id="dash-reload">${ICON.refresh} Hitung ulang</button>
        </div>
      </header>
      <div class="dprog mono" id="dprog"></div>
      <nav class="dtabs" id="dtabs" aria-label="Tab dashboard"></nav>
      <div id="dbody"></div>
    </section>`;

  $("#dash-reload").addEventListener("click", () => runDash(true));
  $("#dash-rec").addEventListener("change", (e) => { dash.recursive = e.target.checked; runDash(true); });
  $("#dtabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    dash.tab = b.dataset.tab; dash.sort = { key: "no", dir: 1 }; dash.q = ""; dash.onlyEmpty = false;
    paintDash(true);
  });

  if (dash.loaded || dash.running || loadDash()) { $("#dash-rec").checked = dash.recursive; paintDash(true); }
  else runDash(false);
}

async function runDash(force) {
  if (dash.running) return;
  dash.running = true;
  dash.counts = new Map(); dash.done = 0;
  if (force) { childReq.clear(); childData.clear(); cats = []; paletteIndex = null; }
  paintDash(true);
  try {
    const list = await loadCats();
    cats = list;
    const groups = await Promise.all(list.map((c) => listChildren(c.id)));
    dash.cats = list.map((c, k) => ({ id: c.id, nama: pretty(c.nama), folders: groups[k].filter((x) => x.kind === "folder") }));
  } catch (err) {
    dash.running = false;
    const b = $("#dbody"); if (b) b.innerHTML = errorHTML(err);
    wireRetry(() => runDash(true));
    return;
  }
  const all = dash.cats.flatMap((c) => c.folders);
  dash.total = all.length;
  paintDash(true);
  await pool(all, 6, async (f) => {
    try { dash.counts.set(f.id, await countTree(f.id, dash.recursive)); }
    catch { dash.counts.set(f.id, { failed: true }); }
    dash.done++;
    schedulePaint();
  });
  dash.running = false;
  dash.loaded = true;
  dash.at = Date.now();
  saveDash();
  paintDash(false);
  toast("Penghitungan selesai", "ok");
}

let paintQueued = false;
function schedulePaint() {
  if (paintQueued) return;
  paintQueued = true;
  setTimeout(() => { paintQueued = false; paintDash(false); }, 180);
}

function catStats(c) {
  const s = { total: c.folders.length, filled: 0, empty: 0, wait: 0, failed: 0, files: 0, images: 0, videos: 0 };
  c.folders.forEach((f) => {
    const n = dash.counts.get(f.id);
    if (!n) return void s.wait++;
    if (n.failed) return void s.failed++;
    n.files > 0 ? s.filled++ : s.empty++;
    s.files += n.files; s.images += n.images; s.videos += n.videos;
  });
  s.pct = s.total ? Math.round((s.filled / s.total) * 100) : 0;
  return s;
}

// full=true → gambar ulang seluruh tab; false → hanya angka & tabel (input tetap fokus).
function paintDash(full) {
  const body = $("#dbody");
  if (!body || parseRoute().view !== "admin") return;

  const pct = dash.total ? Math.round((dash.done / dash.total) * 100) : 0;
  $("#dprog").innerHTML = dash.running
    ? `<span>Menghitung ${dash.done}/${dash.total || "…"}</span><div class="dprog__bar"><i style="width:${pct}%"></i></div><span>${pct}%</span>`
    : dash.loaded ? `<span>Data per ${dash.at ? new Date(dash.at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-"} · ${dash.total} folder${dash.recursive ? " · termasuk subfolder" : ""} · klik “Hitung ulang” untuk data terbaru</span>` : "";

  if (!dash.cats.length) {
    if (dash.running) body.innerHTML = `<div class="dgrid">${[0, 1, 2, 3].map(() => `<div class="sk" style="height:180px"></div>`).join("")}</div>`;
    return;
  }

  $("#dtabs").innerHTML = [["ringkasan", "Ringkasan", ""], ...dash.cats.map((c) => [c.id, c.nama, c.folders.length])]
    .map(([k, l, n]) => `<button type="button" class="dtab ${dash.tab === k ? "is-on" : ""}" data-tab="${esc(k)}">${esc(l)}${n !== "" ? `<span class="dtab__n">${n}</span>` : ""}</button>`).join("");

  if (dash.tab === "ringkasan") { body.innerHTML = summaryHTML(); wireSummary(body); return; }
  const cat = dash.cats.find((c) => c.id === dash.tab);
  if (!cat) { dash.tab = "ringkasan"; return paintDash(true); }
  if (full || !$("#dtbody")) { body.innerHTML = catTabHTML(cat); wireCatTab(cat); }
  else $("#dkpis").innerHTML = catKpis(cat);
  drawCatRows(cat);
}

const kpi = (num, lbl, accent) =>
  `<div class="kpi ${accent ? "kpi--accent" : ""}"><span class="kpi__num">${num}</span><span class="kpi__lbl mono">${lbl}</span></div>`;

function summaryHTML() {
  const stats = dash.cats.map((c) => ({ c, s: catStats(c) }));
  const T = stats.reduce((a, { s }) => {
    for (const k of ["total", "filled", "empty", "files", "images", "videos"]) a[k] += s[k];
    return a;
  }, { total: 0, filled: 0, empty: 0, files: 0, images: 0, videos: 0 });
  const pct = T.total ? Math.round((T.filled / T.total) * 100) : 0;

  const rank = [];
  dash.cats.forEach((c) => c.folders.forEach((f) => {
    const n = dash.counts.get(f.id);
    if (n && !n.failed) rank.push({ c, f, files: n.files });
  }));
  rank.sort((a, b) => b.files - a.files);
  const top = rank.filter((r) => r.files > 0).slice(0, 8);
  const maxR = Math.max(1, ...top.map((r) => r.files));
  const empties = rank.filter((r) => r.files === 0).sort((a, b) => coll.compare(a.c.nama, b.c.nama) || coll.compare(a.f.nama, b.f.nama));

  return `
    <div class="kpis">
      ${kpi(fmtNum(T.total), "Folder dipantau")}
      ${kpi(`${pct}<small>%</small>`, "Sudah berisi", true)}
      ${kpi(fmtNum(T.empty), "Masih kosong")}
      ${kpi(fmtNum(T.images), "Foto")}
      ${kpi(fmtNum(T.videos), "Video")}
    </div>
    <div class="dgrid">
      ${stats.map(({ c, s }) => `
        <button type="button" class="dcard" data-go="${esc(c.id)}">
          <div class="dcard__top"><span class="dcard__name">${esc(c.nama)}</span><span class="dcard__pct">${s.pct}%</span></div>
          <div class="bar"><i style="width:${s.pct}%"></i></div>
          <div class="dcard__row mono"><span><b>${s.filled}</b>/${s.total} berisi</span><span><b>${s.empty}</b> kosong</span><span><b>${fmtNum(s.files)}</b> file</span>${s.wait ? `<span>${s.wait} antre</span>` : ""}</div>
        </button>`).join("")}
    </div>
    <div class="panels">
      <section class="panel">
        <h3 class="panel__title">Belum ada konten</h3>
        <p class="panel__sub">Folder tanpa file${dash.recursive ? " (termasuk subfolder)" : ""}, perlu ditindaklanjuti.</p>
        ${empties.length ? `<ul class="todo">${empties.map((r) => `
          <li><span class="todo__dot"></span><a class="todo__name" href="#/f/${esc(r.c.id)}/${esc(r.f.id)}">${esc(pretty(r.f.nama))}</a><span class="todo__cat mono">${esc(r.c.nama)}</span></li>`).join("")}</ul>`
          : `<p class="dim">${dash.running ? "Menunggu hasil hitung…" : "Semua folder sudah berisi. Mantap."}</p>`}
      </section>
      <section class="panel">
        <h3 class="panel__title">Paling banyak file</h3>
        <p class="panel__sub">8 folder teratas lintas kategori.</p>
        ${top.length ? `<ol class="rank">${top.map((r) => `
          <li><span class="rank__name">${esc(pretty(r.f.nama))}<span class="mono">${esc(r.c.nama)}</span></span><span class="rank__val">${fmtNum(r.files)}</span>
          <div class="bar"><i style="width:${(r.files / maxR) * 100}%"></i></div></li>`).join("")}</ol>`
          : `<p class="dim">${dash.running ? "Menunggu hasil hitung…" : "Belum ada file yang terunggah."}</p>`}
      </section>
    </div>`;
}
function wireSummary(body) {
  $$("[data-go]", body).forEach((b) => b.addEventListener("click", () => { dash.tab = b.dataset.go; paintDash(true); }));
}

function catKpis(cat) {
  const s = catStats(cat);
  return `${kpi(s.total, "Folder")}${kpi(`${s.pct}<small>%</small>`, "Sudah berisi", true)}${kpi(s.empty, "Masih kosong")}${kpi(fmtNum(s.images), "Foto")}${kpi(fmtNum(s.videos), "Video")}`;
}
function catTabHTML(cat) {
  const th = (k, l, cls = "") => `<th ${k ? `data-sort="${k}"` : ""} class="${cls} ${dash.sort.key === k ? "is-sorted" : ""}">${l}${dash.sort.key === k && k !== "no" ? (dash.sort.dir > 0 ? " ↑" : " ↓") : ""}</th>`;
  return `
    <div class="kpis" id="dkpis">${catKpis(cat)}</div>
    <div class="dtool">
      <label class="field-search">${ICON.search}<span class="sr">Cari</span>
        <input class="input" id="dq" type="search" placeholder="Cari di ${esc(cat.nama)}…" autocomplete="off" value="${esc(dash.q)}" /></label>
      <button type="button" class="chip ${dash.onlyEmpty ? "is-on" : ""}" id="only-empty" aria-pressed="${dash.onlyEmpty}">Hanya yang kosong</button>
      <a class="btn btn--sm" href="#/f/${esc(cat.id)}" style="margin-left:auto">Lihat halaman publik ${ICON.arrow}</a>
    </div>
    <div class="tbl-wrap">
      <table class="tbl">
        <thead><tr>
          ${th("no", "No")}${th("nama", "Nama")}${th("images", "Foto", "td-num")}${th("videos", "Video", "td-num")}${th("files", "Total file", "td-num")}${th("folders", "Subfolder", "td-num")}${th("status", "Status")}<th></th>
        </tr></thead>
        <tbody id="dtbody"></tbody>
      </table>
    </div>`;
}
function wireCatTab(cat) {
  const dq = $("#dq");
  dq.addEventListener("input", debounce(() => { dash.q = dq.value; drawCatRows(cat); }, 120));
  $("#only-empty").addEventListener("click", (e) => {
    dash.onlyEmpty = !dash.onlyEmpty;
    e.currentTarget.classList.toggle("is-on", dash.onlyEmpty);
    e.currentTarget.setAttribute("aria-pressed", dash.onlyEmpty);
    drawCatRows(cat);
  });
  $$("th[data-sort]").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.sort;
    if (dash.sort.key === k) dash.sort.dir *= -1;
    else dash.sort = { key: k, dir: ["files", "images", "videos", "folders"].includes(k) ? -1 : 1 };
    paintDash(true);
  }));
}
function drawCatRows(cat) {
  const tbody = $("#dtbody");
  if (!tbody) return;
  const statusRank = (r) => (r.n == null ? 3 : r.n.failed ? 2 : r.n.files > 0 ? 1 : 0);
  let rows = cat.folders.map((f, i) => ({ i, f, n: dash.counts.get(f.id) }));
  if (dash.q.trim()) { const q = norm(dash.q.trim()); rows = rows.filter((r) => norm(pretty(r.f.nama)).includes(q)); }
  if (dash.onlyEmpty) rows = rows.filter((r) => r.n && !r.n.failed && r.n.files === 0);
  const { key, dir } = dash.sort;
  const val = (r) => (r.n && !r.n.failed ? r.n[key] : -1);
  rows.sort((a, b) =>
    key === "no" ? (a.i - b.i) * dir
    : key === "nama" ? coll.compare(a.f.nama, b.f.nama) * dir
    : key === "status" ? (statusRank(a) - statusRank(b)) * dir
    : (val(a) - val(b)) * dir || a.i - b.i);

  if (!rows.length) { tbody.innerHTML = `<tr><td colspan="8" class="dim" style="text-align:center;padding:40px">Tidak ada hasil.</td></tr>`; return; }
  const num = (r, k) => (!r.n ? `<span class="dim">…</span>` : r.n.failed ? `<span class="dim">-</span>` : fmtNum(r.n[k]));
  const status = (r) => !r.n ? `<span class="pill pill--wait">Antre</span>`
    : r.n.failed ? `<span class="pill pill--fail">Gagal dibaca</span>`
    : r.n.files > 0 ? `<span class="pill pill--ok">Berisi</span>` : `<span class="pill pill--empty">Kosong</span>`;
  tbody.innerHTML = rows.map((r) => `
    <tr>
      <td class="td-no">${pad(r.i + 1, 3)}</td>
      <td class="td-name">${esc(pretty(r.f.nama))}</td>
      <td class="td-num">${num(r, "images")}</td>
      <td class="td-num">${num(r, "videos")}</td>
      <td class="td-num">${num(r, "files")}</td>
      <td class="td-num">${num(r, "folders")}</td>
      <td>${status(r)}</td>
      <td class="td-act">
        <a class="btn btn--sm" href="#/f/${esc(cat.id)}/${esc(r.f.id)}">Buka ${ICON.arrow}</a>
        <a class="ibtn" style="width:36px;height:36px;display:inline-grid;vertical-align:middle" href="${esc(r.f.link)}" target="_blank" rel="noopener" title="Buka di Google Drive" aria-label="Buka di Google Drive">${ICON.external}</a>
      </td>
    </tr>`).join("");
}

// ============================================================
// Mulai — setelah semua skrip (termasuk laporan.js) termuat.
// ============================================================
const startApp = () => { bootShell(); route(); };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startApp, { once: true });
else startApp();
