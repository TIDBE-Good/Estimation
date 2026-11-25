# Shankar Timber Mart Business Manager — Master Prompt

## 1. Overview
Build a complete, production-ready **Estimation, Sales, Billing & Business Management web app** for **SHANKAR TIMBER MART**, a timber, plywood, doors, windows and modular-interiors dealer at 178-C, Mettupalayam Road, Coimbatore (Tamil Nadu). It is used daily at the shop counter and on site visits by staff, many of whom have **little or no computer experience**. Every screen must be usable by tapping large buttons, with minimal typing, guided steps, clear icons and **English + Tamil** labels. Staff create customers and estimates and convert them to GST-compliant invoices. The admin (owner) controls prices, products, GST, staff permissions and reports. Correct calculations, security and real working features matter more than decoration.

Company details (print on every document): SHANKAR TIMBER MART — "Finest Quality Products" · 178-C, Mettupalayam Road, Coimbatore · 98422 12578, 98422 12576 · info@shankartimbermart.com · www.shankartimbermart.com.

## 2. Target Platform & Stack
- Platform: responsive web app (phone, tablet, desktop) that runs on the shop's own PC or a small server and is reached from any device on the LAN.
- Suggested stack (practical, few dependencies, easy to run on Windows or Linux):
  - Backend: Python 3.10+ with Flask, SQLite (one file, WAL mode), Werkzeug password hashing, ReportLab for PDFs.
  - Frontend: a no-build vanilla-JS single-page app (ES modules), CSS custom properties for theming, inline SVG icons.
  - Optional: Waitress as the production WSGI server, and an optional `ANTHROPIC_API_KEY` to improve the AI assistant (it must work fully without one).
- Deliver as a **zip file** with the complete project, README, `.env.example`, a database schema file, a seed/init script, demo credentials and automated tests.

