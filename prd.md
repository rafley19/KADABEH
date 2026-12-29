# DOKUMEN SPESIFIKASI PRODUK (PRD) & MASTER CONTEXT
**Projek:** Sistem POS & Manajemen Bisnis KANDANG AYAM BABEH *(Aplikasi Mandiri)*
**Arsitek Sistem:** ZettBOT by Zettbos (Core v4.1)
**Tanggal Penyusunan:** 2 Desember 2026
**Status Dokumen:** TAHAP 1 (FINAL & TERKONFIRMASI) — SIAP EKSEKUSI TAHAP 2 ("OKE TERAPKAN")

================================================================================
## ZONA ATAS: SPESIFIKASI KEBUTUHAN PRODUK (BLUEPRINT TAHAP 1)
================================================================================

### 1. Ringkasan Pemahaman & Batasan Mutlak
- **Tujuan Utama:** Membangun web application **POS (Point of Sale) dan manajemen operasional bisnis mandiri** khusus untuk **toko ayam dan telur**, yang berfungsi penuh secara nyata dari Frontend, Backend, hingga Database (bukan prototype visual atau dashboard dummy).
- **Lokalitas & Presisi Data:**
  - Seluruh antarmuka menggunakan **Bahasa Indonesia**.
  - Zona waktu standar: **`Asia/Jakarta` (WIB)**.
  - Format mata uang: **Rupiah (IDR)**.
  - Seluruh nominal uang, berat pecahan (misal `1.25 kg`), kuantitas, dan rasio konversi satuan menggunakan tipe eksak **`NUMERIC`/`DECIMAL`** (dilarang keras menggunakan floating point untuk perhitungan uang).
- **Prioritas Rekayasa (Urutan Ketat):**
  1. Akurasi transaksi (snapshot harga, diskon, HPP + proteksi idempotency).
  2. Konsistensi stok (inventory movement ledger atomik + pencegahan stok negatif).
  3. Keamanan pembayaran (tunai, transfer bank, atau QRIS langsung ke rekening pemilik).
  4. Ketepatan laporan keuangan (HPP Weighted Average Cost, pemisahan HPP vs pengeluaran operasional, bebas penghitungan ganda pada transaksi revisi).
  5. Kemudahan dan kecepatan operasional kasir.
  6. Kontrol penuh Owner & isolasi hak akses di backend.
  7. Keamanan database & autentikasi (PIN + Email/Password + GPS cabang + Audit Log immutable).
  8. Kualitas kode modular, mudah dirawat, dan siap berkembang untuk multi-cabang di masa depan (fokus awal: 1 cabang aktif).
- **Batasan Tegas (*Out of Scope*):**
  - **TIDAK** menggunakan Omnichannel dan **TIDAK** terhubung/sinkronisasi dengan aplikasi atau unit bisnis lain.
  - **TIDAK** menggunakan WhatsApp API atau fitur komunikasi pelanggan melalui aplikasi.
  - **TIDAK** menggunakan Payment Gateway (pembayaran langsung: Tunai, Transfer Bank, QRIS ke rekening pemilik).
  - API hanya untuk komunikasi internal antara frontend dan backend aplikasi.

---

### 2. Aturan Bisnis Final (Terkonfirmasi Owner)
Berikut aturan operasional yang telah diklarifikasi dan dikunci bersama Owner sebagai pedoman implementasi Tahap 2–6:

1. **Pembayaran (Tunai, QRIS Soundbox, Transfer Bank + Foto Bukti) & Pengurangan Stok:**
   - Transaksi dihitung resmi dan stok berkurang **1x secara atomik** begitu kasir menyelesaikan input transaksi dan struk tercetak (tidak menunggu verifikasi mutasi rekening pada jam transaksi yang sama).
   - **Tunai & QRIS (mesin soundbox bersuara otomatis):** langsung berstatus `order_status = completed` dan `payment_status = paid`.
   - **Transfer Bank:** kasir mengambil/mengunggah foto bukti transaksi dari HP pelanggan (`<input type="file" accept="image/*" capture="environment">`) untuk memastikan transfer berhasil. Transaksi langsung berstatus `order_status = completed` (stok berkurang 1x & struk tercetak), sedangkan status verifikasi mutasi bank tercatat (`waiting_verification` hingga Owner menandai `paid` saat rekonsiliasi) tanpa menghambat antrean kasir.
2. **Batas Waktu Revisi 24 Jam & Transaksi Revisi Terakhir sebagai Final:**
   - **≤ 24 jam sejak transaksi dibuat (`created_at`):** karyawan diperbolehkan melaporkan *Transaksi Bermasalah* dan membuat *Transaksi Revisi* (`1001` → `1001-S` → `1001-S2`).
   - **> 24 jam sejak transaksi dibuat:** terkunci otomatis di backend untuk karyawan (`403 Forbidden`); koreksi/perubahan setelah lewat 24 jam **hanya boleh dilakukan oleh Owner (`owner_full`)**.
   - Transaksi terakhir atau transaksi revisi terakhir (`is_final_active = true`) menjadi satu-satunya sumber kebenaran final untuk omzet, stok (melalui penyesuaian delta), HPP, kuota diskon (`root_order_id`), serta selisih pengembalian uang / pembayaran tambahan (`payment_adjustments`) agar **0 tumpang tindih** dan **0 penghitungan ganda**.
3. **Verifikasi Lokasi GPS Cabang (Radius 3 Meter + Kalibrasi Owner):**
   - Backend menegakkan validasi jarak Haversine `distance <= branch.radius_meters` (default awal **3 meter**) dan kualitas sinyal `accuracy <= branch.max_gps_accuracy_meters` (default awal **25 meter**), merekam semua percobaan ke `location_verification_logs`, tanpa bypass sepihak oleh karyawan.
   - Owner dapat mengkalibrasi `radius_meters` dan `max_gps_accuracy_meters` per cabang melalui menu *Manajemen Cabang* setelah pengujian perangkat nyata di toko.
4. **Penyimpanan Data vs File Media/Bukti di Vercel (`@vercel/blob`):**
   - **Neon PostgreSQL:** menyimpan 100% data terstruktur aplikasi (transaksi, stok, harga, pengguna, laporan, audit log) yang terhubung ke Vercel & GitHub.
   - **Vercel Blob:** digunakan khusus untuk menyimpan file gambar (foto produk, logo struk, foto bukti transfer, pembelian, dan pengeluaran) di tab *Storage* pada project Vercel yang sama agar database Neon tetap ringan dan cepat.
5. **Koreksi HPP (Weighted Average Cost) saat Revisi:**
   - Saat transaksi direvisi, selisih kuantitas produk dikembalikan/disesuaikan memakai **snapshot `unit_cost_wac_snapshot_idr` dari transaksi awal** agar nilai HPP dan persediaan historis tetap konsisten.

---

