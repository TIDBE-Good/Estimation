# Shankar Timber Mart — Estimation, Sales, Billing & Business Manager

A complete web app for **SHANKAR TIMBER MART**, 178-C, Mettupalayam Road, Coimbatore
(98422 12578 · 98422 12576 · info@shankartimbermart.com · www.shankartimbermart.com).

Staff use it for customers, estimates, GST bills and payments. The admin uses it for prices, products, staff, settings and reports.
It works on a phone, tablet or computer, uses large buttons with English + Tamil labels, and has **light and dark mode**.

---

## 1. Quick start

You need **Python 3.10 or newer** ([python.org](https://www.python.org/downloads/)). On Windows, tick **“Add Python to PATH”** when installing.

**Windows:** double-click `start_windows.bat`. The first run installs everything (about one minute), then the app opens in the browser.

**Linux / macOS:**
```bash
./start_linux_mac.sh
```

**Manual setup (any system):**
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate      Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # optional: edit settings
python manage.py run            # → http://localhost:8000
```

Other phones and computers on the **same Wi-Fi** can open `http://<this-computer's-IP>:8000`.
To find the IP, run `ipconfig` (Windows) or `ip addr` (Linux).

### First login
| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `Admin@123` (or `ADMIN_PASSWORD` from `.env`) |

A yellow banner reminds you to **change the default password** (My Account → Change password).

### First things the admin should do
1. **Company Settings:** add the company GSTIN, bank/UPI details and terms. The logo is already set; you can upload another.
2. **Price List:** every product starts with a **sample rate** and standard sizes, so a demo can bill straight away (set once per database; see `app/sample_prices.py`). Replace them with your real prices. `python manage.py sample-prices` puts the sample rates back.
3. **Staff & Users:** create a login for each employee and tick what they may do.

---

## 2. Try it with demo data (optional)

Demo data uses a **separate database**, so your real data stays clean.

```bash
# Linux/macOS
DATABASE_PATH=instance/demo.db python manage.py demo
DATABASE_PATH=instance/demo.db DEMO_MODE=1 python manage.py run

# Windows (cmd)
set DATABASE_PATH=instance\demo.db
python manage.py demo
set DEMO_MODE=1
python manage.py run
```

| Role | Username | Password | Permissions |
|---|---|---|---|
| Admin | `admin` | `Admin@123` | everything |
| Staff | `ravi` | `Employee@123` | all customers, billing, payments, discount up to 5% |
| Staff | `priya` | `Employee@123` | only her own customers, no discount |

The demo loads **sample prices** for testing only. These are *not* Shankar Timber Mart prices.

---

## 3. What it does

### Staff (employee)
- **New Estimate in 3 steps:** Customer → Items → Review & Save.
  - Find a customer by phone/name, or add a new one. Each customer gets an automatic ID: `STM-C-00001`.
  - Tap a category, then a product. Choose the thickness/type, size (8×4, 7×3… or custom), finish/brand, and quantity (+/− buttons). The amount is calculated live.
  - Add charges with one tap: transport, loading/unloading, labour, installation, cutting, planing, door/frame making.
  - Review: dates, place of supply, addresses, discount (only if allowed) and notes, with a live GST breakdown.
- **Make Bill:** turn an estimate into a GST tax invoice in one step, without retyping anything. Set the bill date and time, purchase date, due date, payment method, and any amount paid now.
- **Receive advance / payment.** The status updates automatically (Unpaid → Part paid → Paid), and a receipt is created for each payment.
- **PDF, Print, Share PDF and WhatsApp** for quotations, invoices and receipts.
- Staff can **see prices but never change them**, cannot open admin pages, and **cannot delete anything**. The server enforces all of this, not just the screen.

### Admin
- **Price List:** edit every price on one screen. **Fixed** means staff must use that price. **Range** means staff may quote between a minimum and maximum. Each option (6 mm, 12 mm, 18 mm…) can have its own price.
- **Products & Categories:** add or edit products, Tamil names, options, sizes, spec choices, unit, pricing basis, HSN/SAC and GST rate. Products used on old bills are hidden instead of deleted.
- **Staff & Users:** create staff, set permissions (see all customers, edit customers, make bills, receive payments, give discount up to X%, view reports) and reset passwords. **Deactivating a user logs them out immediately.**
- **Company Settings:** name, address, GSTIN, state, logo, document number prefixes, validity and due days, terms, bank and UPI details.
- **Cancel bills** (bills are never deleted, as GST rules require), **void receipts**, delete and restore customers and estimates (**Recycle Bin**).
- **Audit Log:** every price, product, GST, settings and user change shows *before → after*, plus every estimate, bill, payment, cancellation, login and export.
- **Backup & Export:** one-click full database download and CSV (Excel) exports. An **automatic daily backup** is made on startup; the last 14 are kept in `instance/backups/`.

### Dashboard & Reports
- Estimates (today, this month, all time), conversion rate, sales, money collected, outstanding and overdue amounts, GST totals, bill status counts, top products, recent estimates and bills, employee activity, customer growth, and a sales chart.
- Filters by date, employee and product. Staff without report permission see only their own numbers.
- **Reports** (screen, print or CSV): Sales Register, GST Summary (rate × B2B/B2C × intra/inter-state), HSN/SAC Summary, Outstanding, Product-wise Sales, Employee Performance, Payments, Estimate Register.

### Voice, handwriting and keyboard
- **Assistant (the big mic button):** speak in English (India) or Tamil, for example:
  *“customer Ravi phone 98765 43210, ten sheets 18 mm waterproof plywood 8 by 4, 5 flush doors 7 by 3, transport 800, discount 5 percent”*.
  It fills in the customer, products, options, sizes, quantities, charges, discount and notes, and shows everything for you to **tick and confirm** before anything is added. Nothing is ever saved or billed automatically.
  - It understands spoken numbers (“two thousand five hundred”), Indian sizes (“8 into 4”), timber sizes (“10 feet 6 by 4 inch”), product nicknames (“ply”, “BWP”) and Tamil product names.
  - Voice needs **Chrome or Edge** (Android, Windows, Mac). The parser runs on your own server and **works offline**. Optionally set `AI_ASSISTANT_MODE=llm` and `ANTHROPIC_API_KEY` in `.env` to use Claude; if that fails, the app falls back to the built-in parser.
- **Fill by voice (New Estimate and New Customer):** a voice agent asks one question at a time, in English or Tamil, and understands much more than the question asked.
  - **Numbers the way people say them:** “nine eight double four…”, “ninety eight forty two…”, a mobile number said in two parts, Tamil numbers (“இருபத்தஞ்சு” = 25, “ஏழரை” = 7½, “எட்டுக்கு நாலு” = 8 by 4), “a dozen”, “three fourth inch” (19 mm), “84 by 36 inches” (7 × 3 ft).
  - **Names, places and products from your shop:** Tamil names are written the usual English way (“கோகுல் ஆனந்த்” → Gokul Anand). It knows Tamil Nadu towns and Coimbatore areas in Tamil and English (“கோவை” → Coimbatore, “மதுரையிலிருந்து” → Madurai), shop words (“ply”, “sunmica”, “BWP”, “MR”), and every product's **Search & voice words** from the product page.
  - **It checks with you:** a sentence is not taken as a name (“That sounded like a sentence”), a new town is read back for a “yes”, and “ply” gets “Which one? Commercial, Waterproof…” instead of a guess.
  - **Commands any time:** “go back”, “repeat”, “change the mobile number”, “change the size”, “start again”, “stop”, “help”. On the New Customer summary, say “yes” to add the customer.
  - It **learns** from every correction made in the shop, for everyone.
- **Mic and pen on every box:** when you tap into any text or number field, small 🎤 and ✍ buttons appear.
  - 🎤 dictates into that field. In a customer's details it understands the field: a name without “my name is”, a mobile number from spoken digits, an address (its town and pincode go into their own boxes).
  - ✍ opens a **handwriting pad**. Write one letter or number at a time with a finger or stylus; it is recognised **offline in the browser**. Wrong guess? Tap the right character and the app learns your handwriting (saved on that device).
  - Choose **123** (numbers) or **ABC** (letters) on the pad for best accuracy. It supports English capitals, digits, `-` and `/`.
- The keyboard always works too, and all three can be mixed in the same form.

### Light / dark mode and Tamil labels
- The ☀/☾ button at the top switches between light and dark mode. The choice is saved per user. **My Account** also offers “Same as device”. PDFs always print in light colours.
- The **文A** button shows or hides the Tamil sub-labels.

---

## 4. GST & calculation rules
- **Intra-state** (place of supply = Tamil Nadu, code 33) → **CGST + SGST**, half the rate each. **Inter-state** → **IGST**.
  - Place of supply comes from the customer's state, or from the first two digits of their GSTIN, and can be changed per estimate.
- How each line is measured:
  - **Per piece/unit:** quantity.
  - **Per sq.ft:** Length(ft) × Width(ft) × quantity (for example, 10 sheets of 8×4 = 320 sq.ft).
  - **Per cu.ft (timber):** Length(ft) × Width(in) × Thickness(in) ÷ 144 × quantity.
  - **Per running ft:** Length(ft) × quantity.
- A **discount** is spread across the lines *before* tax, so mixed GST rates stay correct.
- Tax is calculated per line, rounded to paise. The grand total is rounded to the nearest rupee and the round-off is shown (this can be switched off in Settings).
- All maths uses exact decimals on the server, which is the single source of truth. The screen preview asks the server.
- Numbers restart every financial year (April–March), with no gaps: `EST/26-27/0001`, `INV/26-27/0001`, `RCT/26-27/0001` (at most 16 characters, as GST requires).
- Default GST rates are **18%** for timber, plywood/MDF, doors, windows, interiors and services, following GST 2.0 (22-Sep-2025). Typical HSN codes are pre-filled (4407, 4412, 4411, 4418, 3925, 7610, 9403…). **Please confirm the rates and HSN/SAC codes with your tax consultant**; the admin can edit all of them.

---

## 5. Security
- Passwords are hashed (PBKDF2-SHA256, 600k rounds). Wrong passwords are refused and recorded; set `LOGIN_LOCKOUT=1` to also block logins for 15 minutes after 5 wrong passwords (off by default).
- Session cookies are HttpOnly and SameSite. CSRF is blocked with a per-session token on every change, and the API accepts JSON only.
- Every permission is checked on the **server**. Deactivation and password resets log the user out everywhere.
- A strict Content-Security-Policy and security headers are set. There are no third-party scripts or CDNs; everything runs from your own server.
- Records are never hard-deleted: customers and estimates are soft-deleted, bills are cancelled, and receipts are voided. The audit trail covers all of these.
- Double taps cannot create duplicate estimates, bills or receipts (idempotency tokens). Duplicate customers are blocked by phone number and GSTIN.

For internet-facing use, put it behind HTTPS (for example nginx or Caddy) and set `SESSION_COOKIE_SECURE=1` and `TRUST_PROXY=1`.

---

## 6. Backups

### Make a backup
- Admin → **Backup & Export** → *Download backup now*, or run `python manage.py backup`.
- An automatic daily copy is saved in `instance/backups/`.

### Restore a backup
1. Stop the app.
2. Copy the backup file over `instance/shankar_timber.db`. Keep the old file aside, and delete any `shankar_timber.db-wal` / `-shm` files.
3. Start the app.

Keep weekly copies on a pen drive or in the cloud.

---

## 7. Management commands
```bash
python manage.py run [--port 8000] [--dev]       # start (uses Waitress when installed)
python manage.py init                            # create DB + catalogue + admin
python manage.py create-user USERNAME "Full Name" [--admin]
python manage.py reset-password USERNAME         # also re-activates the account
python manage.py backup [PATH]
python manage.py demo                            # demo data (use a demo DATABASE_PATH!)
python manage.py sample-prices                   # reset every product to the sample rates
```

## 8. Configuration (`.env`)
See `.env.example`. The main settings are `PORT`, `ADMIN_PASSWORD`, `SECRET_KEY`, `DATABASE_PATH`, `BACKUP_DIR`, `SESSION_IDLE_MINUTES`, `SESSION_COOKIE_SECURE`, `TRUST_PROXY`, `APP_UTC_OFFSET`, `DEMO_MODE`, and the optional `AI_ASSISTANT_MODE` / `ANTHROPIC_API_KEY` / `AI_MODEL`.

### Several companies / one company per deployment
Settings → Companies holds several company profiles (name, address, GSTIN, bank, bill numbering, logo, colour theme).
The **active** company is used everywhere: login page, menu, browser tab title and icon, "install app" name, new bills
and their PDFs. Customers and products are shared.

To lock a deployment (e.g. on **Vercel**) to one company, set the environment variable `ACTIVE_COMPANY` to that
company's exact name (or its id) in Vercel → Project → Settings → Environment Variables, then redeploy:

```
ACTIVE_COMPANY=Skill Star Digital Solutions
```

That deployment then always shows only that company, and switching company is blocked there. The online database
(Neon) is separate from the one on your computer, so create the company (and upload its logo) once in the deployed
app's Settings first — the name must match.

## 9. Tests
```bash
pip install pytest
python -m pytest -q
# the voice agent's understanding alone (thousands of spoken sentences; needs Node.js 22+):
node tests/voice_brain_test.mjs
```
There are 36 tests. They cover:
- GST maths: intra/inter-state, mixed rates, discount spreading, rounding, sq.ft/cu.ft/r.ft.
- Number-to-words, GSTIN checksums, and numbering that restarts each financial year.
- Security: role checks on every admin API, staff unable to delete, deactivation lockout, CSRF, login lockout.
- Price rules: fixed and range prices, price not set, discount limits.
- Customers: duplicate prevention and who can see which customers.
- The full estimate → advance → bill → payment → void flow.
- PDFs, reports, CSV exports, backup, and the voice/text assistant parser.

## 10. Project layout
```
app/
  __init__.py        app factory, security headers, auto-backup, first-run setup
  schema.sql         database schema (also in docs/DATABASE_SCHEMA.sql)
  seed.py            catalogue from the company brochure (no prices)
  auth.py            login, sessions, CSRF, permissions, audit trail
  calc.py            pricing rules + GST engine
  customers.py  documents.py  reports.py  admin.py  api_core.py   REST API
  pdf.py             quotation / tax invoice / receipt PDFs
  assistant.py       natural-language order parser (+ optional Claude)
  numbering.py  settings_store.py  util.py  db.py
  fonts/             DejaVu Sans (for the ₹ symbol in PDFs)
  static/            single-page app (no build step): index.html, css/, js/, img/
    js/handwriting.js  offline handwriting recogniser ($P point-cloud)
    js/assistant.js    voice assistant;  js/inputhelper.js  mic/pen on every field
    js/voicecustomer.js  Fill by voice;  js/voicebrain.js  what spoken answers mean;  js/voicedata.js  its word lists
manage.py  demo_data.py  tests/  docs/MASTER_PROMPT.md
```

**Stack:** Python 3.10+, Flask, SQLite (WAL mode), ReportLab, and vanilla JavaScript ES modules. There is nothing to compile. Icons are Lucide (ISC licence) and the PDF font is DejaVu (free licence, see `app/fonts/`).

## 11. Limits & notes
- Voice recognition uses the browser's speech service. In Chrome this needs internet; the order parsing itself does not. In Firefox and other browsers without speech support, use the keyboard or the handwriting pad.
- Handwriting covers English capital letters, digits, `-` and `/`. Tamil handwriting is not supported yet.
- WhatsApp sharing opens WhatsApp with a ready message. On phones, **Share PDF** attaches the actual PDF file. On computers it downloads the PDF for you to attach.
- E-invoice (IRN), e-way bill and stock/inventory tracking are not included. See `docs/MASTER_PROMPT.md` → *Nice-to-have (v2+)*.
