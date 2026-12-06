-- =============================================================================
-- Migration 0001: Skema Awal POS & Manajemen Bisnis Toko Ayam & Telur (33 Tabel)
-- PostgreSQL (Neon) — UUID PK, NUMERIC/DECIMAL eksak, FK, UNIQUE, CHECK, INDEX
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  latitude NUMERIC(10,7) NOT NULL,
  longitude NUMERIC(10,7) NOT NULL,
  radius_meters INTEGER NOT NULL DEFAULT 3 CHECK (radius_meters > 0),
  max_gps_accuracy_meters INTEGER NOT NULL DEFAULT 25 CHECK (max_gps_accuracy_meters > 0),
  allow_negative_stock BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('owner', 'employee')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employee_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_employee_profiles_branch_active ON employee_profiles(branch_id, is_active);

CREATE TABLE IF NOT EXISTS user_branch_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_branch_assignment UNIQUE (user_id, branch_id)
);

CREATE TABLE IF NOT EXISTS access_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_type TEXT NOT NULL CHECK (pin_type IN ('owner', 'branch_employee')),
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  owner_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  pin_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  rotated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_access_pins_type_active ON access_pins(pin_type, is_active);

CREATE TABLE IF NOT EXISTS location_verification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  authenticator_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  pin_id UUID REFERENCES access_pins(id) ON DELETE SET NULL,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  accuracy_meters NUMERIC(10,2),
  distance_meters NUMERIC(10,2),
  radius_limit_meters INTEGER NOT NULL,
  status TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_location_logs_branch_created ON location_verification_logs(branch_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pin_attempt_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address TEXT NOT NULL,
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  attempt_type TEXT NOT NULL CHECK (attempt_type IN ('pin', 'owner_email')),
  success BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pin_attempt_ip_created ON pin_attempt_logs(ip_address, created_at DESC);

CREATE TABLE IF NOT EXISTS cashier_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_number TEXT NOT NULL UNIQUE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  authenticator_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('owner_pin', 'branch_employee_pin', 'owner_direct')),
  current_pic_employee_id UUID NOT NULL REFERENCES employee_profiles(id) ON DELETE RESTRICT,
  location_log_id UUID REFERENCES location_verification_logs(id) ON DELETE SET NULL,
  opening_cash_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (opening_cash_idr >= 0),
  device_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cashier_sessions_branch_status ON cashier_sessions(branch_id, status);