### 3. Arsitektur Teknologi & Ketentuan Teknis
- **Frontend:** Next.js App Router + **TypeScript (`strict: true`)** + Tailwind CSS + **shadcn/ui** (Radix UI + Lucide Icons + Recharts).
- **Backend:** Next.js Route Handlers (`/api/internal/...`) & Server Actions — 100% business logic, kalkulasi uang, validasi Zod, dan otorisasi dijalankan di server.
- **Database & ORM:** **Neon PostgreSQL** + **Drizzle ORM** menggunakan driver **`@neondatabase/serverless` WebSocket `Pool`** (`drizzle-orm/neon-serverless`):
  - *Alasan Teknis:* Driver HTTP biasa tidak mendukung multi-statement transaction jangka penuh atau `SELECT ... FOR UPDATE`. Penggunaan WebSocket `Pool` menjamin **ACID Transaction sejati** untuk pengurangan stok atomik, koreksi revisi delta, kuota diskon anti-race-condition, dan penomoran transaksi.
  - *Build-Time Safety:* Koneksi `Pool` & `drizzle` wajib menggunakan inisialisasi **lazy** di dalam getter fungsi (bukan di top-level module dan tanpa JS `Proxy`), sehingga `next build` di Vercel selalu aman.
- **Autentikasi Mandiri & Keamanan:**
  - Hash password & PIN menggunakan **`bcryptjs`** (biaya hash standar produksi, 0 plaintext di DB).
  - Sesi disimpan pada tabel **`auth_sessions`** (UUID token ter-hash, revocable per perangkat/sesi) dan dikirim melalui cookie **`HttpOnly`**, **`Secure`** (di production), **`SameSite=Lax`**.
  - **Double-Step Owner Auth:** Verifikasi PIN Owner menghasilkan *challenge token* berumur 5 menit (`owner_pin_challenge`), barulah layar Email + Password dibuka. PIN Owner saja tidak pernah menciptakan session akses penuh Owner.
  - **DB-Backed Rate Limiting:** Mencatat percobaan gagal pada tabel `pin_attempt_logs` (misal maks 5 percobaan gagal per 15 menit per IP/cabang) agar pembatasan tetap aktif di lingkungan serverless Vercel.
- **File Storage:** **Vercel Blob** (`@vercel/blob`) untuk foto produk, logo struk, dan bukti transaksi/pembelian/pengeluaran.

---

### 4. Entity Relationship Diagram (ERD)
```mermaid
erDiagram
    branches ||--o{ access_pins : has
    branches ||--o{ user_branch_assignments : assigns
    branches ||--o{ cashier_sessions : hosts
    branches ||--o{ location_verification_logs : logs
    branches ||--o{ inventory : tracks
    branches ||--o{ purchases : receives
    branches ||--o{ orders : records
    branches ||--o{ expenses : incurs
    branches ||--o{ cash_closings : settles

    users ||--o| employee_profiles : owns_profile
    users ||--o{ user_branch_assignments : assigned_to
    users ||--o{ auth_sessions : owns_session
    users ||--o{ cashier_sessions : authenticates
    users ||--o{ audit_logs : performs

    employee_profiles ||--o{ cashier_sessions : current_pic
    cashier_sessions ||--o{ cashier_session_members : pic_history
    cashier_sessions ||--o{ orders : creates
    cashier_sessions ||--o{ cash_closings : closes

    product_categories ||--o{ products : categorizes
    product_units ||--o{ products : base_unit
    products ||--o{ product_unit_conversions : converts
    products ||--o{ product_prices : prices
    products ||--o{ inventory : stocked_as
    inventory ||--o{ inventory_movements : ledger

    suppliers ||--o{ purchases : supplies
    purchases ||--o{ purchase_items : contains
    products ||--o{ purchase_items : purchased_in

    orders ||--o{ order_items : contains
    orders ||--o{ payments : paid_via
    orders ||--o{ payment_adjustments : adjusted_via
    orders ||--o{ transaction_issue_reports : reported_in
    orders ||--o{ transaction_revisions : revised_chain
    discounts ||--o{ discount_usages : used_in
    orders ||--o{ discount_usages : applied_to

    expense_categories ||--o{ expenses : groups
    cash_closings ||--o{ cash_closing_details : details
```

---

### 5. Desain Basis Data (33 Tabel — Neon PostgreSQL + Drizzle ORM)
**Konvensi Kolom Wajib:**
- Primary Key: `UUID` (`defaultRandom()`).
- Nominal Uang (IDR): `NUMERIC(14, 2)`.
- Kuantitas & Berat Pecahan: `NUMERIC(14, 4)`.
- Pengali Konversi Satuan: `NUMERIC(14, 6)`.
- Timestamps: `TIMESTAMPTZ` (`created_at`, `updated_at`).
- Tabel Immutable (Dilarang Delete Permanen): `orders`, `order_items`, `payments`, `payment_adjustments`, `transaction_issue_reports`, `transaction_revisions`, `inventory_movements`, `cashier_sessions`, `cashier_session_members`, `location_verification_logs`, `audit_logs`.

#### Kelompok A — Autentikasi, Pengguna & Cabang (8 Tabel)
1. **`branches`**: `id (PK)`, `code (UQ)`, `name`, `address`, `phone`, `latitude (NUMERIC(10,7))`, `longitude (NUMERIC(10,7))`, `radius_meters (INT DEFAULT 3 CHECK > 0)`, `max_gps_accuracy_meters (INT DEFAULT 25 CHECK > 0)`, `allow_negative_stock (BOOLEAN DEFAULT FALSE)`, `is_active`, `created_at`, `updated_at`
2. **`users`**: `id (PK)`, `full_name`, `email (UQ nullable utk karyawan)`, `password_hash (nullable)`, `role ('owner'|'employee')`, `is_active`, `created_at`, `updated_at`
3. **`employee_profiles`**: `id (PK)`, `user_id (FK→users, UQ)`, `branch_id (FK→branches)`, `display_name`, `phone`, `joined_at`, `notes`, `is_active`, `created_at`, `updated_at`
4. **`user_branch_assignments`**: `id (PK)`, `user_id (FK→users)`, `branch_id (FK→branches)`, `is_primary`, `is_active`, `created_at` *(UNIQUE `user_id, branch_id`)*
5. **`access_pins`**: `id (PK)`, `pin_type ('owner'|'branch_employee')`, `branch_id (FK→branches nullable)`, `owner_user_id (FK→users nullable)`, `pin_hash`, `is_active`, `rotated_at`, `created_by (FK→users)`, `created_at`, `updated_at`
6. **`auth_sessions`**: `id (PK)`, `token_hash (UQ)`, `session_kind ('owner_full'|'owner_cashier'|'employee_cashier'|'owner_pin_challenge')`, `authenticator_user_id (FK→users)`, `branch_id (FK→branches nullable)`, `cashier_session_id (FK→cashier_sessions nullable)`, `ip_address`, `user_agent`, `expires_at`, `revoked_at`, `created_at`
7. **`location_verification_logs`**: `id (PK)`, `branch_id (FK→branches)`, `authenticator_user_id (FK→users nullable)`, `pin_id (FK→access_pins nullable)`, `latitude (NUMERIC(10,7) nullable)`, `longitude (NUMERIC(10,7) nullable)`, `accuracy_meters (NUMERIC(10,2) nullable)`, `distance_meters (NUMERIC(10,2) nullable)`, `radius_limit_meters (INT)`, `status ('passed'|'out_of_radius'|'inaccurate_gps'|'permission_denied'|'unavailable'|'suspicious')`, `ip_address`, `user_agent`, `created_at`
8. **`pin_attempt_logs`**: `id (PK)`, `ip_address`, `branch_id (nullable)`, `attempt_type ('pin'|'owner_email')`, `success (BOOLEAN)`, `created_at` *(index `ip_address, created_at`)*

