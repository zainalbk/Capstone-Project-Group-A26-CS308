# Tewiwi Bakehouse Management API

Prototype backend untuk manajemen pesanan, kuota pengiriman, stok bahan baku, resep, omzet, komisi, autentikasi, dan integrasi AI.

## Teknologi

- Node.js dan Express
- SQLite untuk lokal dan pengujian; PostgreSQL untuk Netlify
- Supabase Storage untuk gambar publik dan bukti pembayaran privat
- JWT dan bcrypt
- Zod untuk validasi request
- Frontend responsif vanilla HTML/CSS/JavaScript yang disajikan oleh Express

## Persiapan

```powershell
npm.cmd install
Copy-Item .env.example .env
# Set JWT_SECRET to a fresh value from:
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
npm.cmd run migrate
# For a local demo only; never run this in production.
npm.cmd run seed
npm.cmd start
```

Paste the generated random value into `JWT_SECRET` in `.env`. For a real installation, set a unique `OWNER_EMAIL` and `OWNER_PASSWORD` (at least 16 characters) and run `npm.cmd run bootstrap:owner`; do not run the demo seed. Server default: `http://localhost:3000`. Etalase menu tersedia di `/`, formulir pesanan pelanggan di `/pesan.html`, dan dashboard operasional melalui tombol masuk. `/health` memeriksa kesehatan API dan `/api-info` menampilkan informasi layanan.

Dashboard menyediakan ringkasan operasional, input dan perubahan pesanan, jadwal rutin Selasa/Jumat serta tanggal khusus, pratinjau kuota, katalog menu yang dapat ditambah dan diedit (nama, kategori, harga, deskripsi, foto, dan kuota), pengaturan foto utama beranda, stok dan resep bahan, omzet kotor/bersih, pengelolaan komisi karyawan, serta ringkasan dan prediksi permintaan. Riwayat ringkasan operasional disimpan permanen dan dibatasi satu ringkasan per hari (WIB); jika sudah ada, dashboard memakai ringkasan tersimpan tanpa membuat panggilan AI baru. Foto utama beranda dan foto menu menerima JPG, PNG, atau WebP hingga 2 MB dan ditampilkan pada etalase publik; jika foto utama belum diunggah, area tersebut menampilkan “gambar kosong”. Formulir pesanan pelanggan menghitung total berdasarkan harga produk di database, menerima bukti pembayaran JPG/PNG/WebP/PDF maksimal 10 MB, dan menyimpan bukti di luar direktori publik agar hanya staf terautentikasi yang dapat melihatnya. Seed demo menambahkan 12 minggu data penjualan sintetis pada Selasa/Jumat. Prediksi lokal memasang regresi linear pada histori 12 pekan untuk hari pengiriman yang sama; layanan ML dan Generative AI eksternal dapat dikonfigurasi melalui environment, dengan fallback lokal saat belum dikonfigurasi. Data kosong ditandai secara eksplisit.

## Status terhadap Project Plan

| Fitur/hasil kerja | Status implementasi |
|---|---|
| Pesanan, jadwal Selasa/Jumat/custom, validasi kuota produk | Tersedia; kuota disimpan per produk dan diuji dengan skenario Paket Alit 15 + 10 terhadap limit 20. |
| Kalkulasi resep, pengurangan stok, peringatan kekurangan | Tersedia; diuji pada contoh 100 pcs, kebutuhan tepung sekitar 3,57 kg dengan kekurangan sekitar 0,57 kg. |
| Rekap omzet dan komisi fleksibel | Tersedia; metode komisi persentase maupun nominal tetap didukung. |
| Prediksi dan insight operasional | Prediksi memakai regresi linear yang dipasang pada histori penjualan 12 pekan; ringkasan operasional terintegrasi langsung dengan Gemini dan memakai fallback berbasis aturan jika Gemini belum dikonfigurasi. Endpoint model prediksi eksternal tetap opsional. |
| Data historis sintetis dan pengujian fungsional | Seed menyediakan 12 pekan data; `npm.cmd test` mencakup alur API, kuota, stok, prediksi, dan akses. |
| Panduan penggunaan dan deployment online | Setup, endpoint, dan aturan operasional didokumentasikan di README; aplikasi dapat dijalankan lewat Docker. Deployment ke domain publik dan laporan Google Sheets belum dilakukan karena memerlukan hosting, domain/TLS, dan workspace tim. |

