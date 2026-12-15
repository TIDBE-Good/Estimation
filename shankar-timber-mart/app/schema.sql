-- Shankar Timber Mart — database schema (SQLite)
-- Money is stored as REAL rounded to 2 decimals (all arithmetic is done with Python Decimal).
-- Dates are 'YYYY-MM-DD', timestamps 'YYYY-MM-DD HH:MM:SS' in shop local time (IST).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id                      INTEGER PRIMARY KEY,
    username                TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name               TEXT NOT NULL,
    phone                   TEXT,
    role                    TEXT NOT NULL CHECK (role IN ('admin','employee')),
    password_hash           TEXT NOT NULL,
    is_active               INTEGER NOT NULL DEFAULT 1,
    perm_view_all_customers INTEGER NOT NULL DEFAULT 1,
    perm_edit_customers     INTEGER NOT NULL DEFAULT 1,
    perm_discount           INTEGER NOT NULL DEFAULT 0,
    max_discount_pct        REAL    NOT NULL DEFAULT 0,
    perm_create_invoice     INTEGER NOT NULL DEFAULT 1,
    perm_record_payment     INTEGER NOT NULL DEFAULT 1,
    perm_view_reports       INTEGER NOT NULL DEFAULT 0,
    theme                   TEXT NOT NULL DEFAULT 'system',
    lang                    TEXT NOT NULL DEFAULT 'both',
    session_version         INTEGER NOT NULL DEFAULT 1,
    created_at              TEXT NOT NULL,
    updated_at              TEXT,
    last_login_at           TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- Company profiles (one is active: see settings key 'active_company_id'). Customers and products are shared;
-- estimates, invoices and payments remember the company that issued them (company_id, added in migrate()).
CREATE TABLE IF NOT EXISTS companies (
    id            INTEGER PRIMARY KEY,
    name          TEXT NOT NULL,
    settings_json TEXT NOT NULL DEFAULT '{}',
    logo_data     TEXT,                                   -- base64 PNG / JPG; NULL = default logo
    logo_mime     TEXT,
    sort_order    INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT
);

CREATE TABLE IF NOT EXISTS categories (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name_ta     TEXT,
    icon        TEXT NOT NULL DEFAULT 'box',
    kind        TEXT NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods','service')),
    description TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_active   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL,
    updated_at  TEXT
);