#### Kelompok B — Sesi Kasir & PIC (2 Tabel)
9. **`cashier_sessions`**: `id (PK)`, `session_number (UQ)`, `branch_id (FK→branches)`, `authenticator_user_id (FK→users)`, `auth_method ('owner_pin'|'branch_employee_pin')`, `current_pic_employee_id (FK→employee_profiles)`, `location_log_id (FK→location_verification_logs nullable)`, `opening_cash_idr (NUMERIC(14,2) DEFAULT 0)`, `device_info`, `status ('open'|'closed')`, `started_at`, `ended_at`, `created_at`, `updated_at`
10. **`cashier_session_members`**: `id (PK)`, `cashier_session_id (FK→cashier_sessions)`, `employee_id (FK→employee_profiles)`, `assigned_by_user_id (FK→users)`, `started_at`, `ended_at`, `change_reason`

#### Kelompok C — Produk, Satuan, Konversi & Harga (5 Tabel)
11. **`product_categories`**: `id (PK)`, `name (UQ)`, `slug (UQ)`, `sort_order (INT)`, `is_active`, `created_at`, `updated_at`
12. **`product_units`**: `id (PK)`, `code (UQ)`, `name`, `allow_decimal (BOOLEAN DEFAULT FALSE)`, `created_at` *(kg, gram, butir, ikat, pack, ekor, tray, satuan khusus)*
13. **`products`**: `id (PK)`, `sku (UQ)`, `name`, `category_id (FK→product_categories)`, `base_unit_id (FK→product_units)`, `description`, `photo_url`, `is_active`, `archived_at`, `created_at`, `updated_at`
14. **`product_unit_conversions`**: `id (PK)`, `product_id (FK→products)`, `from_unit_id (FK→product_units)`, `to_base_multiplier (NUMERIC(14,6) CHECK > 0)`, `is_default_sale_unit`, `created_at` *(UNIQUE `product_id, from_unit_id`)*
15. **`product_prices`**: `id (PK)`, `product_id (FK→products)`, `unit_id (FK→product_units)`, `branch_id (FK→branches nullable)`, `sale_price_idr (NUMERIC(14,2) CHECK >= 0)`, `is_active`, `effective_from`, `effective_until`, `created_by (FK→users)`, `created_at`

#### Kelompok D — Persediaan & HPP Weighted Average Cost (2 Tabel)
16. **`inventory`**: `id (PK)`, `branch_id (FK→branches)`, `product_id (FK→products)`, `qty_on_hand_base (NUMERIC(14,4) DEFAULT 0)`, `wac_cost_per_base_unit_idr (NUMERIC(14,4) DEFAULT 0)`, `low_stock_threshold_base (NUMERIC(14,4) DEFAULT 5)`, `updated_at` *(UNIQUE `branch_id, product_id`)*
17. **`inventory_movements`**: `id (PK)`, `branch_id (FK→branches)`, `product_id (FK→products)`, `inventory_id (FK→inventory)`, `movement_type ('purchase_in'|'sale_out'|'order_cancel'|'revision_delta'|'return_in'|'damaged_out'|'expired_out'|'owner_adjustment'|'transfer_in'|'transfer_out')`, `qty_delta_base (NUMERIC(14,4))`, `qty_before_base (NUMERIC(14,4))`, `qty_after_base (NUMERIC(14,4))`, `unit_cost_idr (NUMERIC(14,4))`, `reference_type`, `reference_id`, `reason`, `actor_user_id (FK→users)`, `pic_employee_id (FK→employee_profiles nullable)`, `created_at`

#### Kelompok E — Supplier & Pembelian (3 Tabel)
18. **`suppliers`**: `id (PK)`, `name`, `phone`, `contact_person`, `address`, `notes`, `is_active`, `created_at`, `updated_at`
19. **`purchases`**: `id (PK)`, `purchase_number (UQ)`, `branch_id (FK→branches)`, `supplier_id (FK→suppliers)`, `purchase_date`, `subtotal_idr (NUMERIC(14,2))`, `total_idr (NUMERIC(14,2))`, `payment_method ('cash'|'bank_transfer'|'qris')`, `payment_status ('unpaid'|'partial'|'paid')`, `receive_status ('pending'|'received'|'cancelled')`, `received_at`, `proof_url`, `notes`, `created_by (FK→users)`, `created_at`, `updated_at`
20. **`purchase_items`**: `id (PK)`, `purchase_id (FK→purchases)`, `product_id (FK→products)`, `unit_id (FK→product_units)`, `qty_input (NUMERIC(14,4))`, `qty_base (NUMERIC(14,4))`, `unit_cost_input_idr (NUMERIC(14,2))`, `unit_cost_base_idr (NUMERIC(14,4))`, `line_total_idr (NUMERIC(14,2))`