## Panduan penggunaan aplikasi

### Situs demo

Buka [Tewiwi Bakehouse](https://tewiwi-bakehouse-a26-cs308.netlify.app). Pelanggan dapat melihat etalase dan memesan tanpa akun. Dashboard operasional memerlukan akun Owner atau Admin yang diberikan pengelola; jangan masukkan kredensial ke README atau membagikannya di ruang publik.

### Alur pelanggan

1. Pilih menu aktif di etalase, lalu tekan **Pesan sekarang**.
2. Isi nama dan nomor WhatsApp, pilih produk serta jumlah, lalu tentukan tanggal pengiriman. Jadwal rutin adalah Selasa dan Jumat; untuk tanggal lain, hubungi toko melalui WhatsApp paling lambat H-2.
3. Pilih metode pengiriman dan lengkapi alamat bila diminta. Periksa total dan detail pesanan.
4. Transfer mengikuti instruksi pada formulir, kemudian unggah bukti pembayaran JPG, PNG, WebP, atau PDF (maksimal 10 MB) dan kirim pesanan.
5. Simpan nomor pesanan yang tampil setelah pengiriman formulir. Buka **Lacak Pesanan**, lalu masukkan nomor pesanan dan nomor WhatsApp yang digunakan saat memesan.

Pesanan baru berstatus **Pending** sampai tim memverifikasi pembayaran. Pelanggan dapat melihat progres Pending, Dikonfirmasi, Selesai, atau Dibatalkan pada halaman pelacakan.

### Alur Owner/Admin

1. Pilih **Masuk operasional** dan gunakan akun yang diberikan pengelola.
2. Gunakan **Ganti Password** di menu samping untuk memperbarui password akun. Masukkan password saat ini dan password baru minimal 12 karakter; setelah berhasil, masuk kembali dengan password baru.
3. Pada **Ringkasan**, tinjau pesanan terbaru, peringatan stok, insight operasional, prediksi, dan riwayat insight.
4. Pada **Pesanan**, cari atau filter pesanan. Periksa detail dan bukti pembayaran sebelum mengonfirmasi. Pesanan terkonfirmasi menggunakan kuota dan memperbarui pencatatan stok sesuai resep; tandai selesai setelah proses pesanan selesai.
5. Pada **Menu**, Owner dapat mengelola produk, harga, kuota, status aktif, foto produk, dan foto utama beranda. Foto produk menerima JPG, PNG, atau WebP hingga 2 MB; menu nonaktif tidak tampil di etalase.
6. Pada **Bahan Baku**, catat stok masuk, keluar, atau penyesuaian; tinjau stok minimum dan kelola resep produk.
7. Pada **Keuangan**, pilih rentang tanggal untuk meninjau omzet. Tab komisi berisi pengelolaan karyawan, perhitungan, dan riwayat komisi sesuai hak akses.

### Mencoba insight dan prediksi AI

1. Masuk ke dashboard dan buka bagian **Insight & Prediksi** pada halaman Ringkasan.
2. Tekan **Buat Ringkasan Operasional**. Hasil berlabel **AI** berasal dari provider AI yang terhubung; **Aturan lokal** menandakan aplikasi memakai fallback lokal.
3. Ringkasan tersimpan di riwayat dan dibatasi satu ringkasan per hari (WIB). Jika ringkasan hari ini sudah ada, aplikasi menampilkannya kembali, bukan membuat panggilan AI baru.
4. Tekan **Prediksi Pengiriman** untuk melihat perkiraan kebutuhan produk. Tanpa layanan ML eksternal, prediksi memakai baseline regresi lokal dari histori penjualan hingga 12 minggu.

Data historis yang diberi label sintetis hanya untuk demonstrasi, bukan transaksi pelanggan atau catatan pembukuan sebenarnya. Jika ringkasan AI belum aktif, pengelola perlu memeriksa konfigurasi `GEMINI_API_KEY` di environment Netlify dan status integrasi setelah deploy.

### Bantuan dan keamanan

- Jika pesanan tidak ditemukan, periksa kembali nomor pesanan dan nomor WhatsApp.
- Bukti pembayaran harus berformat JPG, PNG, WebP, atau PDF dan maksimal 10 MB; foto produk maksimal 2 MB.
- Jika dashboard gagal memuat data, periksa koneksi internet, muat ulang, atau gunakan tombol **Coba Lagi**.
- Jangan membagikan kata sandi, token login, connection string, service-role key, atau API key. Keluar dari dashboard setelah selesai, terutama pada perangkat bersama.
- Untuk bantuan pemesanan, gunakan tautan WhatsApp pada situs. Untuk akses dashboard, hubungi pengelola.

## Pengamanan deployment

- Server lokal hanya bind ke `127.0.0.1`; Docker bind ke jaringan container. Publikasikan hanya di belakang reverse proxy HTTPS.
- `JWT_SECRET` wajib acak dan minimal 32 byte. Jangan pernah commit `.env`; `.dockerignore` juga mencegahnya masuk ke image.
- Docker meminta kredensial Owner unik, membuat Owner pertama melalui bootstrap, tidak menjalankan seed akun demo, dan menyimpan database serta unggahan pada volume persisten.
- Jika bootstrap menemui Owner demo bawaan (`owner@tewiwi.test`), bootstrap mengganti kredensialnya dengan nilai dari environment dan menghapus akun Admin demo bawaan.
- Login dibatasi 10 percobaan per 15 menit per alamat IP; pesanan publik dibatasi 30 per jam per proses. Untuk beberapa replika, tambahkan rate-limit bersama di reverse proxy/WAF. CORS menggunakan allowlist, dan endpoint mengirim CSP serta header keamanan.
- Token berlaku satu jam dan dicabut di server saat logout. Password untuk akun baru minimal 12 karakter; bootstrap Owner mensyaratkan 16 karakter.
- Perubahan password memerlukan password saat ini, minimal 12 karakter untuk password baru, dan mencabut semua sesi aktif akun tersebut.
- Konfigurasi `TRUST_PROXY` hanya boleh diisi jika jumlah/alamat proxy tepercaya diketahui. Pastikan reverse proxy mengaktifkan TLS dan membatasi akses jaringan/database.

Untuk pemeriksaan lokal, jalankan `npm.cmd test`. Test suite juga memeriksa logout/revokasi token, rate limiting, header keamanan, validasi kuota dan kalkulasi stok berdasarkan contoh project plan.

## Docker

```powershell
Copy-Item .env.example .env
# Isi JWT_SECRET, OWNER_EMAIL, dan OWNER_PASSWORD dengan nilai unik sebelum deploy.
docker compose up --build
```

## Netlify Functions dan Supabase

Aplikasi dapat dijalankan sebagai situs statis Netlify dengan API Express di Netlify Functions. Database Netlify harus memakai Supabase Postgres; SQLite lokal tidak persisten di lingkungan Functions.

1. Buat project Supabase baru untuk demo. Dari **Database → Connect**, salin connection string pooler Postgres dan gunakan sebagai `DATABASE_URL`.
2. Buat dua bucket Storage:
   - `public-images`: **public**, batas ukuran 2 MB, tipe JPG/JPEG, PNG, dan WebP.
   - `payment-proofs`: **private**, batas ukuran 10 MB, tipe JPG/JPEG, PNG, WebP, dan PDF.

   Jangan buat policy yang memberi akses publik ke `payment-proofs`. Unggah gambar katalog melalui service backend; bukti pembayaran diunggah memakai URL bertanda tangan dan hanya dapat dibaca staf yang terautentikasi.
3. Unduh root certificate dari **Database Settings → SSL Configuration → Download Certificate** dan simpan sebagai `supabase-root.crt` di root proyek. Siapkan `.env` lokal dengan `DATABASE_URL`, `DATABASE_SSL_CA_FILE=supabase-root.crt`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `OWNER_EMAIL`, dan `OWNER_PASSWORD`. `OWNER_PASSWORD` harus unik dan minimal 16 karakter. Jangan commit atau membagikan file `.env` maupun file sertifikat lokal.
4. Jalankan migrasi dan buat akun Owner satu kali:

   ```powershell
   npm.cmd run migrate:postgres
   npm.cmd run bootstrap:owner
   ```

   Perintah ini memakai database Supabase yang ditunjuk `DATABASE_URL`. Jangan jalankan seed demo pada database publik.
5. Jika `password_hash` akun rusak, reset hanya akun yang dituju dengan `npm.cmd run reset:user-password`. Perintah ini memakai `DATABASE_URL` dari `.env`, meminta email akun, meminta password baru tanpa menampilkannya, lalu meminta konfirmasi sebelum menyimpan hash bcrypt baru dan mencabut sesi aktif. Jalankan di terminal interaktif; jangan masukkan password ke chat, command-line argument, atau file yang di-commit.
6. Commit dan push perubahan ke branch GitHub yang dipilih Netlify. Pengaturan build:
   - Base directory: kosong
   - Build command: kosong
   - Publish directory: `public`
   - Functions directory: `netlify/functions`
7. Di **Netlify → Site configuration → Environment variables**, tambahkan:
   - `DATABASE_URL`: connection string pooler Supabase
   - `DATABASE_SSL_CA_BASE64`: sertifikat root Supabase dalam satu baris Base64. Buat nilainya dari PowerShell dengan `[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\supabase-root.crt"))`.
   - `SUPABASE_URL`: project URL Supabase
   - `SUPABASE_SERVICE_ROLE_KEY`: service-role key Supabase (**rahasia; hanya backend**)
   - `JWT_SECRET`: nilai acak minimal 32 byte
   - `CORS_ORIGIN`: URL situs Netlify, misalnya `https://nama-situs.netlify.app`. Ini origin publik, bukan kredensial; Netlify mengecualikan hanya key ini dari pemindaian secret.
   - `GEMINI_API_KEY`: opsional, jika ringkasan operasional AI akan memakai Gemini
8. Deploy ulang. Uji `https://nama-situs.netlify.app/health`; respons harus menyatakan `status: "ok"` dan `payment_proof_mode: "signed-upload"`. Kemudian uji login dashboard, menu, unggah gambar, unggah bukti pembayaran, dan pelacakan pesanan sebelum membagikan situs demo.

`netlify.toml` sudah menetapkan publish directory, Functions directory, dan rewrite endpoint API. Jangan impor `.env` ke Netlify; masukkan variabel yang diperlukan satu per satu dan jangan pernah menaruh service-role key di frontend.

## Akun demo lokal saja

- Owner: `owner@tewiwi.test` / `BX1ORclx-rAKBBzOoAwg9jwrYsFltpf2`
- Admin: `admin@tewiwi.test` / `Admin123!`

Kredensial ini hanya untuk database lokal baru yang dibuat dengan `npm.cmd run seed`. Jangan gunakan atau seed akun tersebut pada deployment publik. Docker mewajibkan bootstrap dengan kredensial Owner yang ditetapkan sendiri di `.env`. Pada database lokal yang sudah diamankan lewat bootstrap, gunakan `OWNER_EMAIL` dan `OWNER_PASSWORD` dari `.env`; password demo lama sudah tidak berlaku.

## Kontrak API

Gunakan header `Authorization: Bearer <token>` untuk endpoint internal selain login, health, menu publik, dan pengiriman pesanan pelanggan.

Format sukses:

```json
{
  "success": true,
  "message": "Pesanan berhasil disimpan",
  "data": {}
}
```

Format error:

```json
{
  "success": false,
  "message": "Kuota produk terlampaui",
  "data": null
}
```

### Endpoint utama

| Metode | Endpoint | Deskripsi |
|---|---|---|
| GET | `/health` | Pemeriksaan kesehatan |
| POST | `/auth/login` | Login dan memperoleh JWT |
| POST | `/auth/logout` | Logout stateless |
| POST | `/auth/change-password` | Ganti password akun yang sedang login (memerlukan password saat ini) |
| GET | `/products/public` | Menu aktif untuk etalase dan formulir pemesanan |
| GET | `/storefront/public` | Pengaturan publik foto utama beranda |
| PUT/DELETE | `/storefront/hero-image` | Unggah atau hapus foto utama beranda (autentikasi) |
| GET/POST | `/products` | Daftar dan tambah produk |
| GET/PUT/DELETE | `/products/:id` | Detail, ubah, atau nonaktifkan produk |
| GET/POST | `/orders` | Daftar dan tambah pesanan |
| POST | `/orders/public` | Buat pesanan pelanggan dan unggah bukti pembayaran (multipart/form-data) |
| GET/PUT/DELETE | `/orders/:id` | Detail, ubah, atau batalkan pesanan |
| GET | `/orders/:id/payment-proof` | Lihat bukti pembayaran setelah autentikasi |
| PATCH | `/orders/:id/status` | Ubah status pesanan |
| GET/POST | `/inventory/ingredients` | Daftar dan tambah bahan baku |
| PATCH | `/inventory/ingredients/:id/stock` | IN, OUT, atau ADJUSTMENT stok |
| GET | `/inventory/movements` | Riwayat pergerakan stok |
| GET/PUT | `/inventory/recipes` dan `/inventory/products/:productId/recipes` | Daftar atau ubah resep |
| GET | `/finance/revenue` | Omzet, transaksi, dan ringkasan produk |
| GET/PATCH | `/finance/settings` | Baca atau ubah persentase omzet bersih |
| GET/POST | `/finance/employees` | Data karyawan |
| PUT | `/finance/employees/:id` | Ubah nama, status, dan tarif komisi |
| POST | `/finance/commissions/calculate` | Hitung komisi per periode/pesanan |
| GET | `/finance/commissions` | Riwayat komisi |
| PATCH | `/finance/commissions/:id/payment` | Ubah status pembayaran komisi |
| GET | `/ai/sales-history` | Data historis untuk model prediksi |
| POST | `/ai/predictions` | Proxy ML eksternal (bila dikonfigurasi) atau baseline tren historis lokal |
| POST | `/ai/insights` | Buat atau ambil kembali ringkasan hari ini; satu ringkasan per hari |
| GET | `/ai/insights/today` | Ambil ringkasan operasional yang sudah tersimpan untuk hari ini |
| GET | `/ai/insights/history` | Riwayat ringkasan tersimpan dengan pagination (`limit`, `offset`) |

## Aturan bisnis

- Kuota dihitung dari pesanan berstatus `confirmed` atau `completed` pada tanggal pengiriman yang sama; pesanan `pending` baru mengambil slot ketika dikonfirmasi.
- Jadwal rutin ditampilkan sebagai Selasa/Jumat, dan tanggal lain tetap dapat dipilih untuk permintaan khusus.
- Pembatalan melepas kuota dan mengembalikan stok yang pernah dikurangi otomatis.
- Mengubah item/tanggal pesanan terkonfirmasi memperbarui alokasi stok dan catatan omzet dalam satu transaksi.
- Pengurangan stok hanya berjalan sekali untuk status dikonfirmasi melalui `stock_movements.order_id`.
- Resep menghitung kebutuhan dengan rumus `(jumlah pesanan / batch_quantity) * ingredient_quantity`.
- Tombol konfirmasi tidak menolak kekurangan stok; API mengembalikan `inventory_status: INSUFFICIENT`.
- Omzet bersih merupakan persentase yang dapat diatur dari omzet kotor transaksi terkonfirmasi.

## Environment

Konfigurasi AI seluruhnya melalui environment variables. Buat Gemini API key di [Google AI Studio](https://aistudio.google.com/app/apikey), lalu isi `GEMINI_API_KEY` pada `.env` dan biarkan `GENAI_API_URL` kosong untuk ringkasan operasional Gemini. Demi kompatibilitas konfigurasi lama, saat `GEMINI_API_KEY` kosong dan `GENAI_API_URL` tidak diatur, `GENAI_API_KEY` juga diterima sebagai key Gemini. Model default adalah `gemini-helium` dan dapat diubah melalui `GEMINI_MODEL`. Jika `GENAI_API_URL` diisi, aplikasi memakai endpoint adapter kustom dengan `GENAI_API_KEY` opsional. Prediksi permintaan menggunakan regresi linear lokal yang dipasang pada histori penjualan 12 pekan; layanan model terpisah dapat dihubungkan melalui `ML_API_URL`. Jangan commit `.env` atau membagikan API key.

- `ML_API_URL`, `ML_API_KEY`
- `GEMINI_API_KEY`, `GEMINI_MODEL`
- `GENAI_API_URL`, `GENAI_API_KEY` (opsional, adapter khusus)
- `AI_REQUEST_TIMEOUT_MS`