CREATE TABLE IF NOT EXISTS cashier_session_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cashier_session_id UUID NOT NULL REFERENCES cashier_sessions(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL REFERENCES employee_profiles(id) ON DELETE RESTRICT,
  assigned_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  change_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_cashier_session_members_session ON cashier_session_members(cashier_session_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  session_kind TEXT NOT NULL,
  authenticator_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  branch_id UUID REFERENCES branches(id) ON DELETE RESTRICT,
  cashier_session_id UUID REFERENCES cashier_sessions(id) ON DELETE RESTRICT,
  location_log_id UUID REFERENCES location_verification_logs(id) ON DELETE SET NULL,
  pin_id UUID REFERENCES access_pins(id) ON DELETE SET NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_kind_expires ON auth_sessions(session_kind, expires_at);

CREATE TABLE IF NOT EXISTS product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  allow_decimal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES product_categories(id) ON DELETE RESTRICT,
  base_unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
  description TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_products_category_active ON products(category_id, is_active);

CREATE TABLE IF NOT EXISTS product_unit_conversions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  from_unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
  to_base_multiplier NUMERIC(14,6) NOT NULL CHECK (to_base_multiplier > 0),
  is_default_sale_unit BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_unit_conversion UNIQUE (product_id, from_unit_id)
);

CREATE TABLE IF NOT EXISTS product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  sale_price_idr NUMERIC(14,2) NOT NULL CHECK (sale_price_idr >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_until TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_product_prices_prod_active ON product_prices(product_id, is_active);

CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_on_hand_base NUMERIC(14,4) NOT NULL DEFAULT 0.0000,
  wac_cost_per_base_unit_idr NUMERIC(14,4) NOT NULL DEFAULT 0.0000 CHECK (wac_cost_per_base_unit_idr >= 0),
  low_stock_threshold_base NUMERIC(14,4) NOT NULL DEFAULT 5.0000 CHECK (low_stock_threshold_base >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inventory_branch_product UNIQUE (branch_id, product_id)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  inventory_id UUID NOT NULL REFERENCES inventory(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL,
  qty_delta_base NUMERIC(14,4) NOT NULL,
  qty_before_base NUMERIC(14,4) NOT NULL,
  qty_after_base NUMERIC(14,4) NOT NULL,
  unit_cost_idr NUMERIC(14,4) NOT NULL DEFAULT 0.0000,
  reference_type TEXT NOT NULL DEFAULT 'manual',
  reference_id UUID,
  reason TEXT NOT NULL DEFAULT '',
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  pic_employee_id UUID REFERENCES employee_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inv_movements_branch_created ON inventory_movements(branch_id, created_at DESC);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  contact_person TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number TEXT NOT NULL UNIQUE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  subtotal_idr NUMERIC(14,2) NOT NULL CHECK (subtotal_idr >= 0),
  total_idr NUMERIC(14,2) NOT NULL CHECK (total_idr >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  receive_status TEXT NOT NULL DEFAULT 'pending',
  received_at TIMESTAMPTZ,
  proof_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_purchases_branch_date ON purchases(branch_id, purchase_date DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
  qty_input NUMERIC(14,4) NOT NULL CHECK (qty_input > 0),
  qty_base NUMERIC(14,4) NOT NULL CHECK (qty_base > 0),
  unit_cost_input_idr NUMERIC(14,2) NOT NULL CHECK (unit_cost_input_idr >= 0),
  unit_cost_base_idr NUMERIC(14,4) NOT NULL CHECK (unit_cost_base_idr >= 0),
  line_total_idr NUMERIC(14,2) NOT NULL CHECK (line_total_idr >= 0)
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);

CREATE TABLE IF NOT EXISTS discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('fixed', 'percentage')),
  value NUMERIC(14,2) NOT NULL CHECK (value >= 0),
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  root_order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  parent_order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  revision_sequence INTEGER NOT NULL DEFAULT 0 CHECK (revision_sequence >= 0),
  is_final_active BOOLEAN NOT NULL DEFAULT TRUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  cashier_session_id UUID NOT NULL REFERENCES cashier_sessions(id) ON DELETE RESTRICT,
  pic_employee_id UUID NOT NULL REFERENCES employee_profiles(id) ON DELETE RESTRICT,
  authenticator_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  order_status TEXT NOT NULL DEFAULT 'completed',
  payment_status TEXT NOT NULL DEFAULT 'paid',
  subtotal_idr NUMERIC(14,2) NOT NULL CHECK (subtotal_idr >= 0),
  discount_id UUID REFERENCES discounts(id) ON DELETE SET NULL,
  discount_code_snapshot TEXT NOT NULL DEFAULT '',
  discount_type_snapshot TEXT NOT NULL DEFAULT '',
  discount_value_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discount_amount_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount_idr >= 0),
  total_idr NUMERIC(14,2) NOT NULL CHECK (total_idr >= 0),
  total_cogs_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cancel_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_branch_final_created ON orders(branch_id, is_final_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_root ON orders(root_order_id);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES product_units(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  unit_code_snapshot TEXT NOT NULL,
  qty_input NUMERIC(14,4) NOT NULL CHECK (qty_input > 0),
  qty_base NUMERIC(14,4) NOT NULL CHECK (qty_base > 0),
  unit_price_snapshot_idr NUMERIC(14,2) NOT NULL CHECK (unit_price_snapshot_idr >= 0),
  unit_cost_wac_snapshot_idr NUMERIC(14,4) NOT NULL DEFAULT 0.0000,
  line_subtotal_idr NUMERIC(14,2) NOT NULL CHECK (line_subtotal_idr >= 0),
  line_cogs_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'qris')),
  amount_due_idr NUMERIC(14,2) NOT NULL CHECK (amount_due_idr >= 0),
  amount_received_idr NUMERIC(14,2) NOT NULL CHECK (amount_received_idr >= 0),
  change_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (change_idr >= 0),
  payment_status TEXT NOT NULL DEFAULT 'paid',
  proof_url TEXT NOT NULL DEFAULT '',
  verified_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

CREATE TABLE IF NOT EXISTS payment_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  root_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  source_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  revised_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('refund', 'additional_payment', 'no_change', 'other')),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  delta_amount_idr NUMERIC(14,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  settled_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  settled_at TIMESTAMPTZ,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_adjustments_root ON payment_adjustments(root_order_id);

CREATE TABLE IF NOT EXISTS transaction_issue_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  root_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  reason_category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  reported_by_pic_id UUID REFERENCES employee_profiles(id) ON DELETE SET NULL,
  reported_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_issue_reports_branch_status ON transaction_issue_reports(branch_id, status);

CREATE TABLE IF NOT EXISTS transaction_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_report_id UUID REFERENCES transaction_issue_reports(id) ON DELETE SET NULL,
  root_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  previous_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  revised_order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  stock_delta_summary_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_delta_idr NUMERIC(14,2) NOT NULL,
  created_by_pic_id UUID REFERENCES employee_profiles(id) ON DELETE SET NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discount_usages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discount_id UUID NOT NULL REFERENCES discounts(id) ON DELETE RESTRICT,
  root_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  discount_amount_idr NUMERIC(14,2) NOT NULL CHECK (discount_amount_idr >= 0),
  used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_discount_usage_root UNIQUE (discount_id, root_order_id)
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  amount_idr NUMERIC(14,2) NOT NULL CHECK (amount_idr > 0),
  expense_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  notes TEXT NOT NULL DEFAULT '',
  proof_url TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expenses_branch_date ON expenses(branch_id, expense_date DESC);

CREATE TABLE IF NOT EXISTS cash_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  cashier_session_id UUID REFERENCES cashier_sessions(id) ON DELETE RESTRICT,
  pic_employee_id UUID REFERENCES employee_profiles(id) ON DELETE RESTRICT,
  closed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  opening_cash_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cash_sales_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  non_cash_sales_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cash_expenses_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cash_refunds_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  expected_cash_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  actual_cash_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  variance_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cash_closings_branch_closed ON cash_closings(branch_id, closed_at DESC);

CREATE TABLE IF NOT EXISTS cash_closing_details (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_closing_id UUID NOT NULL REFERENCES cash_closings(id) ON DELETE CASCADE,
  line_type TEXT NOT NULL,
  label TEXT NOT NULL,
  amount_idr NUMERIC(14,2) NOT NULL,
  reference_id UUID
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  pic_employee_id UUID REFERENCES employee_profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before_json JSONB,
  after_json JSONB,
  reason TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

CREATE TABLE IF NOT EXISTS app_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  value_json JSONB NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS receipt_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL DEFAULT 'KANDANG AYAM BABEH',
  logo_url TEXT NOT NULL DEFAULT '',
  show_logo BOOLEAN NOT NULL DEFAULT FALSE,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  footer_message TEXT NOT NULL DEFAULT 'Terima kasih sudah berbelanja!',
  paper_width_mm TEXT NOT NULL DEFAULT '58' CHECK (paper_width_mm IN ('58', '80')),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