#### Kelompok F — Transaksi, Pembayaran, Revisi & Diskon (8 Tabel)
21. **`orders`**: `id (PK)`, `order_number (UQ)`, `root_order_id (FK→orders nullable)`, `parent_order_id (FK→orders nullable)`, `revision_sequence (INT DEFAULT 0)`, `is_final_active (BOOLEAN DEFAULT TRUE)`, `idempotency_key (UQ)`, `branch_id (FK→branches)`, `cashier_session_id (FK→cashier_sessions)`, `pic_employee_id (FK→employee_profiles)`, `authenticator_user_id (FK→users)`, `order_status ('draft'|'completed'|'cancelled'|'superseded')`, `payment_status ('unpaid'|'waiting_verification'|'paid'|'failed'|'refunded')`, `subtotal_idr (NUMERIC(14,2))`, `discount_id (FK→discounts nullable)`, `discount_code_snapshot`, `discount_type_snapshot`, `discount_value_snapshot (NUMERIC(14,2))`, `discount_amount_idr (NUMERIC(14,2))`, `total_idr (NUMERIC(14,2) CHECK >= 0)`, `total_cogs_idr (NUMERIC(14,2))`, `cancel_reason`, `notes`, `completed_at`, `created_at`, `updated_at`
22. **`order_items`**: `id (PK)`, `order_id (FK→orders)`, `product_id (FK→products)`, `unit_id (FK→product_units)`, `product_name_snapshot`, `sku_snapshot`, `unit_code_snapshot`, `qty_input (NUMERIC(14,4))`, `qty_base (NUMERIC(14,4))`, `unit_price_snapshot_idr (NUMERIC(14,2))`, `unit_cost_wac_snapshot_idr (NUMERIC(14,4))`, `line_subtotal_idr (NUMERIC(14,2))`, `line_cogs_idr (NUMERIC(14,2))`
23. **`payments`**: `id (PK)`, `order_id (FK→orders)`, `branch_id (FK→branches)`, `payment_method ('cash'|'bank_transfer'|'qris')`, `amount_due_idr (NUMERIC(14,2))`, `amount_received_idr (NUMERIC(14,2))`, `change_idr (NUMERIC(14,2))`, `payment_status ('pending'|'waiting_verification'|'paid'|'failed'|'refunded')`, `proof_url`, `verified_by_user_id (FK→users nullable)`, `verified_at`, `notes`, `created_at`
24. **`payment_adjustments`**: `id (PK)`, `root_order_id (FK→orders)`, `source_order_id (FK→orders)`, `revised_order_id (FK→orders)`, `adjustment_type ('refund'|'additional_payment'|'no_change'|'other')`, `payment_method ('cash'|'bank_transfer'|'qris')`, `delta_amount_idr (NUMERIC(14,2))`, `status ('pending'|'settled'|'cancelled')`, `reason`, `settled_by_user_id (FK→users nullable)`, `settled_at`, `created_by_user_id (FK→users)`, `created_at`
25. **`transaction_issue_reports`**: `id (PK)`, `order_id (FK→orders)`, `root_order_id (FK→orders)`, `branch_id (FK→branches)`, `reason_category ('duplicate_item'|'customer_reduced_item'|'wrong_qty'|'wrong_product'|'wrong_weight'|'wrong_price'|'other')`, `description`, `status ('open'|'revised'|'resolved_by_owner')`, `reported_by_pic_id (FK→employee_profiles)`, `reported_by_user_id (FK→users)`, `created_at`, `updated_at`
26. **`transaction_revisions`**: `id (PK)`, `issue_report_id (FK→transaction_issue_reports nullable)`, `root_order_id (FK→orders)`, `previous_order_id (FK→orders)`, `revised_order_id (FK→orders UQ)`, `revision_number (INT)`, `stock_delta_summary_json`, `payment_delta_idr (NUMERIC(14,2))`, `created_by_pic_id (FK→employee_profiles nullable)`, `created_by_user_id (FK→users)`, `reason`, `created_at`
27. **`discounts`**: `id (PK)`, `name`, `code (UQ)`, `discount_type ('fixed'|'percentage')`, `value (NUMERIC(14,2))`, `max_uses (INT nullable)`, `used_count (INT DEFAULT 0 CHECK >= 0)`, `starts_at`, `ends_at`, `is_active`, `archived_at`, `created_by (FK→users)`, `created_at`, `updated_at`
28. **`discount_usages`**: `id (PK)`, `discount_id (FK→discounts)`, `root_order_id (FK→orders)`, `order_id (FK→orders)`, `discount_amount_idr (NUMERIC(14,2))`, `used_at` *(UNIQUE `discount_id, root_order_id`)*

#### Kelompok G — Pengeluaran, Penutupan Kas & Sistem (7 Tabel)
29. **`expense_categories`**: `id (PK)`, `name (UQ)`, `is_active`, `created_at`
30. **`expenses`**: `id (PK)`, `branch_id (FK→branches)`, `category_id (FK→expense_categories)`, `amount_idr (NUMERIC(14,2) CHECK > 0)`, `expense_date`, `payment_method ('cash'|'bank_transfer'|'qris')`, `notes`, `proof_url`, `created_by (FK→users)`, `created_at`, `updated_at`
31. **`cash_closings`**: `id (PK)`, `branch_id (FK→branches)`, `cashier_session_id (FK→cashier_sessions nullable)`, `pic_employee_id (FK→employee_profiles)`, `closed_by_user_id (FK→users)`, `opening_cash_idr (NUMERIC(14,2))`, `cash_sales_idr (NUMERIC(14,2))`, `non_cash_sales_idr (NUMERIC(14,2))`, `cash_expenses_idr (NUMERIC(14,2))`, `cash_refunds_idr (NUMERIC(14,2))`, `expected_cash_idr (NUMERIC(14,2))`, `actual_cash_idr (NUMERIC(14,2))`, `variance_idr (NUMERIC(14,2))`, `notes`, `closed_at`, `updated_at`
32. **`cash_closing_details`**: `id (PK)`, `cash_closing_id (FK→cash_closings)`, `line_type`, `label`, `amount_idr (NUMERIC(14,2))`, `reference_id (nullable)`
33. **`audit_logs`**, **`app_settings`**, **`receipt_settings`**:
    - `audit_logs`: `id (PK)`, `branch_id (nullable)`, `actor_user_id (nullable)`, `pic_employee_id (nullable)`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `reason`, `ip_address`, `created_at`
    - `app_settings`: `id (PK)`, `key (UQ)`, `value_json`, `updated_by`, `updated_at`
    - `receipt_settings`: `id (PK)`, `branch_id (nullable)`, `business_name`, `logo_url`, `show_logo`, `address`, `phone`, `footer_message`, `paper_width_mm ('58'|'80')`, `updated_by`, `updated_at`

---

### 6. Alur Operasional Utama

#### A. Alur Autentikasi PIN, GPS & Pemilihan PIC
```mermaid
flowchart TD
    Start["Halaman Awal: Input PIN"] --> VerifyPIN["Backend: Rate Limit + Verifikasi Hash PIN"]
    VerifyPIN -->|"PIN Salah"| ErrPIN["Catat pin_attempt_logs & Tolak"]
    VerifyPIN -->|"PIN Owner Cocok"| Choice["Pilihan Akses Owner"]
    Choice -->|"Masuk sebagai Owner"| EmailLogin["Form Email + Password (Challenge Token 5 mnt)"]
    EmailLogin -->|"Valid"| OwnerDash["Session owner_full -> Dashboard Owner (18 Menu)"]
    Choice -->|"Masuk sebagai Kasir"| SelectPICOwner["Pilih PIC Aktif Cabang"]
    SelectPICOwner --> SessionO["Buat cashier_session (auth: owner_pin, hak akses: KASIR 5 Menu)"]
    VerifyPIN -->|"PIN Karyawan Cabang Cocok"| GeoReq["Browser: Minta Izin GPS Perangkat"]
    GeoReq --> GeoVal["Backend: Validasi Haversine + Akurasi + Catat location_verification_logs"]
    GeoVal -->|"Di Luar Radius / GPS Buruk"| ErrGeo["Tolak + Instruksi & Tombol Coba Lagi"]
    GeoVal -->|"Lolos Verifikasi"| SelectPICEmp["Pilih PIC Aktif Cabang"]
    SelectPICEmp --> SessionE["Buat cashier_session (auth: branch_employee_pin, hak akses: KASIR 5 Menu)"]
    SessionO --> POS["Halaman Kasir (5 Menu)"]
    SessionE --> POS
```

#### B. Alur Transaksi Bermasalah & Revisi Anti Double-Counting
```mermaid
flowchart LR
    Ord0["Transaksi Awal 1001 (is_final_active=true)"] --> Issue["Karyawan Klik Transaksi Bermasalah"]
    Issue --> Rep["Simpan transaction_issue_reports"]
    Rep --> RevTx["ACID Transaction: Buat Revisi 1001-S"]
    RevTx --> Step1["Set 1001 -> order_status=superseded & is_final_active=false"]
    RevTx --> Step2["Set 1001-S -> is_final_active=true & order_status=completed"]
    RevTx --> Step3["Hitung Delta Stok per Produk -> Catat inventory_movements (revision_delta)"]
    RevTx --> Step4["Hitung Selisih Bayar -> Catat payment_adjustments (pending)"]
```

