// ============================================================
// data.js — Konfigurasi. Konten situs dibaca dari Google Drive
// (DRIVE_ROOT_ID).
// ============================================================

// Google API key (publik — batasi di Cloud Console: Drive API saja +
// HTTP referrer domain situs).
const GOOGLE_API_KEY = "AIzaSyApwL24EV6k8dzyajTEt_j6ii8WxXzF1Wg";

// Folder induk Google Drive (di-share "siapa saja yang punya link").
// Seluruh situs dibaca langsung dari sini: tiap subfolder = 1 kategori
// (mis. PESERTA, KAKAK PEMBIMBING, CAMERA, VIDEO CLIP). Tambah/ubah isi
// cukup di Drive — situs otomatis ikut, tanpa input manual.
// https://drive.google.com/drive/folders/1ttQxMOuf6slhYsPZnhKgMX0iBqljANTe
const DRIVE_ROOT_ID = "1ttQxMOuf6slhYsPZnhKgMX0iBqljANTe";

// ------------------------------------------------------------
// UNGGAH langsung dari situs (opsional, tanpa login).
// Isi dengan URL Web App Google Apps Script (…/exec) hasil deploy
// apps-script/Code.gs (langkah ada di bagian atas file itu).
// Kosong = tombol unggah disembunyikan, situs hanya untuk melihat.
// ------------------------------------------------------------
const UPLOAD_ENDPOINT = "https://script.google.com/macros/s/AKfycbzjogjlGhRbD_gll84yrbw2PXmUdMHCbxNGasvE82QkmNLgHL0Dw2Vklg0wWBnO03iv/exec";
// Batas ukuran per file (MB). Samakan dengan MAX_MB di Code.gs.
const UPLOAD_MAX_MB = 4096;

// Folder CAMERA (dokumentasi). Kakak asuh & adek asuh boleh MELIHAT dan
// MENGUNDUH isinya (tanpa unggah); folder arsip lain hanya untuk admin.
const CAMERA_ID = "18Y8TmJBoMeljwqIDeMxrnaZq0azfuW26";

// Folder PESERTA: dokumentasi harian tiap adek asuh.
//   PESERTA / <Nama Adek Asuh> / Day 01 … Day NN / {FOTO, VIDEO}
// Day aktif = day pertama yang belum lengkap → tampil paling atas sebagai to-do.
// Syarat "lengkap" diatur admin (tab Harian); bawaan: minimal 1 file.
const PESERTA_ID = "1JYIuN7oNTG9bmZ5coNbo5wXwAmyDC3e7";

// ------------------------------------------------------------
// LAPORAN (#/laporan) — POSE & VIDEO CLIP. Samakan ID dgn Code.gs.
//   POSE / <Nama Adek Asuh> / MENGARAHKAN POSE  (video KA mengajarkan pose)
//                           / BERPOSE           (video adek asuh berpose)
//   VIDEO CLIP / <Nama KA> / HASIL CLIP         (footage MV, dihitung)
//                          / LAGU               (lagu, tidak dihitung)
//   KAKAK PEMBIMBING / <Nama KA> / Day 01 … Day NN / {FOTO, VIDEO}
//                                               = daftar KA + dokumentasi harian KA
// Pembagian KA → adek asuh diatur admin di web (disimpan di properti
// folder adek asuh). 1 pose = 1 video mengarahkan + 1 video berpose.
// ------------------------------------------------------------
const POSE_ID = "1bfCkLjlrpFFPaHQCyOf_J9fdXTdz1MwG";
const MV_ID = "1fPG27ssb4ZkSv3BlyKLe2Iiikknq5ySs";
const KA_ID = "1FAx96cs7NfCM-HpZckBYxEsi1yZ-EDQK";
const SUB_AJAR = "MENGARAHKAN POSE";
const SUB_POSE = "BERPOSE";
// Tingkatan pose per adek asuh (yang lolos QC).
const POSE_TIERS = [7, 15, 20];
// Minimal footage MV per KA.
const MV_MIN = 30;
// Dokumentasi harian mengikuti tanggal (WIB): DAY1_DATE = Day 01, besoknya Day 02, dst.
// Day hari ini = tugas; day lalu yang kosong = "Terlambat" (masih bisa diisi);
// day yang belum tiba terkunci.
const DAY1_DATE = "2026-12-23";
// Jumlah folder Day yang dibuat saat admin menambah adek asuh (Day 01 … Day 11).
const DAY_COUNT = 11;

// Batas akhir semua upload laporan (pose, MV, dokumentasi harian). Akhir hari, WIB.
const DEADLINE = "2027-01-02T23:59:59+07:00";
