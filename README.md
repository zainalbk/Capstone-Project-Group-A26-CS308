# Tewiwi Bakehouse Management API

Prototype backend untuk manajemen pesanan, kuota pengiriman, stok bahan baku, resep, omzet, komisi, autentikasi, dan integrasi AI.

## Teknologi

- Node.js dan Express
- SQLite
- JWT dan bcrypt
- Zod untuk validasi request
- Frontend responsif vanilla HTML/CSS/JavaScript yang disajikan oleh Express

## Persiapan

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run migrate
npm.cmd run seed
npm.cmd start
```

Server default: `http://localhost:3000`. Dashboard tersedia di `/`, sedangkan `/health` memeriksa kesehatan API dan `/api-info` menampilkan informasi layanan.

Dashboard menyediakan ringkasan operasional, input dan perubahan pesanan, jadwal rutin Selasa/Jumat serta tanggal khusus, pratinjau kuota, katalog dan pengaturan kuota produk, stok dan resep bahan, omzet kotor/bersih, pengelolaan komisi karyawan, serta ringkasan dan prediksi permintaan. Seed demo menambahkan 12 minggu data penjualan sintetis pada Selasa/Jumat. Tanpa layanan AI eksternal, prediksi memakai baseline tren linear dari pesanan terkonfirmasi pada hari yang sama selama 12 minggu terakhir; ini merupakan baseline statistik, bukan model ML terlatih. Data kosong ditandai secara eksplisit.

## Docker

```powershell
Copy-Item .env.example .env
docker compose up --build
```

## Akun demo

- Owner: `owner@tewiwi.test` / `Admin123!`
- Admin: `admin@tewiwi.test` / `Admin123!`

## Kontrak API

Gunakan header `Authorization: Bearer <token>` untuk endpoint selain login dan health.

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
| GET/POST | `/products` | Daftar dan tambah produk |
| GET/PUT/DELETE | `/products/:id` | Detail, ubah, atau nonaktifkan produk |
| GET/POST | `/orders` | Daftar dan tambah pesanan |
| GET/PUT/DELETE | `/orders/:id` | Detail, ubah, atau batalkan pesanan |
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
| POST | `/ai/insights` | Proxy Generative AI atau rekomendasi rule-based dari stok dan pesanan |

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

Konfigurasi AI seluruhnya melalui environment variables:

- `ML_API_URL`, `ML_API_KEY`
- `GENAI_API_URL`, `GENAI_API_KEY`
- `AI_REQUEST_TIMEOUT_MS`