#### C. Formula HPP Weighted Average Cost (WAC)
- Saat pembelian berstatus **`received`**:
  $$\text{WAC Baru} = \frac{(\text{Stok Lama}_{\text{base}} \times \text{WAC Lama}) + (\text{Qty Beli}_{\text{base}} \times \text{Harga Beli}_{\text{base}})}{\text{Stok Lama}_{\text{base}} + \text{Qty Beli}_{\text{base}}}$$
- Pembelian berstatus `pending` tidak menambah stok dan tidak mengubah WAC.
- Saat penjualan/revisi: `line_cogs_idr = qty_base * unit_cost_wac_snapshot_idr`. Laporan hanya mengagregasi baris `orders` dengan **`is_final_active = true AND order_status = 'completed'`**.

---

### 7. Matriks Hak Akses (RBAC — Ditegakkan Penuh di Backend)

| Fitur / Menu | Owner Full (18 Menu) | Owner Mode Kasir (5 Menu) | Karyawan Mode Kasir (5 Menu) |
| :--- | :---: | :---: | :---: |
| **Kasir (POS, Input Kode Diskon, Cetak Struk)** | ✅ Penuh | ✅ Ya | ✅ Ya |
| **Harga Produk** | ✅ Lihat, Ubah & Histori | 👁️ Harga Jual Aktif Saja | 👁️ Harga Jual Aktif Saja |
| **Stok Produk** | ✅ Lihat & Penyesuaian Ledger | 👁️ Stok Tersedia Saja | 👁️ Stok Tersedia Saja |
| **History Hari Ini + Lapor Masalah & Revisi** | ✅ Semua Hari & Cabang | ✅ Hari Ini (Cabang Sesi) | ✅ Hari Ini (Cabang Sesi) |
| **Kalkulator Kasir** | ✅ Ya | ✅ Ya | ✅ Ya |
| **Dashboard, Laporan Keuangan & Export CSV/Excel** | ✅ Penuh | ❌ `403 Forbidden` | ❌ `403 Forbidden` |
| **Semua Transaksi, Koreksi Owner & Laporan Masalah** | ✅ Penuh | ❌ `403 Forbidden` | ❌ `403 Forbidden` |
| **Produk (Modal/HPP WAC), Pembelian, Supplier, Pengeluaran** | ✅ Penuh | ❌ `403 Forbidden` | ❌ `403 Forbidden` |
| **Manajemen Diskon (CRUD), Karyawan, Audit Log, Cabang, Pengaturan & Struk** | ✅ Penuh | ❌ `403 Forbidden` | ❌ `403 Forbidden` |
| **Penutupan Kas** | ✅ Penuh | ❌ `403 Forbidden` | ❌ `403 Forbidden` |

---

### 8. Rancangan UI/UX, Alur Tambah Produk, Template Struk & Struktur Folder
- **Filosofi Visual (*Editorial Minimalist Retail / Anti-AI Slop* — Referensi Gambar 1):**
  - **Palet Warna & Permukaan:** Latar canvas abu-putih hangat (*warm alabaster* `#F5F5F4`), kartu/panel putih bersih (`#FFFFFF`, `rounded-3xl` / `rounded-2xl`), garis batas rambut halus (`#EAEAE8`), tinta utama charcoal-hitam (`#111111`), pil kategori aktif solid hitam `#111111` + teks putih, pil nonaktif `#F3F3F1`, tanpa gradien neon dan tanpa efek dekoratif template AI.
  - **Tipografi Editorial:** Kombinasi sans-serif geometris tajam (`Plus Jakarta Sans` / `Inter`) dengan aksen serif miring (`Playfair Display Italic` / `Instrument Serif Italic`) pada judul merek/header halaman, serta `tabular-nums` ketat untuk seluruh harga Rupiah & angka berat pecahan.
- **Tata Letak Mode Kasir (5 Menu — Mengadopsi 2-Panel Gambar 1):**
  - **Panel Kiri (Katalog Produk Cepat):** Tombol/input cari produk instan, tab pil kategori horizontal (`Semua`, `Ayam`, `Telur`, `Olahan`, `Add-ons`, + kategori dinamis buatan Owner), dan grid kartu produk bersih (foto produk di atas panggung `#FAFAF9`, nama + satuan & stok tersedia, harga pill + tombol `+` cepat).
  - **Panel Kanan (Live Paper Receipt Preview + Kartu Invoice Checkout):**
    - Bagian atas menampilkan **pratinjau struk kertas thermal real-time** (nama toko, cabang, tanggal WIB, PIC kasir, daftar item & subtotal).
    - Bagian bawah menampilkan **kartu Invoice & Pembayaran** (edit berat pecahan/qty langsung, input kode diskon, total besar `Rp XX.XXX`, pil metode bayar `Tunai` / `QRIS Soundbox` / `Transfer Bank + kamera foto bukti`, serta tombol `#111111` *Selesaikan & Cetak Struk*).
- **Alur Tambah Produk yang Mau Dijual (Khusus Owner — Dinamis & Real-Time):**
  - Melalui menu **Produk**, Owner bebas menambah, mengubah, mengaktifkan, atau menonaktifkan produk apa saja yang ingin dijual (nama produk, SKU otomatis/manual, kategori baru/eksisting, foto produk via Vercel Blob atau opsional, satuan dasar seperti `kg`/`ekor`/`tray`/`pack`/`butir` + konversi satuan pecahan per produk, harga jual aktif, harga modal awal, dan batas stok rendah).
  - Begitu produk aktif disimpan oleh Owner, produk tersebut **otomatis langsung muncul di grid katalog halaman Kasir** (sementara harga modal/WAC tetap tersembunyi mutlak dari kasir di backend).
- **Mode Owner (18 Menu):** Rail/sidebar ringkas terkelompok (*Operasional, Katalog & Stok, Pembelian & Keuangan, Laporan & Pengaturan*) dengan nuansa `#F5F5F4` + `#FFFFFF` + `#111111` yang seragam, filter periode di Dashboard & Laporan, tabel dengan detail drawer, serta panel khusus pemeriksaan rantai revisi transaksi (`1001` → `1001-S`).
- **Struk Thermal 58 mm & 80 mm:** Preview langsung dengan data dummy awal pada Tahap 3 (sesuai Bagian 23) + `@media print` CSS khusus lebar `58mm` dan `80mm`, lalu tersambung ke snapshot transaksi aktual pada Tahap 5. Tombol **Cetak Ulang** bersifat 100% *read-only*.
- **Struktur Folder:** Mengikuti Bagian 28 (`src/app/(auth)`, `src/app/(owner)`, `src/app/(cashier)`, `src/app/api`, `src/components`, `src/modules`, `src/lib`, `src/server/services`, `src/server/repositories`, `drizzle/schema`, `drizzle/migrations`, `tests`).

---

