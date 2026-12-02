# Sistem POS & Manajemen Bisnis Toko Ayam & Telur

Aplikasi web mandiri (*standalone*) lengkap dari frontend, backend, hingga database untuk operasional bisnis **Toko Ayam & Telur**. Seluruh antarmuka menggunakan **Bahasa Indonesia**, zona waktu **Asia/Jakarta (WIB)**, dan perhitungan uang/berat presisi desimal (`NUMERIC/DECIMAL` + `decimal.js`).

## Arsitektur & Teknologi
- **Frontend & Backend:** Next.js 14 App Router (`14.2.35`), TypeScript `strict: true`, Tailwind CSS, Radix UI / shadcn primitives.
- **Database:** Neon PostgreSQL (`@neondatabase/serverless` WebSocket `Pool`) + Drizzle ORM (**35 tabel penuh** + migrasi SQL + auto-bootstrap idempoten).
- **Penyimpanan File:** Vercel Blob (`@vercel/blob`) untuk foto produk, logo struk, foto bukti transfer pelanggan, nota pembelian, dan bukti pengeluaran.
- **Desain UI:** *Editorial Minimalist* (`#F5F5F4` canvas, `#FFFFFF` panels, `#111111` charcoal ink & active pills, `Plus Jakarta Sans` + `Playfair Display Italic`, strict `tabular-nums`).

## Cakupan Fitur Penuh (Tahap 1–6 Selesai 100%)

### 1. Autentikasi PIN Berlapis, GPS Cabang & RBAC Backend
- **PIN Owner** → pilih **Masuk sebagai Owner** (wajib Email + Password → 18 menu Owner) atau **Masuk sebagai Kasir** (tanpa email, wajib pilih PIC → 5 menu Kasir terbatas).
- **PIN Bersama Karyawan per Cabang** → wajib **Verifikasi GPS di backend** (Haversine radius default `≤ 3m`, akurasi `≤ 25m`, dapat dikalibrasi Owner di Manajemen Cabang) → wajib **Pilih PIC Aktif** → sesi kasir.
- Rate limiting berbasis database, hashing `bcryptjs`, pemisahan identitas *authenticator* vs *PIC*, dan blokir RBAC di sisi server.

### 2. Seluruh 18 Menu Owner Aktif
1. **Dashboard** (`/owner/dashboard`) — Omzet hari ini (WIB), transfer perlu cek, sesi kasir aktif, log GPS & audit log.
2. **Kasir** (`/owner/kasir`) — Terminal POS 2-panel langsung untuk Owner.
3. **Transaksi** (`/owner/transaksi`) — Omzet, HPP, Laba Kotor, lihat foto bukti transfer & verifikasi lunas, cetak ulang struk.
4. **Laporan Kesalahan Transaksi** (`/owner/kesalahan-transaksi`) — Revisi transaksi (`1001` → `1001-S`), delta stok otomatis, dan pelunasan selisih refund/tambah bayar.
5. **Produk** (`/owner/produk`) — Tambah & kelola produk jualan, kategori baru, konversi satuan pecahan/tray, upload foto produk.
6. **Harga Produk** (`/owner/harga`) — Ubah harga jual harian + histori harga + kalkulasi margin.
7. **Stok Produk** (`/owner/stok`) — Tambah/kurangi stok, Stock Opname, barang rusak/kedaluwarsa, dan Kartu Mutasi Stok (Ledger).
8. **Pembelian** (`/owner/pembelian`) — Catat pembelian supplier + Terima Barang (otomatis tambah stok & hitung ulang **HPP WAC**).
9. **Supplier** (`/owner/supplier`) — Manajemen pemasok peternakan/agen.
10. **Pengeluaran** (`/owner/pengeluaran`) — Catat biaya operasional + foto bukti.
11. **Manajemen Diskon** (`/owner/diskon`) — Kode diskon nominal (`Rp`) / persentase (`%`) + validasi kuota atomik.
12. **Laporan** (`/owner/laporan`) — Laporan Keuangan (Omzet, HPP, Laba Kotor, Pengeluaran, **Laba Bersih**), metode bayar, produk terlaris, performa PIC, & **Export CSV (Excel)**.
13. **Karyawan** (`/owner/karyawan`) — Manajemen daftar PIC aktif per cabang.
14. **Penutupan Kas** (`/owner/penutupan-kas`) — Rekonsiliasi kas ekspektasi sistem vs uang fisik laci & selisih.
15. **Audit Log** (`/owner/audit-log`) — Log permanen seluruh aktivitas keamanan & operasional.
16. **Manajemen Cabang** (`/owner/cabang`) — Tambah cabang, **Kalibrasi GPS perangkat**, atur radius/akurasi, & ganti **PIN Karyawan Cabang**.
17. **Pengaturan** (`/owner/pengaturan`) — Ganti PIN Owner & Password Owner.
18. **Pengaturan Struk** (`/owner/pengaturan-struk`) — Nama toko, alamat, telepon, footer, upload logo, ukuran kertas `58mm`/`80mm` + **Live Preview**.

### 3. Seluruh 5 Menu Kasir Aktif (Tanpa Harga Modal/Laba)
1. **Kasir** (`/kasir`) — POS 2-panel (katalog produk + live preview struk + Tunai/QRIS/Transfer Foto Bukti + cetak struk thermal 58/80mm).
2. **Harga Produk** (`/kasir/harga`) — Daftar harga baca saja.
3. **Stok Produk** (`/kasir/stok`) — Saldo stok cabang baca saja.
4. **History Hari Ini** (`/kasir/history`) — Transaksi hari ini, **Revisi (≤ 24 jam)**, dan **Cetak Ulang Struk**.
5. **Kalkulator** (`/kasir/kalkulator`) — Kalkulator presisi Standar & **Berat × Harga**.

### 4. Automated Test Suite (53 Skenario Uji)
Tersedia 53 skenario pengujian otomatis menggunakan **Vitest** (`npm test`) pada folder `tests/`:
- `tests/auth-rbac-security.test.ts` (#1–#11, #18–#22, #48–#53)
- `tests/location-gps.test.ts` (#12–#17)
- `tests/transactions-revisions-wac.test.ts` (#23–#47)

## Panduan Deploy ke Vercel + Neon + Vercel Blob
1. Upload seluruh isi folder proyek langsung ke **root repository GitHub** (`package.json` di paling luar, tanpa sub-folder berspasi).
2. Di Vercel, hubungkan integrasi **Neon PostgreSQL** (`DATABASE_URL` / `POSTGRES_URL` terisi otomatis) dan **Vercel Blob** di tab Storage (`BLOB_READ_WRITE_TOKEN` terisi otomatis).
3. Login awal default (bisa diatur via Environment Variable Vercel atau langsung diganti dari menu **Pengaturan** & **Manajemen Cabang**):
   - **PIN Owner:** `123456`
   - **Email Owner:** `owner@tokoayamtelur.com`
   - **Password Owner:** `OwnerPassword123!`
   - **PIN Karyawan Cabang Utama:** `112233`
