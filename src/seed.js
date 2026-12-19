/* Fictional demo data. Every name, batch and sale here is invented for the
   demo; the point is that the screens have something to show.
   Run with: npm run seed   (needs MONGODB_URI) */

const { connect } = require("./db");

const MEDICINES = [
  { name: "Paracetamol 500 mg", form: "tablet", strength: "500 mg", unit: "box", reorderLevel: 12, opening: 60, batch: "PCM-2401", expiry: "2027-04-30" },
  { name: "Amoxicillin 500 mg", form: "capsule", strength: "500 mg", unit: "box", reorderLevel: 10, opening: 24, batch: "AMX-2312", expiry: "2026-11-30" },
  { name: "Ibuprofen 400 mg", form: "tablet", strength: "400 mg", unit: "box", reorderLevel: 15, opening: 8, batch: "IBU-2402", expiry: "2027-01-31" },
  { name: "Omeprazole 20 mg", form: "capsule", strength: "20 mg", unit: "box", reorderLevel: 10, opening: 30, batch: "OMP-2403", expiry: "2027-08-31" },
  { name: "Saline 0.9% 500 ml", form: "other", strength: "0.9%", unit: "bottle", reorderLevel: 8, opening: 40, batch: "SAL-2401", expiry: "2028-02-29" },
  { name: "Cough syrup 120 ml", form: "syrup", strength: "120 ml", unit: "bottle", reorderLevel: 6, opening: 4, batch: "CSY-2311", expiry: "2026-09-30" },
  { name: "Hydrocortisone cream 1%", form: "cream", strength: "1%", unit: "tube", reorderLevel: 5, opening: 18, batch: "HYD-2402", expiry: "2027-06-30" },
  { name: "Vitamin D3 5000 IU", form: "capsule", strength: "5000 IU", unit: "box", reorderLevel: 10, opening: 22, batch: "VD3-2401", expiry: "2027-12-31" },
];

async function seed() {
  const db = await connect();
  const medicines = db.collection("medicines");
  const movements = db.collection("stockMovements");
  const sales = db.collection("sales");

  await Promise.all([medicines.deleteMany({}), movements.deleteMany({}), sales.deleteMany({})]);

  const now = new Date().toISOString();
  const ids = {};

  for (const item of MEDICINES) {
    const doc = {
      name: item.name,
      form: item.form,
      strength: item.strength,
      unit: item.unit,
      reorderLevel: item.reorderLevel,
      stock: item.opening,
      createdAt: now,
      updatedAt: now,
    };
    const inserted = await medicines.insertOne(doc);
    ids[item.name] = inserted.insertedId.toString();

    await movements.insertOne({
      medicineId: inserted.insertedId.toString(),
      medicineName: item.name,
      type: "in",
      quantity: item.opening,
      batch: item.batch,
      expiryDate: new Date(item.expiry).toISOString(),
      note: "Opening stock",
      stockAfter: item.opening,
      createdAt: now,
    });
  }

  /* two sales, taken from stock the same way the API does it */
  const saleOne = [
    { name: "Paracetamol 500 mg", quantity: 2 },
    { name: "Vitamin D3 5000 IU", quantity: 1 },
  ];
  const saleTwo = [{ name: "Saline 0.9% 500 ml", quantity: 3 }];

  for (const [index, basket] of [saleOne, saleTwo].entries()) {
    const lines = [];
    for (const line of basket) {
      const id = ids[line.name];
      await medicines.updateOne({ _id: new (require("mongodb").ObjectId)(id) }, { $inc: { stock: -line.quantity } });
      const doc = await medicines.findOne({ _id: new (require("mongodb").ObjectId)(id) });
      lines.push({ medicineId: id, medicineName: line.name, unit: doc.unit, quantity: line.quantity });
      await movements.insertOne({
        medicineId: id,
        medicineName: line.name,
        type: "out",
        quantity: line.quantity,
        batch: null,
        expiryDate: null,
        note: "Sold at the counter",
        stockAfter: doc.stock,
        createdAt: now,
      });
    }
    await sales.insertOne({
      customer: index === 0 ? "Walk-in customer" : null,
      items: lines,
      totalUnits: lines.reduce((sum, line) => sum + line.quantity, 0),
      createdAt: now,
    });
  }

  const count = await medicines.countDocuments();
  console.log(`Seeded ${count} medicines, 2 sales and their stock movements.`);
  process.exit(0);
}

seed().catch((error) => {
  console.error("Seed failed:", error.message);
  process.exit(1);
});