-- Products and services share one table (kind is taken from the category).
CREATE TABLE IF NOT EXISTS products (
    id            INTEGER PRIMARY KEY,
    category_id   INTEGER NOT NULL REFERENCES categories(id),
    name          TEXT NOT NULL,
    name_ta       TEXT,
    model_no      TEXT,                                   -- shop model / catalogue number (unique, optional)
    subcategory   TEXT,
    description   TEXT,
    unit          TEXT NOT NULL DEFAULT 'nos',            -- counting unit: nos, sheet, pcs, trip ...
    pricing_basis TEXT NOT NULL DEFAULT 'unit' CHECK (pricing_basis IN ('unit','sqft','cft','rft')),
    price_mode    TEXT NOT NULL DEFAULT 'fixed' CHECK (price_mode IN ('fixed','range')),
    price         REAL,                                   -- NULL = not yet set by admin
    min_price     REAL,
    max_price     REAL,
    hsn           TEXT,
    gst_rate      REAL NOT NULL DEFAULT 18,
    options_json  TEXT NOT NULL DEFAULT '{}',             -- {"sizes":[[8,4]], "Finish":[...], ...}
    features      TEXT,
    keywords      TEXT,                                   -- extra words for search / voice matching
    sort_order    INTEGER NOT NULL DEFAULT 0,
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL,
    updated_at    TEXT,
    UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS variants (
    id         INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    price      REAL,
    min_price  REAL,
    max_price  REAL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active  INTEGER NOT NULL DEFAULT 1,
    UNIQUE (product_id, name)
);

CREATE TABLE IF NOT EXISTS customers (
    id               INTEGER PRIMARY KEY,
    code             TEXT NOT NULL UNIQUE,
    name             TEXT NOT NULL,
    phone            TEXT NOT NULL,
    whatsapp         TEXT,
    email            TEXT,
    address          TEXT,
    delivery_address TEXT,
    city             TEXT,
    state            TEXT NOT NULL DEFAULT 'Tamil Nadu',
    state_code       TEXT NOT NULL DEFAULT '33',
    pincode          TEXT,
    gstin            TEXT,
    notes            TEXT,
    req_product_type TEXT,                                -- what the customer is looking for (optional)
    req_product      TEXT,
    req_size         TEXT,
    req_colour       TEXT,
    req_items        TEXT,                                -- every product asked for: JSON list (req_* = the first)
    created_by       INTEGER REFERENCES users(id),
    created_at       TEXT NOT NULL,
    updated_by       INTEGER REFERENCES users(id),
    updated_at       TEXT,
    is_deleted       INTEGER NOT NULL DEFAULT 0,
    deleted_by       INTEGER REFERENCES users(id),
    deleted_at       TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_phone ON customers(phone) WHERE is_deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_gstin ON customers(gstin) WHERE is_deleted = 0 AND gstin IS NOT NULL AND gstin <> '';
CREATE INDEX IF NOT EXISTS ix_customers_name ON customers(name);

CREATE TABLE IF NOT EXISTS estimates (
    id               INTEGER PRIMARY KEY,
    number           TEXT NOT NULL UNIQUE,
    customer_id      INTEGER NOT NULL REFERENCES customers(id),
    status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','converted','cancelled')),
    estimate_date    TEXT NOT NULL,
    estimate_time    TEXT NOT NULL,
    valid_until      TEXT,
    supply_type      TEXT NOT NULL CHECK (supply_type IN ('intra','inter')),
    place_state      TEXT NOT NULL,
    place_state_code TEXT NOT NULL,
    bill_name        TEXT NOT NULL,
    bill_phone       TEXT,
    bill_gstin       TEXT,
    billing_address  TEXT,
    delivery_address TEXT,
    discount_type    TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none','percent','amount')),
    discount_value   REAL NOT NULL DEFAULT 0,
    subtotal         REAL NOT NULL DEFAULT 0,
    discount_amount  REAL NOT NULL DEFAULT 0,
    taxable_amount   REAL NOT NULL DEFAULT 0,
    cgst             REAL NOT NULL DEFAULT 0,
    sgst             REAL NOT NULL DEFAULT 0,
    igst             REAL NOT NULL DEFAULT 0,
    total_tax        REAL NOT NULL DEFAULT 0,
    round_off        REAL NOT NULL DEFAULT 0,
    grand_total      REAL NOT NULL DEFAULT 0,
    notes            TEXT,
    client_token     TEXT UNIQUE,
    created_by       INTEGER NOT NULL REFERENCES users(id),
    created_at       TEXT NOT NULL,
    updated_by       INTEGER REFERENCES users(id),
    updated_at       TEXT,
    invoice_id       INTEGER REFERENCES invoices(id),
    cancelled_reason TEXT,
    followup_stopped_at TEXT,                             -- WhatsApp follow-ups stopped by hand (not interested ...)
    followup_stopped_by INTEGER REFERENCES users(id),
    followup_auto_at TEXT,                                -- automatic WhatsApp follow-up started (NULL = by hand)
    followup_auto_by INTEGER REFERENCES users(id),
    followup_lang    TEXT,                                -- en / ta: language of the automatic messages
    followup_start   TEXT,                                -- day 1 of the WhatsApp follow-up (NULL = not started)
    is_deleted       INTEGER NOT NULL DEFAULT 0,
    deleted_by       INTEGER REFERENCES users(id),
    deleted_at       TEXT
);
CREATE INDEX IF NOT EXISTS ix_estimates_date ON estimates(estimate_date);
CREATE INDEX IF NOT EXISTS ix_estimates_customer ON estimates(customer_id);

CREATE TABLE IF NOT EXISTS invoices (
    id               INTEGER PRIMARY KEY,
    number           TEXT NOT NULL UNIQUE,
    estimate_id      INTEGER UNIQUE REFERENCES estimates(id),
    customer_id      INTEGER NOT NULL REFERENCES customers(id),
    invoice_date     TEXT NOT NULL,
    invoice_time     TEXT NOT NULL,
    purchase_date    TEXT NOT NULL,
    due_date         TEXT,
    payment_method   TEXT,
    supply_type      TEXT NOT NULL CHECK (supply_type IN ('intra','inter')),
    place_state      TEXT NOT NULL,
    place_state_code TEXT NOT NULL,
    bill_name        TEXT NOT NULL,
    bill_phone       TEXT,
    bill_gstin       TEXT,
    billing_address  TEXT,
    delivery_address TEXT,
    discount_type    TEXT NOT NULL DEFAULT 'none',
    discount_value   REAL NOT NULL DEFAULT 0,
    subtotal         REAL NOT NULL DEFAULT 0,
    discount_amount  REAL NOT NULL DEFAULT 0,
    taxable_amount   REAL NOT NULL DEFAULT 0,
    cgst             REAL NOT NULL DEFAULT 0,
    sgst             REAL NOT NULL DEFAULT 0,
    igst             REAL NOT NULL DEFAULT 0,
    total_tax        REAL NOT NULL DEFAULT 0,
    round_off        REAL NOT NULL DEFAULT 0,
    grand_total      REAL NOT NULL DEFAULT 0,
    amount_paid      REAL NOT NULL DEFAULT 0,
    balance          REAL NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid','cancelled')),
    notes            TEXT,
    client_token     TEXT UNIQUE,
    created_by       INTEGER NOT NULL REFERENCES users(id),
    created_at       TEXT NOT NULL,
    updated_by       INTEGER REFERENCES users(id),
    updated_at       TEXT,
    cancelled_by     INTEGER REFERENCES users(id),
    cancelled_at     TEXT,
    cancel_reason    TEXT
);
CREATE INDEX IF NOT EXISTS ix_invoices_date ON invoices(invoice_date);
CREATE INDEX IF NOT EXISTS ix_invoices_customer ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS ix_invoices_status ON invoices(status);

-- Line items for both estimates and invoices.
CREATE TABLE IF NOT EXISTS doc_items (
    id           INTEGER PRIMARY KEY,
    doc_type     TEXT NOT NULL CHECK (doc_type IN ('estimate','invoice')),
    doc_id       INTEGER NOT NULL,
    line_no      INTEGER NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('goods','service')),
    product_id   INTEGER REFERENCES products(id),
    variant_id   INTEGER REFERENCES variants(id),
    category     TEXT,
    name         TEXT NOT NULL,
    variant_name TEXT,
    specs_json   TEXT NOT NULL DEFAULT '{}',
    notes        TEXT,
    pricing_basis TEXT NOT NULL,
    unit         TEXT NOT NULL,
    length       REAL,
    width        REAL,
    thickness    REAL,
    qty          REAL NOT NULL,
    measure      REAL NOT NULL,      -- billed quantity in pricing-basis units (sq.ft / cu.ft / r.ft / units)
    rate         REAL NOT NULL,
    gross        REAL NOT NULL,
    discount     REAL NOT NULL DEFAULT 0,
    taxable      REAL NOT NULL,
    gst_rate     REAL NOT NULL,
    hsn          TEXT,
    cgst         REAL NOT NULL DEFAULT 0,
    sgst         REAL NOT NULL DEFAULT 0,
    igst         REAL NOT NULL DEFAULT 0,
    total        REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_doc_items_doc ON doc_items(doc_type, doc_id);
CREATE INDEX IF NOT EXISTS ix_doc_items_product ON doc_items(product_id);

CREATE TABLE IF NOT EXISTS payments (
    id           INTEGER PRIMARY KEY,
    receipt_no   TEXT NOT NULL UNIQUE,
    invoice_id   INTEGER REFERENCES invoices(id),
    estimate_id  INTEGER REFERENCES estimates(id),
    customer_id  INTEGER NOT NULL REFERENCES customers(id),
    amount       REAL NOT NULL CHECK (amount > 0),
    method       TEXT NOT NULL,
    reference    TEXT,
    paid_at      TEXT NOT NULL,
    notes        TEXT,
    client_token TEXT UNIQUE,
    created_by   INTEGER NOT NULL REFERENCES users(id),
    created_at   TEXT NOT NULL,
    is_void      INTEGER NOT NULL DEFAULT 0,
    void_reason  TEXT,
    voided_by    INTEGER REFERENCES users(id),
    voided_at    TEXT
);
CREATE INDEX IF NOT EXISTS ix_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS ix_payments_estimate ON payments(estimate_id);

CREATE TABLE IF NOT EXISTS counters (
    name       TEXT NOT NULL,
    fy         TEXT NOT NULL,
    next_value INTEGER NOT NULL,
    PRIMARY KEY (name, fy)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER,
    username    TEXT,
    action      TEXT NOT NULL,
    entity      TEXT,
    entity_id   INTEGER,
    summary     TEXT,
    details     TEXT,
    ip          TEXT,
    created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_audit_created ON audit_log(created_at);

-- Voice learning: what the speech engine heard → what the person meant (learned from corrections, shop-wide)
CREATE TABLE IF NOT EXISTS voice_memory (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL,                 -- which answer: name, city, req_product, req_colour, ...
    heard      TEXT NOT NULL,                 -- normalised heard text
    value      TEXT NOT NULL,                 -- what it really was
    lang       TEXT,
    uses       INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (kind, heard)
);

-- WhatsApp follow-up of an estimate not yet billed: one message a day for 7 days after the estimate date
CREATE TABLE IF NOT EXISTS estimate_followups (
    id          INTEGER PRIMARY KEY,
    estimate_id INTEGER NOT NULL REFERENCES estimates(id),
    day         INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),
    lang        TEXT,
    sent_at     TEXT NOT NULL,
    sent_by     INTEGER REFERENCES users(id),
    UNIQUE (estimate_id, day)
);

-- Automatic follow-ups: messages waiting for the WhatsApp sender program (whatsapp-sender/) on the shop computer
CREATE TABLE IF NOT EXISTS whatsapp_outbox (
    id          INTEGER PRIMARY KEY,
    estimate_id INTEGER NOT NULL REFERENCES estimates(id),
    day         INTEGER NOT NULL,
    phone       TEXT NOT NULL,
    body        TEXT NOT NULL,
    lang        TEXT,
    status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','cancelled')),
    error       TEXT,
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL,
    claimed_at  TEXT,
    sent_at     TEXT,
    wa_id       TEXT,                       -- WhatsApp's id of the sent message (its ticks are matched on it)
    ack         INTEGER NOT NULL DEFAULT 0, -- ticks: 1 sent ✓, 2 delivered ✓✓, 3 read (blue ✓✓)
    delivered_at TEXT,
    seen_at     TEXT,
    UNIQUE (estimate_id, day)
);
-- (its index on wa_id is made in app/__init__.py migrate(): older databases get the column there first)

-- One-to-one WhatsApp chat with a customer (Follow-ups → a customer → chat): messages typed in the app (out, sent by
-- the WhatsApp sender program) and the customer's replies (in). phone = 91 + 10 digits. wa_id = WhatsApp's message id.
CREATE TABLE IF NOT EXISTS whatsapp_chat (
    id          INTEGER PRIMARY KEY,
    phone       TEXT NOT NULL,
    direction   TEXT NOT NULL CHECK (direction IN ('in','out')),
    body        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('queued','sending','sent','failed','cancelled')),
    error       TEXT,
    wa_id       TEXT UNIQUE,
    estimate_id INTEGER REFERENCES estimates(id),
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL,
    claimed_at  TEXT,
    sent_at     TEXT,
    read_at     TEXT,                       -- in: opened in the app (or read on the company phone)
    ack         INTEGER NOT NULL DEFAULT 0, -- out: ticks, 1 sent ✓, 2 delivered ✓✓, 3 read (blue ✓✓)
    delivered_at TEXT,
    seen_at     TEXT,
    remote_jid  TEXT,                       -- in: the chat's WhatsApp address, to send the customer a read receipt
    receipt_at  TEXT,                       -- in: when the customer was shown blue ticks for it
    file_name   TEXT,                       -- out: a PDF sent with the message (the text is its caption)
    file_ref    TEXT,                       -- out: which document it is, e.g. invoice:12
    file_data   TEXT                        -- out: the PDF (base64) until it is sent: kept in the database, not on
                                            --      disk, so it works on Vercel too (cleared once sent or failed)
);
CREATE INDEX IF NOT EXISTS ix_whatsapp_chat_phone ON whatsapp_chat(phone, id);

CREATE TABLE IF NOT EXISTS login_attempts (
    id         INTEGER PRIMARY KEY,
    username   TEXT,
    ip         TEXT,
    success    INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_login_attempts ON login_attempts(username, created_at);
