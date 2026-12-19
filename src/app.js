/* The Express application: REST endpoints for medicines, stock movements and
   sales. Validation lives in validation.js; this file owns routing, the
   database calls and the shape of every response. */

const path = require("path");
const express = require("express");
const { ObjectId } = require("mongodb");
const { connect } = require("./db");
const { validateMedicine, validateMovement, validateSale, ValidationError } = require("./validation");

const app = express();
app.use(express.json({ limit: "100kb" }));

/* The screens are plain files in public/. Vercel serves that folder itself;
   this line is what makes `npm start` work locally. */
app.use(express.static(path.join(__dirname, "..", "public")));

/* ---------- helpers ---------- */

function toObjectId(value) {
  if (!ObjectId.isValid(value)) {
    const error = new Error("That id is not a valid record id.");
    error.status = 400;
    error.code = "invalid_id";
    throw error;
  }
  return new ObjectId(value);
}

function shapeMedicine(doc) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    form: doc.form || null,
    strength: doc.strength || null,
    unit: doc.unit,
    reorderLevel: doc.reorderLevel,
    stock: doc.stock,
    lowStock: doc.stock <= doc.reorderLevel,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function getMedicineOr404(db, id) {
  const doc = await db.collection("medicines").findOne({ _id: toObjectId(id) });
  if (!doc) {
    const error = new Error("Medicine not found.");
    error.status = 404;
    error.code = "not_found";
    throw error;
  }
  return doc;
}

/* ---------- health ---------- */

app.get("/api/health", async (req, res, next) => {
  try {
    const db = await connect();
    await db.command({ ping: 1 });
    res.json({ ok: true, database: db.databaseName });
  } catch (error) {
    next(error);
  }
});

/* ---------- medicines ---------- */

