# Pharmacy Management System

> **What this is.** A working demo, built as a portfolio project. It runs on
> sample data only: invented medicines, batches and sales. It is not a
> commercial deployment, it holds no real pharmacy records, no customer records
> and nothing clinical.


A web application for a pharmacy's daily records: medicine inventory, stock
movements (in, out, and a physical count) and sales records. The backend is a
REST API on Node.js and Express; the data lives in MongoDB.

Built as a personal project. The data in `npm run seed` is fictional.

## Data model

Three collections, and the reason for each:

**medicines** — one document per medicine.
`name`, `form` (tablet, capsule, syrup, injection, cream, drops, other),
`strength`, `unit` (box, strip, bottle, tube), `reorderLevel`, `stock`,
`createdAt`, `updatedAt`.

`stock` is the current quantity, kept on the medicine itself so a list of 300
medicines is one query rather than an aggregation over every movement. Every
change to it is written as a stock movement in the same request, so the number
and its history never disagree.

**stockMovements** — one document per change.
`medicineId`, `medicineName` (a copy, so history still reads correctly if a
medicine is renamed), `type` (`in`, `out`, `adjust`), `quantity`, `batch`,
`expiryDate`, `note`, `stockAfter`, `createdAt`.

`adjust` means a physical count: the pharmacy counted the shelf and `quantity`
is the real number, so it sets `stock` instead of adding to it.

**sales** — one document per sale.
`customer`, `items` (medicineId, medicineName, unit, quantity), `totalUnits`,
`createdAt`.

A sale takes stock with one conditional update per line:
`{ _id, stock: { $gte: quantity } }`. Two cashiers selling the last box at the
same moment cannot both succeed, and if a later line fails the lines already
taken are put back.

## Endpoints

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/health` | Checks the process and the database connection |
| GET | `/api/medicines?q=&lowStock=1` | Lists medicines, searchable by name, optionally only those at or below their reorder level |
| GET | `/api/medicines/:id` | One medicine |
| POST | `/api/medicines` | Creates a medicine, stock starts at 0 |
| PATCH | `/api/medicines/:id` | Updates name, form, strength, unit or reorder level |
| GET | `/api/stock-movements?medicineId=` | Movement history, newest first |
| POST | `/api/stock-movements` | Records `in`, `out` or `adjust` and moves the stock |
| GET | `/api/sales` | The last 100 sales |
| POST | `/api/sales` | Records a sale and takes the stock |

### Validation and errors

Every endpoint validates before it touches the database. Rules live in
`src/validation.js`, so the same rule applies to a create and to an update.

A failure answers with a status and one shape:

```json
{ "error": { "code": "validation_failed", "message": "Validation failed",
  "fields": { "quantity": "Quantity must be a whole number between 1 and 100000." } } }
```

Codes: `validation_failed` (400), `invalid_id` (400), `not_found` (404),
`insufficient_stock` (409), `server_error` (500).

## Running it

```bash
npm install
cp .env.example .env      # then paste your MongoDB connection string
npm run seed              # optional: fictional demo data
npm start                 # http://localhost:3000
```

Environment: `MONGODB_URI` (required), `MONGODB_DB` (defaults to `pharmacy`),
`PORT` (defaults to 3000).

## Deploying

The same `src/app.js` runs two ways: `src/server.js` for a normal Node host, and
`api/index.js` (through `serverless-http`) for Vercel. `vercel.json` sends
`/api/*` to that function. The database is a free MongoDB Atlas M0 cluster.
