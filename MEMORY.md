# Memory Proyek - Souzai Kako

Tanggal catatan: 7 Desember 2026

## Lokasi Repo

Repo aktif:

```text
/mnt/data/1-Projects/sozai-kako/souzai-kako
```

## Catatan Workflow

- Untuk bidang baru berikutnya, baca `AGENTS.md` dan `MEMORY.md` terlebih dahulu.

- Masukkan soal yang sudah diproses ke `sudah-proses/`.

## Milestone: Menambahkan Semua Bidang Ujian

- Total bidang pada `DAFTAR-BIDANG.md`: 23.
- Pembagian pekerjaan: 16 sesi, satu bidang per sesi sesuai `TAMBAH-BIDANG.md`.

### Pembagian Phase

1. 育林 + 養豚 (finish)
2. とび + 型枠工事 (finish)
3. 鉄筋組立 + 溶接
4. パン製造 + 加熱生水産加工
5. 缶詰 + 牛豚部分肉製造
6. 食鳥処理加工 + 介護
7. 機械製材 + 自動車整備
8. 射出成形 + 製本
9. Audit dan pelengkapan bidang yang sudah ada
10. Normalisasi kategori, pemetaan, dan metadata
11. Pembaruan UI serta filter bidang/level
12. Validasi menyeluruh dan dokumentasi

## Status Terbaru

- Kunsei: 50 soal `shokyu` tahun 2024 ditambahkan dari teks tiga PDF yang dikirim user; 35 soal `senmonkyu` tetap. Duplikat antar-PDF dicegah. PDF asli tidak ditemukan di `soal-asli/`, sehingga belum dapat dipindahkan ke `sudah-proses/`. Validator question bank dan Cloudflare build lulus.
- とび: 20 soal shokyu dimasukkan ke `questions-tobi.json`; sumber belum dipindahkan karena masih ada berkas DOC/PDF dan draf perlu audit.
- 型枠工事: 20 soal shokyu dimasukkan ke `questions-katawaku-koji.json`; empat sumber tetap di `soal-asli/` karena tiga set tambahan belum diproses penuh dan perlu audit transkripsi.
- 13 bidang resmi yang belum memiliki kategori telah ditambahkan ke `categories.json` beserta file JSON kosong: 鉄筋組立、溶接、パン製造、加熱生水産加工、調味加工品製造、缶詰、牛豚部分肉製造、食鳥処理加工、介護、機械製材、自動車整備、射出成形、製本.
- Sumber soal untuk bidang-bidang baru belum ditemukan di `soal-asli/`; file JSON sengaja masih kosong.
- Validator question bank dan Cloudflare build lulus setelah penambahan kategori.

#### Setiap 1 phase tercapai

Tambahkan finish di samping pembagian phase. Contoh 育林 + 養豚 (finish). Kemudian, tambahkan selanjutnya di samping phase berikutnya, contoh とび + 型枠工事 (berikutnya)

## Status 7 Desember 2026

- 調味加工品製造 (Choumi Kako): 85 soal `shokyu` ditambahkan dari `soal-asli/` — 20 soal tahun 2020, 45 soal tahun 2025, 20 soal tahun 2026. Sumber masih di `soal-asli/` karena pemindahan berkas biner belum bisa dilakukan lewat jalur push yang tersedia; pindahkan manual ke `sudah-proses/` bila sempat. Kunci jawaban ditentukan dari isi pernyataan karena dokumen sumber tidak mencantumkan kunci.
- Pembersihan data: 45 duplikat dalam set kategori+level+tahun yang sama dihapus (entri pertama dipertahankan, id tidak dinomori ulang); reading Shisetsu Engei yang kosong dilengkapi; 3 terjemahan Shisetsu Engei dilengkapi; reading yang mengandung angka digit ditulis cara bacanya; 22 soal Shisetsu Engei yang tahun sumbernya tidak diketahui diubah dari tahun placeholder 2000 menjadi `year: null`.
- Total bank soal lokal: 1.512 soal dalam 24 kategori (12 kategori terisi, 12 masih kosong).
- Validator diperketat: reading/terjemahan/penjelasan wajib non-kosong, reading tidak boleh mengandung digit, duplikat dalam set yang sama ditolak, year harus `null` atau 2010-2100.
- Supabase: jalankan `sql/migration-year-nullable.sql` sekali di SQL Editor agar kolom `question_bank.year` menerima `null` sebelum sinkronisasi JSON ke Supabase.

- Bank soal ditutup: JSON soal dipindah dari `public/data/question-bank/` ke `data/question-bank/`, disajikan Worker lewat `/api/questions/<kategori>` hanya untuk user login yang approved (atau admin). Frontend/admin tidak lagi membaca JSON statis, localStorage soal, atau fallback hardcode; panel admin soal read-only. Repo perlu diubah jadi private manual di GitHub Settings. Tabel Supabase `question_bank` tidak lagi dipakai aplikasi.
