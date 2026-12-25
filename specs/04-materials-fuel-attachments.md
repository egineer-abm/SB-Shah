# Spec 04 - Materials, Fuel & Vehicles, Vendors and Attachments

Source: SDD Sections 2.3, 4.6, 4.7, 4.8, 5, 6, 13, 14 (Phase 4).

## Goal

Suppliers, material purchases and payments, optional inventory, vehicles, fuel records and private document attachments.

## Vendors and suppliers

- Fields: name, contact, address, category, status.
- Track supplier payable/outstanding and payment history.
- Material payable = invoice total - linked payments/credits.

## Material management

- Purchase record: date, supplier, material, quantity, unit (ton, kg, bag, piece, litre, etc.), rate, gross amount, vehicle number, site/location, bill number, amount paid, payment source, attachment.
- Line amount = quantity x rate, with controlled adjustments for freight, loading, discount or other charges.
- Support multiple materials and units; do not hardcode to stone only.
- Search/filter by date, supplier, material, vehicle, site, payment status.
- Do not count a material purchase as both a cash expense and a second payment expense. Link purchase invoices to payment transactions.
- Inventory depth (OPEN DECISION OD-04): purchase register only, purchase + stock balance, or stock + project/site issue and consumption. If stock is enabled: stock receipt, issue, return, adjustment and current quantity ledger.

## Fuel and vehicles

- Vehicle master: registration/reference, description, assigned person, status, optional documents.
- Fuel record: date, vehicle, station, fuel type, quantity, unit, rate, total, paid-by/cash account, purpose, receipt image/PDF, notes.
- Total = quantity x rate; authorized adjustment with reason if printed receipt total differs.
- Non-fuel vehicle costs: repair, maintenance, parts, service.
- Vehicle-wise and month-wise fuel/maintenance reports.
- Sample receipt reference (not production data): Taj Gasoline, vehicle TBH-094, diesel, quantity 100, rate Rs. 316.20, amount Rs. 31,620, dated 18-12-2026.

## Attachments and documents

- Attach invoices, receipts, fuel slips, employee documents, supporting PDFs/images to their parent record.
- Private Supabase Storage buckets; short-lived signed URLs; access checks.
- Metadata: original filename, content type, size, uploaded by, uploaded at, linked record.
- Replacing an attachment preserves an audit event. Retention policy to be confirmed.
- Validate file type, size and name; do not trust client MIME type alone.

## Tables

`suppliers`, `materials`, `material_purchases`, `material_purchase_items`, `material_payments`, `inventory_movements` (optional), `vehicles`, `fuel_records`, `attachments`.

## Tracer bullet

1. Create supplier and material with unit.
2. Create a purchase with one line (quantity x rate); record a partial payment linked to a cash transaction; outstanding payable is correct.
3. Upload a receipt image to private storage; a permitted user gets a signed URL; an unpermitted user is denied.
4. Create a fuel record for a vehicle; vehicle-wise report totals match.

## Acceptance criteria covered

- AC-07 material totals and outstanding reconcile with invoice and payment records.
- AC-08 fuel records support receipt attachment and vehicle-wise reporting.
- AC-12 audit history for attachment upload and replacement.

## Tests

- Unit tests for material line totals, payable calculations and fuel totals.
- Attachment tests: upload, access denial, replacement, audit history.
- RLS tests for attachment and supplier access.

## Done when

- Supplier, purchase, payment, fuel, vehicle and attachment flows work end to end.
- Reports reconcile: material purchase, fuel/vehicle, supplier outstanding.
