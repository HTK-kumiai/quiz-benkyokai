# Souzai Kako

Mode utama proyek ini sekarang adalah frontend statis di Cloudflare Workers (static assets + API soal berlogin) dengan autentikasi dan penyimpanan skor memakai Supabase.

## Struktur Folder

- `public/` — file frontend yang disajikan ke browser
- `public/assets/` — CSS, JavaScript, dan gambar
- `public/data/question-bank/categories.json` — manifest kategori (judul saja, tanpa soal)
- `data/question-bank/` — bank soal JSON, di luar `public/` agar tidak bisa diunduh tanpa login
- `worker/` — API `/api/questions/<kategori>` yang memeriksa login Supabase sebelum menyajikan soal
- `data/` — data lokal untuk mode server/dev lama
- `server/` — server Node.js lokal untuk testing tanpa Cloudflare Pages
- `scripts/` — utilitas konversi dan builder soal
- `docs/` — dokumentasi dan template
- `source/` — file sumber mentah seperti Excel
- `archive/` — file cadangan lama yang tidak dipakai aplikasi aktif
- `config/` — file konfigurasi terpisah
- `public/config/` — konfigurasi frontend yang ikut dideploy

## Jalur Pakai

### Produksi

- deploy sebagai Cloudflare Worker: `public/` sebagai static assets, `worker/index.js` sebagai API soal
- pakai Supabase untuk login, profil, dan skor (bank soal tidak lagi di Supabase)

Pengaturan Cloudflare Workers Builds:

- Build command: `bash scripts/cloudflare-build.sh`
- Deploy command: `npx wrangler versions upload`
- Root directory: root repository

Panduan:

- Setup Supabase: `docs/setup-supabase.md`
- Tambah bidang dan soal: `docs/manage-categories-and-questions.md`

### Testing Lokal

Jalankan server lokal:

```bash
node server/app-server.js
```

Lalu buka:

- `http://localhost:3000/`
- `http://localhost:3000/admin.html`

## Panduan Tambahan

- Penambahan bidang dan soal: `docs/manage-categories-and-questions.md`
- Deploy Docker + cloudflared: `docs/deploy-ubuntu-docker.md`
- Setup Supabase: `docs/setup-supabase.md`
