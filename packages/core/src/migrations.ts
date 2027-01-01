import type { DbAdapter } from './db.js';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  stock_milli INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL CHECK (unit IN ('un', 'kg')),
  ean TEXT,
  min_stock_milli INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_products_ean ON products (ean) WHERE ean IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_products_deleted_at ON products (deleted_at);
CREATE INDEX IF NOT EXISTS idx_products_favorite ON products (is_favorite) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS stock_ledger (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('entrada_compra', 'saida_venda', 'ajuste_manual', 'estorno')),
  qty_milli INTEGER NOT NULL,
  unit_cost_cents INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  reference_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_product ON stock_ledger (product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_ledger_type ON stock_ledger (type);
CREATE INDEX IF NOT EXISTS idx_stock_ledger_reference ON stock_ledger (reference_id) WHERE reference_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  opening_float_cents INTEGER NOT NULL CHECK (opening_float_cents >= 0),
  expected_cash_cents INTEGER,
  counted_cash_cents INTEGER,
  difference_cents INTEGER,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  notes TEXT,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cash_sessions_status ON cash_sessions (status);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_opened_at ON cash_sessions (opened_at);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('sangria', 'reforco')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (cash_session_id) REFERENCES cash_sessions (id)
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements (cash_session_id, created_at);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('completed', 'voided')),
  void_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (cash_session_id) REFERENCES cash_sessions (id)
);

CREATE INDEX IF NOT EXISTS idx_sales_session ON sales (cash_session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales (status);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales (created_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('un', 'kg')),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sale_id) REFERENCES sales (id),
  FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items (product_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash', 'pix', 'card')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  received_cents INTEGER NOT NULL CHECK (received_cents >= 0),
  change_cents INTEGER NOT NULL DEFAULT 0 CHECK (change_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sale_id) REFERENCES sales (id)
);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_method ON sale_payments (method);
`,
  },
  {
    version: 2,
    name: 'store_settings_product_images_custom_payments',
    sql: `
ALTER TABLE products ADD COLUMN image_url TEXT;

CREATE TABLE IF NOT EXISTS store_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sale_payments_new (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (length(trim(method)) > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  received_cents INTEGER NOT NULL CHECK (received_cents >= 0),
  change_cents INTEGER NOT NULL DEFAULT 0 CHECK (change_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (sale_id) REFERENCES sales (id)
);

INSERT INTO sale_payments_new (
  id, sale_id, method, amount_cents, received_cents, change_cents,
  created_at, updated_at, deleted_at
)
SELECT
  id, sale_id, method, amount_cents, received_cents, change_cents,
  created_at, updated_at, deleted_at
FROM sale_payments;

DROP TABLE sale_payments;
ALTER TABLE sale_payments_new RENAME TO sale_payments;

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_method ON sale_payments (method);
`,
  },
  {
    version: 3,
    name: 'add_product_sku',
    sql: `
ALTER TABLE products ADD COLUMN sku TEXT;
CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku) WHERE sku IS NOT NULL AND deleted_at IS NULL;
`,
  },
  {
    version: 4,
    name: 'saved_purchases_sale_review_dispatch',
    sql: `
CREATE TABLE IF NOT EXISTS saved_purchases (
  id TEXT PRIMARY KEY,
  label TEXT,
  customer_name TEXT,
  customer_email TEXT,
  customer_phone TEXT,
  notes TEXT,
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'converted', 'discarded')),
  converted_sale_id TEXT,
  sent_at TEXT,
  sent_via TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_saved_purchases_status_created ON saved_purchases (status, created_at);

CREATE TABLE IF NOT EXISTS saved_purchase_items (
  id TEXT PRIMARY KEY,
  saved_purchase_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('un', 'kg')),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (saved_purchase_id) REFERENCES saved_purchases (id),
  FOREIGN KEY (product_id) REFERENCES products (id)
);

CREATE INDEX IF NOT EXISTS idx_saved_purchase_items_purchase ON saved_purchase_items (saved_purchase_id);

ALTER TABLE sales ADD COLUMN customer_name TEXT;
ALTER TABLE sales ADD COLUMN customer_email TEXT;
ALTER TABLE sales ADD COLUMN customer_phone TEXT;
ALTER TABLE sales ADD COLUMN notes TEXT;
ALTER TABLE sales ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending_review';
ALTER TABLE sales ADD COLUMN sent_at TEXT;
ALTER TABLE sales ADD COLUMN sent_via TEXT;
`,
  },
  {
    version: 5,
    name: 'loyalty_customers_and_rewards',
    sql: `
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  phone_normalized TEXT NOT NULL,
  name TEXT,
  email TEXT,
  birthday TEXT,
  notes TEXT,
  whatsapp_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp_opt_in IN (0, 1)),
  whatsapp_opt_in_at TEXT,
  loyalty_progress_cents INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_progress_cents >= 0),
  loyalty_rewards_available INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_rewards_available >= 0),
  last_purchase_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone_normalized ON customers (phone_normalized) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('earn', 'reward_unlocked', 'redeem', 'reversal', 'expiration', 'manual_adjust')),
  spend_delta_cents INTEGER NOT NULL DEFAULT 0,
  rewards_delta INTEGER NOT NULL DEFAULT 0,
  sale_id TEXT,
  product_id TEXT,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (customer_id) REFERENCES customers (id)
);

CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_customer ON loyalty_ledger (customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_sale ON loyalty_ledger (sale_id);

ALTER TABLE sales ADD COLUMN customer_id TEXT;
ALTER TABLE sales ADD COLUMN loyalty_earned_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN loyalty_rewards_unlocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN loyalty_rewards_redeemed INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales (customer_id, created_at) WHERE customer_id IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE sale_items ADD COLUMN is_loyalty_reward INTEGER NOT NULL DEFAULT 0 CHECK (is_loyalty_reward IN (0, 1));
`,
  },
  {
    version: 6,
    name: 'product_and_sale_taxes',
    sql: `
ALTER TABLE products ADD COLUMN is_taxable INTEGER NOT NULL DEFAULT 0 CHECK (is_taxable IN (0, 1));
ALTER TABLE products ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0);

ALTER TABLE sales ADD COLUMN subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0);
ALTER TABLE sales ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0);
UPDATE sales SET subtotal_cents = total_cents WHERE subtotal_cents = 0 AND total_cents > 0;

ALTER TABLE sale_items ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0);
ALTER TABLE sale_items ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0);

ALTER TABLE saved_purchases ADD COLUMN subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0);
ALTER TABLE saved_purchases ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0);
UPDATE saved_purchases SET subtotal_cents = total_cents WHERE subtotal_cents = 0 AND total_cents > 0;

ALTER TABLE saved_purchase_items ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0);
ALTER TABLE saved_purchase_items ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0);
`,
  },
  {
    version: 7,
    name: 'cash_session_drawer_methods_snapshot',
    sql: `
ALTER TABLE cash_sessions ADD COLUMN cash_drawer_methods_json TEXT;
`,
  },
];

export async function runMigrations(db: DbAdapter): Promise<void> {
  await db.init();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const rows = await db.query<{ version: number }>('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.execute(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()],
      );
    });
  }
}