### 9. Rencana Implementasi Bertahap (6 Tahap) & 53 Skenario Uji Wajib
- **Tahap 1 — Analisis & Perencanaan (SEKARANG):** Dokumen `prd.md`, klarifikasi aturan bisnis, konfirmasi sebelum coding.
- **Tahap 2 — Setup Aplikasi & Autentikasi:** Inisialisasi Next.js + TS strict + Tailwind + shadcn/ui + Neon PostgreSQL (`Pool`) + Drizzle ORM + Migrations + Auth PIN Owner/Cabang + Email Owner + Verifikasi GPS 3m + Pemilihan PIC + Sesi Kasir + RBAC Middleware + Layout Owner & Kasir.
- **Tahap 3 — Modul Operasional Utama:** Kategori, Satuan & Konversi, Produk, Harga Produk (histori), Inventory Ledger, Kasir (POS), Transaksi, Pembayaran, Kalkulator, History Hari Ini, Snapshot & Idempotency, plus Template & Preview Cetak Struk 58mm/80mm (data dummy awal sesuai Bagian 23).
- **Tahap 4 — Fitur Khusus:** Transaksi Bermasalah & Revisi (`1001-S`, `1001-S2`), Delta Stok, `payment_adjustments`, Manajemen Diskon atomik, Supplier, Pembelian (+ HPP WAC saat received), Pengeluaran operasional.
- **Tahap 5 — Modul Manajemen & Laporan:** Dashboard Owner nyata, Laporan + Export CSV/Excel, Manajemen Karyawan, Penutupan Kas, Audit Log, Manajemen Cabang & GPS, Pengaturan Usaha & Pengaturan Struk (integrasi data transaksi aktual).
- **Tahap 6 — Pengujian (53 Test Cases) & Deployment:** Vitest unit/integration/security tests mencakup seluruh 53 skenario di Bagian 29 (Autentikasi #1–11, Lokasi #12–17, Sesi #18–22, Transaksi #23–31, Diskon #32–37, Stok/Pembelian #38–41, Struk #42–47, Keamanan #48–53), uji thermal 58mm/80mm, uji GPS perangkat nyata, dan deploy produksi Vercel + Neon.

================================================================================
## ZONA BAWAH: MASTER CONTEXT & LOGIKA SISTEM TERKINI (LIVING CONTEXT)
================================================================================

### 1. Status Arsitektur & Lingkungan Aktif
- **Nama Projek:** Sistem POS & Manajemen Bisnis KANDANG AYAM BABEH *(Aplikasi Mandiri)*
- **Fase Aktif:** **SELESAI 100% (Tahap 1–6 Penuh — Siap Produksi Vercel + Neon + Vercel Blob)** — Seluruh **18 menu Owner**, **5 menu Kasir**, 35 tabel PostgreSQL, 45 endpoint API internal, serta **53 skenario uji otomatis Vitest** telah terbangun dan terverifikasi.
- **Stack Target:** Next.js 14.2.35 App Router + TypeScript strict + Tailwind CSS + Radix/shadcn primitives + Neon PostgreSQL (`@neondatabase/serverless` WebSocket `Pool`) + Drizzle ORM + Vercel + Vercel Blob *(opsional — hanya bila Owner ingin mengunggah foto produk/logo/nota)*.
- **Konvensi Bahasa & Tipe:** Bahasa Indonesia, `Asia/Jakarta` (WIB), Rupiah (IDR), `UUID` PK, `NUMERIC/DECIMAL` untuk semua uang, berat pecahan, kuantitas, dan multiplier konversi.
- **Arahan Desain UI/UX (Referensi Gambar 1):** *Editorial Minimalist Anti-AI* (`#F5F5F4` Warm Alabaster, `#FFFFFF` Crisp Panels `rounded-3xl`, `#111111` Deep Ink & Active Pills, kombinasi Sans-Serif + Serif Italic Accent, serta Live Thermal Receipt Preview + Kartu Invoice Checkout di panel kanan Kasir) dengan fitur **Tambah Produk yang Mau Dijual** dinamis oleh Owner.

### 2. Aturan Integritas Inti
- **Single Source of Truth Laporan & Revisi Final:** Hanya transaksi dengan `is_final_active = true AND order_status = 'completed'` (yaitu transaksi terakhir / transaksi revisi terakhir) yang dihitung dalam omzet, jumlah transaksi, HPP, stok final, dan selisih refund/tambah bayar.
- **Kunci Revisi 24 Jam:** Karyawan hanya dapat merevisi transaksi dalam waktu **≤ 24 jam** sejak `created_at`; setelah lewat 24 jam, hanya **Owner (`owner_full`)** yang diizinkan melakukan koreksi di backend.
- **Pembayaran Kasir Langsung:** Tunai & QRIS Soundbox langsung `paid`; Transfer Bank diverifikasi/difoto secara manual di luar aplikasi (tanpa kewajiban upload foto di aplikasi), stok berkurang 1x saat transaksi selesai & struk tercetak, dengan status pembayaran `waiting_verification` hingga dicek Owner.
- **Atomic Transactions:** Pemotongan stok, delta revisi, penggunaan kuota diskon (`root_order_id`), dan penomoran transaksi dijalankan dalam PostgreSQL `db.transaction` dengan `SELECT ... FOR UPDATE`.
- **RBAC Backend Mutlak:** `owner_cashier` dan `employee_cashier` diblokir di backend dari seluruh endpoint Owner (`403 Forbidden`).

### 3. Log Pembaruan Resmi
- `02/12/2026`: Penyusunan dokumen Blueprint Tahap 1 (`prd.md`) untuk Sistem POS & Manajemen Bisnis Toko Ayam & Telur (33 tabel Drizzle/Neon, ERD, RBAC, alur PIN/GPS/PIC, transaksi revisi anti double-counting, HPP WAC, cetak struk 58mm/80mm, dan rencana 6 tahap).
- `02/12/2026`: Penguncian 4 aturan bisnis final oleh Owner (QRIS soundbox & foto bukti transfer saat kasir selesai, kunci revisi karyawan setelah 24 jam, transaksi revisi terakhir sebagai final tunggal termasuk refund/tambah bayar, kalibrasi GPS Owner, dan Vercel Blob untuk penyimpanan foto/bukti).
- `02/12/2026`: Penguncian standar visual *Editorial Minimalist Anti-AI* (Referensi Gambar 1: `#F5F5F4` / `#FFFFFF` / `#111111` + Serif Italic Accent + Live Receipt Preview di Kasir) dan alur dinamis **Tambah Produk yang Mau Dijual** oleh Owner ke katalog & kasir.
- `02/12/2026`: **Tahap 2 Selesai** — Fondasi Next.js 14.2.35 + Drizzle 33 tabel + migrasi SQL + auto-bootstrap Neon + 10 endpoint internal auth/session/overview + UI Layar PIN/Owner Login/GPS 3m/PIC Selection + Owner Dashboard & Cashier Workspace (5 menu + Ganti PIC + Tutup Sesi + Kalkulator Presisi).
- `02/12/2026`: **Tahap 3 Selesai** — Modul operasional penuh siap pakai: Upload gambar Vercel Blob, Manajemen Produk (Tambah/Edit Produk, Kategori Baru, Konversi Satuan), Harga Produk + Histori, Stok + Kartu Mutasi Ledger, Kasir POS 2-Panel (Catalog Grid + Live Thermal Receipt + Invoice Checkout Tunai/QRIS/Transfer Foto Bukti + Idempotency + Pemotongan Stok Atomik), History Hari Ini, Daftar Transaksi Owner + Verifikasi Transfer, dan Cetak/Cetak Ulang Struk Thermal 58mm/80mm.
- `02/12/2026`: **Tahap 4, 5 & 6 Selesai (Final Produksi)** — Laporan Kesalahan & Revisi Transaksi (`1001-S`, kunci 24 jam karyawan, delta stok, `payment_adjustments`), Manajemen Diskon atomik, Supplier, Pembelian + HPP WAC, Pengeluaran, Laporan Keuangan + Export CSV, Karyawan/PIC, Penutupan Kas, Audit Log, Manajemen Cabang + Kalibrasi GPS & PIN Cabang, Pengaturan Keamanan Owner, Pengaturan Struk + Live Preview 58/80mm, dan 53 skenario uji Vitest (`tests/`).
- `03/12/2026`: **Revisi Alur Transfer Bank (Bebas Kewajiban Vercel Blob)** — Penghapusan syarat upload foto bukti transfer dari aplikasi di `order.service.ts` dan `PosTerminal.tsx` (foto bukti cukup via kamera biasa di luar aplikasi), sehingga Vercel Blob menjadi 100% opsional.
- `05/12/2026`: **Rebranding KANDANG AYAM BABEH, Intro Logo, Upload Foto, Edit & Hapus Produk Penuh** — Penambahan splash screen animasi logo `public/logo-kandang-babeh.png` sebelum input PIN (`PinAccessFlow.tsx`, `globals.css`), penghapusan subjudul PIN, rebranding menyeluruh ke `KANDANG AYAM BABEH` (UI, struk thermal, laporan CSV, skema DB, dan migrasi otomatis `bootstrap.ts`), perbaikan validasi & kompresi upload foto produk (`api-client.ts`, `upload.service.ts`, route produk), serta perluasan fitur Edit Produk menyeluruh & Hapus/Arsip Produk (`catalog.service.ts`, `products/[id]/route.ts`, `owner/produk/page.tsx`).
- `06/12/2026`: **Revisi 9 Poin UX, Keamanan Sesi, Aturan Konversi Produk, Transaksi & Integrasi Cabang-Karyawan (Final)** — Input PIN via keyboard (`PinAccessFlow.tsx`), pembatasan 1 perangkat aktif per akun/PIN kasir dengan auto-logout (`auth.service.ts`, `CashierShell.tsx`), penghapusan seluruh font miring serif (`font-serif italic`) menjadi sans-serif seragam di seluruh UI, tampilan katalog produk bersih dengan foto utuh (`object-contain`) & tombol 1 baris rapi (`PosTerminal.tsx`, `owner/produk/page.tsx`), aturan konversi satuan produk multi-baris termasuk pengaturan khusus `1 kg = [N] butir` saat Satuan Dasar `kg` (sistem otomatis menghitung `1 ÷ N` kg per butir sehingga pemotongan stok `kg` dan laba HPP/WAC selalu positif & presisi di `catalog.service.ts` & `owner/produk/page.tsx`), penanda merah/`Rp 0` untuk transaksi awal yang sudah direvisi (`owner/transaksi/page.tsx`, `kasir/history/page.tsx`), fitur pilih & hapus transaksi uji coba beserta opsi pengembalian stok (`order.service.ts`, `DELETE /api/internal/owner/orders`), serta integrasi dua arah Manajemen Cabang & Manajemen Karyawan termasuk sinkronisasi unchecklist PIC menjadi Nonaktif, pemindahan cabang, pembersihan PIC duplikat `Pemilik Toko (Owner)` yang aman (`bootstrap.ts`), dan soft-delete `archived_at` agar catatan transaksi lama karyawan resign tetap utuh (`drizzle/schema/auth.ts`, `bootstrap.ts`, `management.service.ts`, `owner/cabang/page.tsx`, `owner/karyawan/page.tsx`).
- `07/12/2026`: **Markup Harga Eceran Telur (< 1 kg +10% & Pembulatan Ke Atas Rp 1.000)** — Penambahan helper `computeOrderLinePricing` & `isEggProduct` di `src/lib/money/index.ts` yang otomatis mengenakan markup +10% serta pembulatan ke atas ke kelipatan `Rp 1.000` untuk pembelian produk Telur dalam satuan `kg` dengan jumlah `< 1 kg` (misal `0.5 kg`, `0.25 kg`), sementara pembelian `>= 1 kg` maupun satuan `butir`/lainnya tetap memakai harga normal (`order.service.ts`, `revision.service.ts`, `PosTerminal.tsx`, `ReviseOrderModal.tsx`).
- `07/12/2026`: **Penanda Titik Ribuan Otomatis pada Input Nominal Rupiah (`1.000`, `100.000`, dst.)** — Penambahan `formatThousandsId` & `parseThousandsDigits` di `src/lib/money/index.ts` dan penerapannya ke seluruh input nominal uang di Kasir POS (`PosTerminal.tsx`), Buka Sesi Kasir (`PinAccessFlow.tsx`), Kalkulator Kasir (`kasir/kalkulator/page.tsx`), serta halaman Owner Produk, Harga, Stok, Pembelian, Pengeluaran, Penutupan Kas, dan Diskon Nominal.
- `08/12/2026`: **Multi-Cabang Owner, Multi-Akun Owner PIN Bersama, Dropdown Diskon Kasir, Stok Cabang Baru, Struk per Cabang, serta Edit/Hapus Kategori & Diskon** — Penambahan selector **Cabang Aktif** di sidebar `OwnerShell` dan dropdown **Pilih Cabang** di halaman Stok, Produk, Pembelian, Pengeluaran, Penutupan Kas, Pengaturan Struk, dan Kasir POS; auto-inisialisasi & backfill baris `inventory` saat buat/kelola cabang baru; pengelolaan akun Owner tambahan dengan PIN Owner bersama di `pengaturan/page.tsx` & `auth.service.ts`; pengaturan `receipt_settings` per cabang beserta *Live Receipt Preview* cabang aktif; integrasi dropdown pilih diskon dari Manajemen Diskon dengan rincian Subtotal, Potongan Diskon, & Total Akhir di `PosTerminal.tsx`; serta fitur ubah/hapus Kategori Produk (`Kelola Kategori`) dan ubah/hapus/arsip Diskon.
- `13/12/2026`: **Sembunyikan Harga Satuan Markup di Struk (`< 1 kg`), Diskon Per Item & Minimal Qty, GPS Multi-Sample + Toleransi Akurasi, Edit/Hapus Multi-Select Pembelian & Supplier, Hapus Akun Owner Lama, dan Fallback Logo Struk** — Penyembunyian angka harga satuan markup pada struk untuk item telur `< 1 kg` sementara item lain tetap menampilkan harga asli (`ThermalReceipt.tsx`); penambahan `target_product_id` & `min_qty_base` pada `discounts` serta pilihan diskon per baris item di Kasir POS (`PosTerminal.tsx`, `diskon/page.tsx`, `discount.service.ts`, `order.service.ts`); pembacaan GPS multi-sample `watchPosition` (`browser-gps.ts`, `PinAccessFlow.tsx`, `cabang/page.tsx`) dan toleransi jitter akurasi di `validateBranchLocation` (`haversine.ts`); fitur Edit serta Hapus Multi-Select untuk **Pembelian Stok** & **Manajemen Supplier** (`purchasing.service.ts`, `pembelian/page.tsx`, `supplier/page.tsx`, endpoint `[id]` & `bulk-delete`); pembersihan otomatis & tombol Hapus akun Owner lama (`bootstrap.ts`, `management.service.ts`, `accounts/[id]/route.ts`, `pengaturan/page.tsx`); serta fallback logo `/logo-kandang-babeh.png` saat opsi **Tampilkan Logo di Struk** dicentang (`pengaturan-struk/page.tsx`, `ThermalReceipt.tsx`, `PosTerminal.tsx`, `management.service.ts`, `order.service.ts`).
- `13/12/2026 (Lanjutan)`: **Markup Eceran Global Semua Kategori (< 1 kg / Satuan Default) & Tombol Pengaturan Persentase + Upgrade Batas GPS Cabang** — Perluasan aturan markup eceran & penyembunyian harga satuan markup di struk ke semua kategori produk (`Ayam`, `Telur`, `Daging`, `Olahan`, dll.) untuk pembelian `< 1` (`src/lib/money/index.ts`, `ThermalReceipt.tsx`); penambahan tombol **Atur Kenaikan Eceran (+...%)** & modal preset di Manajemen Harga (`owner/harga/page.tsx`, `app_settings` key `retail_markup_percent`, `management.service.ts`, `prices/route.ts`, `cashier/products/route.ts`, `order.service.ts`, `revision.service.ts`, `PosTerminal.tsx`, `ReviseOrderModal.tsx`); serta upgrade default & auto-migrasi batas GPS cabang ke `50 m` radius dan `600 m` akurasi GPS (`bootstrap.ts`, `auth.ts`, `haversine.ts`, `cabang/page.tsx`, `branches` API).
- `28/12/2026`: **Verifikasi GPS Mode Kasir Owner + Akses Default Owner Seluruh Cabang, Sinkronisasi 2 Arah Tombol Cabang, & Detail Pembayaran POS di Posisi Bawah** — Penambahan langkah verifikasi GPS cabang untuk Owner saat memilih "Masuk sebagai Kasir" dengan 1 PIN Owner untuk semua cabang (`PinAccessFlow.tsx`, `auth.service.ts`, `verify-location/route.ts`, `pics/route.ts`); menjadikan akun Owner aktif memiliki akses default di seluruh cabang pada Manajemen Cabang dan daftar PIC kasir (`management.service.ts`, `cabang/page.tsx`, `auth.service.ts`); sinkronisasi 2 arah tombol pilih cabang antara sidebar (`OwnerShell.tsx`) dan seluruh dropdown cabang halaman termasuk `pengaturan-struk/page.tsx` dan `PosTerminal.tsx`; serta penataan ulang blok **Detail Pembayaran** (`Subtotal`, `Diskon`, `Total Tagihan`, `Uang Diterima`, `Kembalian`) ke posisi bawah tepat di atas tombol `Proses & Cetak Struk` pada kartu **Invoice Pembayaran** (`PosTerminal.tsx`).
- `28/12/2026`: **Filter PIC Karyawan Tanpa Owner, Ganti Email & Nomor HP Owner Dengan Verifikasi 2 Tahap, Auto-Sync Sesi Kasir Aktif, & Filter Riwayat Perubahan Harga** — Memisahkan daftar PIC kasir berdasarkan jenis PIN (`listActivePicsForBranch`, `startCashierSession`, `switchCashierPic`, `api/internal/auth/pics/route.ts`) agar login PIN Karyawan hanya menampilkan karyawan cabang tanpa PIC Owner sementara PIN Owner tetap memunculkan Owner; menambahkan fitur ganti Email & Nomor HP Owner dengan verifikasi 2 tahap (Password Owner + kode OTP 6 digit berlaku 10 menit via Email/Nomor HP + dukungan Resend API opsional via `RESEND_API_KEY`, endpoint baru `api/internal/owner/settings/contact-verification/route.ts`, `management.service.ts`, `owner/pengaturan/page.tsx`); menambahkan sinkronisasi & penutupan otomatis sesi kasir usang (`syncAndCloseStaleCashierSessions`, penutupan sesi lama pada `startCashierSession` & `logoutAuthSession`, `owner-overview.service.ts`) serta komponen *live auto-refresh* 15 detik (`LiveOpenSessionsCard.tsx`, `owner/dashboard/page.tsx`) agar kasir yang tutup otomatis hilang; dan menambahkan filter **Tahun**, **Bulan**, **Item**, serta urutan **Terbaru / Harga Tertinggi / Harga Terendah** pada Riwayat Perubahan Harga (`catalog.service.ts`, `api/internal/owner/prices/route.ts`, `owner/harga/page.tsx`).
- `28/12/2026`: **Pop-up Transaksi Berhasil Setelah Klik Selesai & Format Nomor Transaksi `KAB{YY}{0001}`** — Menambahkan prop `onFinish` pada `ReceiptPrintModal` (`ThermalReceipt.tsx`) dan pop-up **Transaksi Berhasil!** di `PosTerminal.tsx` yang muncul tepat setelah kasir/owner menekan tombol **Selesai** pada alur `Proses & Cetak Struk → Selesai → Pop-up Transaksi Berhasil` (menampilkan nomor transaksi, metode pembayaran, total, dan kembalian); serta memperbarui generator nomor order di `order.service.ts` menjadi format `KAB{YY}{0001}` (`KAB` = Kandang Ayam Babeh, `{YY}` = 2 digit tahun berjalan zona WIB yang otomatis berganti tiap tahun baru, `{0001}` = urutan berjalan per tahun dilindungi `pg_advisory_xact_lock`) beserta pratinjau struk di `ThermalReceipt.tsx`.
- `28/12/2026`: **Revisi Gabungan 7 Poin (Struk, Kode Cabang Editable, Sapaan Kasir, Bulk Delete Riwayat Harga & Mutasi Stok, & Owner Default Semua Cabang di Menu Karyawan)** — Menghapus keterangan `* Transfer Bank dicatat (menunggu verifikasi mutasi Owner)` dari struk (`ThermalReceipt.tsx`); membuat Kode Cabang (`CBG-01`) dapat diedit di Manajemen Cabang dengan sinkronisasi otomatis nomor sesi `SES-{KODE}-...` di seluruh bagian (`cabang/page.tsx`, `branches/[id]/route.ts`, `management.service.ts`); menghapus nama cabang dari sapaan `"Halo, {PIC}..."` di layar POS (`PosTerminal.tsx`); merevisi keterangan bawah struk bawaan menjadi `"Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi."` (`ThermalReceipt.tsx`, `pengaturan-struk/page.tsx`, `management.service.ts`, `order.service.ts`, `drizzle/schema/finance.ts`, `bootstrap.ts`); menambahkan hapus multiple select untuk **Riwayat Perubahan Harga** dengan pengaman harga aktif tunggal (`catalog.service.ts`, `api/internal/owner/prices/route.ts`, `owner/harga/page.tsx`) dan **Kartu Mutasi Stok Terbaru (Ledger)** tanpa mengubah saldo stok (`inventory.service.ts`, `api/internal/owner/inventory/route.ts`, `owner/stok/page.tsx`); serta menjadikan akun Owner otomatis default akses semua cabang di menu Karyawan tanpa perlu mendaftar manual (`management.service.ts`, `auth.service.ts`, `owner/karyawan/page.tsx`).
