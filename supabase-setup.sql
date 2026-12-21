-- ============================================================
-- Jalankan SEKALI di Supabase Dashboard → SQL Editor.
-- Membuat tabel `entries` + RLS terbuka (read & write via anon key).
-- ============================================================

create table if not exists public.entries (
  id        bigint generated always as identity primary key,
  nama      text not null,
  link      text not null,
  tipe      text not null check (tipe in ('panitia', 'peserta')),
  created_at timestamptz default now()
);

-- Indeks bantu filter + urutan stabil
create index if not exists entries_tipe_idx on public.entries (tipe, id);

-- Aktifkan RLS
alter table public.entries enable row level security;

-- RLS TERBUKA: siapa pun (anon) boleh read + write.
-- CATATAN: ini berarti data dapat dibaca/ditulis siapa saja yg punya anon key.
drop policy if exists "anon read"   on public.entries;
drop policy if exists "anon write"  on public.entries;
drop policy if exists "anon update" on public.entries;
drop policy if exists "anon delete" on public.entries;

create policy "anon read"   on public.entries for select using (true);
create policy "anon write"  on public.entries for insert with check (true);
create policy "anon update" on public.entries for update using (true) with check (true);
create policy "anon delete" on public.entries for delete using (true);

-- Seed data dummy (panitia 1..10, peserta 1..10) — hanya jika tabel kosong
insert into public.entries (nama, link, tipe)
select
  t.label || ' ' || g.n,
  'https://drive.google.com/drive/folders/contoh-' || t.label || '-' || g.n,
  t.label
from (values ('panitia'), ('peserta')) as t(label)
cross join generate_series(1, 10) as g(n)
where not exists (select 1 from public.entries);