## 3. Core Features (v1)
1. **Secure login** with roles (Admin, Employee); server-side sessions; deactivated users are locked out immediately.
2. **Dark mode / light mode toggle** on every screen, including the login page. Follow the system preference on first visit, remember each user's choice, and keep good contrast in both themes. Printed and PDF documents always use the light theme.
3. **Bilingual UI**: English labels with Tamil sub-labels on main buttons and navigation, plus a switch to hide the Tamil text.
4. **Dashboard**: totals for estimates (all, today, this month), conversion rate, sales, amount collected, outstanding, paid/partial/unpaid invoice counts, GST totals, top-selling products, recent estimates and bills, employee activity, customer growth chart. Filters by date range, employee and product.
5. **Customer management**: auto customer ID (e.g. `STM-C-00001`); name, phone (unique), WhatsApp, email, billing and delivery address, state, GSTIN (validated, and the state is auto-detected from it). Searchable by name, phone, ID or GSTIN. Each customer has a history page with estimates, invoices, purchased products and their specs, payments, total spent and balance.
6. **Catalogue** seeded from the company brochure: Timber (hardwood and softwood species), Plywood/MDF (9 types), Doors (6 types plus WPC), Windows & Doors (UPVC, Aluminium, Hybrid, Engineered wood; slider, casement, tilt & turn, combination, villa, bay, glass-to-glass, louvres), Modular Interiors (kitchen, wardrobe, TV unit, turnkey home/office) and Services (cutting, planing, door making, door-frame and window-frame making, transport, labour, installation, loading/unloading). Products have variants (thickness/size), spec options (finish, brand, material), unit, HSN and GST rate. **No real prices are seeded**: the admin enters them.
7. **Pricing rules**: each product or variant is either *Fixed price* (rate locked) or *Price range* (staff may quote between the admin's min and max). Pricing basis is per piece, per sq.ft (L×W in feet), per cu.ft (timber: L ft × W in × T in ÷ 144) or per running ft. The server rejects any rate outside the rules.
8. **Estimate builder**: a guided 3-step flow (Customer → Items → Review & Save). Big category tiles, then product buttons, then a configuration sheet for variant, size, thickness, finish, quantity and notes, with a live line amount. Optional charges come from admin-defined services. A discount is allowed only if the employee has permission, and only up to their max %. Shows a live GST breakdown.
9. **GST engine**: CGST + SGST when the place of supply is Tamil Nadu (company state), IGST otherwise. Per-line GST rates. Document discount is spread across lines before tax. Grand total is rounded to the nearest rupee with a round-off line. All rates are editable by the admin.
10. **Convert estimate → invoice** in one tap with no re-entry. Capture purchase date, exact time, due date, payment method, advance, billing and delivery address, GSTIN and notes. Numbering is unique and gap-free per financial year (`EST/26-27/0001`, `INV/26-27/0001`, `RCT/26-27/0001`).
11. **Payments**: record advance and part payments (cash/UPI/card/bank/cheque). Status updates automatically (Unpaid/Partial/Paid). A receipt is generated for each payment.
12. **PDF and print**: professional Quotation, Tax Invoice and Payment Receipt with logo, company details, customer details, itemised specs and dimensions, HSN, GST breakdown, amount in words (Indian system), terms and signature area.
13. **AI assistant (voice)**: a microphone button that uses browser speech recognition (en-IN / ta-IN) and natural-language parsing to turn speech like *"customer Ravi 9876543210, 10 sheets 18 mm waterproof plywood 8 by 4, transport 800"* into structured customer fields, items, quantities, dimensions and charges. It shows what it understood for confirmation before anything is added. It never saves or finalises on its own.
14. **Handwriting input**: a handwriting pad that recognises written digits and letters, offline in the browser, one character at a time. It shows tap-to-correct alternatives and learns from corrections. It can fill any focused field or the assistant box.
15. **Keyboard input** everywhere. Voice, handwriting and typing work together on the same fields through a small helper toolbar that appears on the focused field.
16. **Admin portal**: users (create, edit, activate/deactivate, reset password, per-user permissions), categories, products, variants, prices and ranges, services and charges, GST/HSN, company settings, logo, document prefixes and terms, reports, audit log, recycle bin, backups and CSV exports.
17. **Reports**: sales register, GST summary by rate and HSN (CGST/SGST/IGST), outstanding/receivables, product-wise sales, employee performance, payments collected. Date, employee and product filters; CSV export.
18. **Audit trail** of every price/product/GST/settings change (before → after), user change, login, estimate/invoice/payment create, convert, cancel, delete and restore.

## 4. Nice-to-Have Features (v2+)
1. WhatsApp share of PDF links (wa.me deep link with message is acceptable in v1 if easy).
2. Stock/inventory tracking per variant with low-stock alerts.
3. Purchase orders and supplier management.
4. GSTR-1 JSON export and e-invoice (IRN) / e-way bill integration.
5. Multi-branch support.
6. Offline-first PWA with background sync.
7. SMS/WhatsApp payment reminders for overdue invoices.
8. Tamil handwriting recognition.

## 5. User Roles & Auth
- **Admin**: full access. Only the admin can create or change products, categories, prices, price ranges, GST rates, services/charges, settings and users. Can edit or delete customers (soft delete with a restore option), cancel invoices (never hard-delete), void payments, delete/restore estimates and view all reports.
- **Employee**: can create customers, search and view customers (all, or only their own, as set by permission), create and edit their own open estimates, view prices but never edit them, and quote within allowed ranges. Can convert to invoice, record payments and apply discounts only if the admin grants those permissions. **Can never delete anything.** Cannot open admin pages, and the backend rejects such requests with 403.
- Per-employee permissions: view all customers, edit customers, apply discount (max %), create invoices, record payments, view reports.
- Security: hashed passwords, login rate limiting, CSRF protection, HttpOnly/SameSite cookies, session timeout, every rule enforced server-side.

## 6. Data Model
- `User { id, username, full_name, phone, role, is_active, password_hash, perms…, max_discount_pct, theme, created_at, last_login_at }`
- `Setting { key, value }`: company profile, GSTIN, state, prefixes, terms, bank details, logo.
- `Category { id, name, name_ta, icon, sort_order, is_active }`
- `Product { id, category_id, name, name_ta, subcategory, description, unit, pricing_basis, price_mode, price, min_price, max_price, hsn, gst_rate, options_json, keywords, is_active }`
- `Variant { id, product_id, name, price, min_price, max_price, is_active }`
- `Service { id, name, name_ta, charge_basis, unit, price_mode, rate, min_rate, max_rate, sac, gst_rate, is_active }`
- `Customer { id, code, name, phone, whatsapp, email, address, delivery_address, city, state, state_code, pincode, gstin, notes, created_by, created_at, is_deleted }`
- `Estimate { id, number, customer_id, status, date, valid_until, supply_type, place_of_supply, addresses, discount_type/value, totals…, advance, notes, created_by, invoice_id, is_deleted }`
- `Invoice { id, number, estimate_id, customer snapshot…, invoice_date, invoice_time, purchase_date, due_date, payment_method, totals…, amount_paid, balance, status, notes, created_by, cancelled… }`
- `DocItem { id, doc_type, doc_id, line_no, kind(product|service), product_id, variant_id, service_id, description, specs_json, length, width, thickness, measure, qty, unit, rate, gross, discount, taxable, gst_rate, hsn, cgst, sgst, igst, total }`
- `Payment { id, receipt_no, invoice_id, customer_id, amount, method, reference, paid_at, notes, created_by, is_void }`
- `Counter { name, fy, next }`
- `AuditLog { id, user_id, username, action, entity, entity_id, details_json, ip, created_at }`

## 7. Key User Flows
**Create an estimate (employee, no typing needed)**
1. Tap "New Estimate", then search an existing customer by phone or tap "New Customer" (or speak the details).
2. Tap a category tile, then a product, then choose variant/size/finish, set quantity with +/− buttons, then "Add".
3. Tap optional charges (Transport, Labour…) and enter amounts within the allowed range.
4. Review the GST breakdown and grand total, then tap "Save Estimate". The number is generated and PDF/print/WhatsApp share are offered.

**Convert to invoice and take payment**
1. Open the estimate and tap "Convert to Invoice".
2. Confirm purchase date/time, due date, payment method and advance. The items are copied over.
3. Save. The invoice number is generated and the status is set from the advance.
4. Later, tap "Receive Payment", enter the amount. The balance and status update and a receipt PDF is produced.

**Voice entry**
1. Tap the mic and speak naturally.
2. The assistant shows parsed customer fields, matched products (with confidence), quantities, sizes and charges.
3. The user ticks or edits rows and taps "Add to estimate". Nothing is saved until "Save Estimate".

**Admin sets prices**
1. Admin → Products → choose a product, set mode (Fixed/Range), price or min/max per variant, and GST/HSN.
2. Save. The change is written to the audit log with before/after values and shows up immediately for staff.

## 8. Design & UX Direction
- Premium wood/interior theme: warm brown `#7A4E2D`, walnut, beige `#E9DCC6`, cream `#FAF6EF`, dark charcoal `#2B2724`. The **dark theme** uses charcoal surfaces with warm amber/brown accents.
- Large tap targets (≥ 48 px, primary actions 56 px+), big readable type (16–18 px base), one primary action per screen, icons + text on every button, sticky bottom action bar on mobile.
- Mobile: bottom navigation. Desktop: left sidebar.
- Clear loading skeletons, friendly empty states with a "what to do next" button, and inline validation messages in plain language.
- Number pads (+/−) for quantities. Currency formatted in the Indian style (₹1,23,456.00).

## 9. Edge Cases & Constraints
- Products without an admin-set price cannot be added by employees ("Price not set — ask admin").
- Rates outside the range, negative quantities, zero totals and discounts over the limit are rejected server-side.
- Duplicate customers are prevented by phone and GSTIN. Duplicate submissions (double taps) must not create two documents.
- An estimate that has already been converted cannot be converted again or edited. Invoices are immutable apart from payments, notes and cancellation.
- Overpayment is blocked. Voided payments recalculate the balance.
- Inter-state is detected from the place-of-supply state. Changing state recalculates the taxes.
- Numbering resets each financial year (April–March) and has no gaps on concurrent saves.
- Soft delete keeps history intact. Deleted customers stay visible on their old invoices.
- Speech or handwriting not supported or permission denied → clear fallback message, and keyboard always works.
- Daily automatic DB backup on startup (keep the last 14). Admin can download the DB and CSVs at any time.

## 10. Success Criteria
- [ ] App runs from a fresh clone with one install command and one start command. Demo logins work.
- [ ] Dark/light toggle works on every page and is remembered.
- [ ] Employee cannot reach any admin API (verified by tests). Employee delete attempts return 403.
- [ ] GST tests pass: intra-state split, inter-state IGST, mixed rates, discount apportioning, rounding.
- [ ] Estimate → invoice → part payment → full payment flow works end to end, with correct statuses and PDFs.
- [ ] Voice/typed sentence produces correct structured items for sample phrases. Handwriting pad recognises digits.
- [ ] No dead buttons, placeholder pages or console errors.

## 11. Assumptions Made
- Stack chosen for simplicity of installation at a small shop: Flask + SQLite + vanilla JS (no build step).
- Company state is Tamil Nadu (state code 33). The company GSTIN is left blank for the admin to fill in.
- GST seeded at 18% for timber, plywood/MDF, doors, windows and interiors (as of GST 2.0, Sept 2025), and 18% for services. All rates are editable, so confirm them with your CA.
- Prices are never seeded. An optional, clearly marked demo dataset with sample prices exists only for testing.
- The AI assistant uses a built-in rule-based natural-language parser that works offline. An Anthropic API key is optional and only improves it.
- Handwriting recognition covers English letters, digits and common symbols. Tamil handwriting is a v2 item.
- The UI is in English with Tamil sub-labels. Documents (PDF) are printed in English.
