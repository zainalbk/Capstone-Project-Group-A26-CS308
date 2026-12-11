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

Dashboard menyediakan ringkasan operasional, pencatatan dan pembaruan status pesanan, katalog produk, pembaruan stok, serta ringkasan penjualan. Login dengan akun demo di bawah.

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
| GET/POST | `/finance/employees` | Data karyawan |
| POST | `/finance/commissions/calculate` | Hitung komisi per periode/pesanan |
| GET/PATCH | `/finance/commissions` | Riwayat dan status pembayaran |
| GET | `/ai/sales-history` | Data historis untuk model prediksi |
| POST | `/ai/predictions` | Proxy prediksi Machine Learning |
| POST | `/ai/insights` | Proxy Generative AI dengan fallback rule-based |

## Aturan bisnis

- Kuota dihitung dari pesanan berstatus `confirmed` atau `completed` pada tanggal pengiriman yang sama.
- Pembatalan melepas kuota dan mengembalikan stok yang pernah dikurangi otomatis.
- Pengurangan stok hanya berjalan sekali untuk status dikonfirmasi melalui `stock_movements.order_id`.
- Resep menghitung kebutuhan dengan rumus `(jumlah pesanan / batch_quantity) * ingredient_quantity`.
- Tombol konfirmasi tidak menolak kekurangan stok; API mengembalikan `inventory_status: INSUFFICIENT`.

## Environment

Konfigurasi AI seluruhnya melalui environment variables:

- `ML_API_URL`, `ML_API_KEY`
- `GENAI_API_URL`, `GENAI_API_KEY`
- `AI_REQUEST_TIMEOUT_MS`