app.get("/api/medicines", async (req, res, next) => {
  try {
    const db = await connect();
    const filter = {};

    if (typeof req.query.q === "string" && req.query.q.trim()) {
      const safe = req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.name = { $regex: safe, $options: "i" };
    }

    let docs = await db.collection("medicines").find(filter).sort({ name: 1 }).limit(300).toArray();

    if (req.query.lowStock === "1" || req.query.lowStock === "true") {
      docs = docs.filter((doc) => doc.stock <= doc.reorderLevel);
    }

    res.json({ count: docs.length, items: docs.map(shapeMedicine) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/medicines/:id", async (req, res, next) => {
  try {
    const db = await connect();
    const doc = await getMedicineOr404(db, req.params.id);
    res.json(shapeMedicine(doc));
  } catch (error) {
    next(error);
  }
});

app.post("/api/medicines", async (req, res, next) => {
  try {
    const db = await connect();
    const input = validateMedicine(req.body);
    const now = new Date().toISOString();

    const doc = { ...input, stock: 0, createdAt: now, updatedAt: now };
    const result = await db.collection("medicines").insertOne(doc);
    res.status(201).json(shapeMedicine({ ...doc, _id: result.insertedId }));
  } catch (error) {
    next(error);
  }
});

app.patch("/api/medicines/:id", async (req, res, next) => {
  try {
    const db = await connect();
    const existing = await getMedicineOr404(db, req.params.id);

    /* Validate the merged record, so a partial update obeys exactly the same
       rules as a full one. */
    const merged = validateMedicine({
      name: req.body.name !== undefined ? req.body.name : existing.name,
      form: req.body.form !== undefined ? req.body.form : existing.form,
      strength: req.body.strength !== undefined ? req.body.strength : existing.strength,
      unit: req.body.unit !== undefined ? req.body.unit : existing.unit,
      reorderLevel: req.body.reorderLevel !== undefined ? req.body.reorderLevel : existing.reorderLevel,
    });

    await db.collection("medicines").updateOne(
      { _id: existing._id },
      { $set: { ...merged, updatedAt: new Date().toISOString() } }
    );
    const updated = await db.collection("medicines").findOne({ _id: existing._id });
    res.json(shapeMedicine(updated));
  } catch (error) {
    next(error);
  }
});

/* ---------- stock movements ---------- */

app.get("/api/stock-movements", async (req, res, next) => {
  try {
    const db = await connect();
    const filter = {};
    if (req.query.medicineId) filter.medicineId = toObjectId(req.query.medicineId);

    const docs = await db.collection("stockMovements").find(filter).sort({ createdAt: -1 }).limit(200).toArray();
    res.json({
      count: docs.length,
      items: docs.map((doc) => ({
        id: doc._id.toString(),
        medicineId: doc.medicineId,
        medicineName: doc.medicineName,
        type: doc.type,
        quantity: doc.quantity,
        batch: doc.batch || null,
        expiryDate: doc.expiryDate || null,
        note: doc.note || null,
        stockAfter: doc.stockAfter,
        createdAt: doc.createdAt,
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/stock-movements", async (req, res, next) => {
  try {
    const db = await connect();
    const input = validateMovement(req.body);
    const medicine = await getMedicineOr404(db, input.medicineId);
    const medicines = db.collection("medicines");
    let stockAfter;

    /* The driver returns the updated document itself (or null when the filter
       matched nothing), so `updated.stock` is the new quantity. */
    if (input.type === "in") {
      const updated = await medicines.findOneAndUpdate(
        { _id: medicine._id },
        { $inc: { stock: input.quantity }, $set: { updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      stockAfter = updated.stock;
    } else if (input.type === "out") {
      const updated = await medicines.findOneAndUpdate(
        { _id: medicine._id, stock: { $gte: input.quantity } },
        { $inc: { stock: -input.quantity }, $set: { updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      /* null means the filter failed: the shelf did not have that many. */
      if (!updated) {
        const error = new Error(`Not enough stock: ${medicine.stock} ${medicine.unit} on hand, ${input.quantity} requested.`);
        error.status = 409;
        error.code = "insufficient_stock";
        throw error;
      }
      stockAfter = updated.stock;
    } else {
      /* adjust: the pharmacy counted the shelf and this is the real number. */
      const updated = await medicines.findOneAndUpdate(
        { _id: medicine._id },
        { $set: { stock: input.quantity, updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      stockAfter = updated.stock;
    }

    const doc = {
      medicineId: medicine._id.toString(),
      medicineName: medicine.name,
      type: input.type,
      quantity: input.quantity,
      batch: input.batch || null,
      expiryDate: input.expiryDate || null,
      note: input.note || null,
      stockAfter,
      createdAt: new Date().toISOString(),
    };
    const inserted = await db.collection("stockMovements").insertOne(doc);
    res.status(201).json({ id: inserted.insertedId.toString(), ...doc, medicineId: doc.medicineId });
  } catch (error) {
    next(error);
  }
});

/* ---------- sales ---------- */

app.get("/api/sales", async (req, res, next) => {
  try {
    const db = await connect();
    const docs = await db.collection("sales").find({}).sort({ createdAt: -1 }).limit(100).toArray();
    res.json({
      count: docs.length,
      items: docs.map((doc) => ({
        id: doc._id.toString(),
        customer: doc.customer || null,
        items: doc.items,
        totalUnits: doc.totalUnits,
        createdAt: doc.createdAt,
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/sales", async (req, res, next) => {
  const db = await connect();
  const applied = [];
  try {
    const input = validateSale(req.body);
    const medicines = db.collection("medicines");
    const lines = [];

    /* Take the stock first, one conditional update per line: the filter
       requires enough stock, so two sales racing for the last box cannot both
       succeed. If any line fails, the lines already taken are put back. */
    for (const item of input.items) {
      const medicine = await getMedicineOr404(db, item.medicineId);
      const result = await medicines.updateOne(
        { _id: medicine._id, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity }, $set: { updatedAt: new Date().toISOString() } }
      );

      if (result.modifiedCount === 0) {
        for (const done of applied) {
          await medicines.updateOne({ _id: done.id }, { $inc: { stock: done.quantity } });
        }
        const error = new Error(`Not enough stock for ${medicine.name}: ${medicine.stock} ${medicine.unit} on hand, ${item.quantity} requested.`);
        error.status = 409;
        error.code = "insufficient_stock";
        throw error;
      }

      applied.push({ id: medicine._id, quantity: item.quantity });
      lines.push({
        medicineId: medicine._id.toString(),
        medicineName: medicine.name,
        unit: medicine.unit,
        quantity: item.quantity,
      });
    }

    const doc = {
      customer: input.customer || null,
      items: lines,
      totalUnits: lines.reduce((sum, line) => sum + line.quantity, 0),
      createdAt: new Date().toISOString(),
    };
    const inserted = await db.collection("sales").insertOne(doc);
    res.status(201).json({ id: inserted.insertedId.toString(), ...doc });
  } catch (error) {
    /* A failure before the rollback loop (a 404 on a later line, for example)
       still has to put back what was already taken. */
    if (applied.length && !(error.status === 409)) {
      const medicines = db.collection("medicines");
      for (const done of applied) {
        await medicines.updateOne({ _id: done.id }, { $inc: { stock: done.quantity } });
      }
    }
    next(error);
  }
});

/* ---------- errors ---------- */

app.use("/api", (req, res) => {
  res.status(404).json({ error: { code: "not_found", message: `No API route for ${req.method} ${req.path}.` } });
});

app.use((error, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    error: {
      code: error.code || "server_error",
      message: status >= 500 ? "Something went wrong on the server." : error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    },
  });
});

module.exports = { app, ValidationError };
