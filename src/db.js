/* One MongoDB connection for the whole process.
   On Vercel the module is reused between invocations, so the client is cached
   in module scope instead of being opened per request. */

const { MongoClient } = require("mongodb");

let client = null;
let database = null;

async function connect() {
  if (database) return database;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 });
  await client.connect();
  database = client.db(process.env.MONGODB_DB || "pharmacy");
  await ensureIndexes(database);
  return database;
}

/* Indexes the queries actually use: name search, per-medicine movement history
   and the newest sales first. */
async function ensureIndexes(db) {
  await db.collection("medicines").createIndex({ name: 1 });
  await db.collection("medicines").createIndex({ stock: 1 });
  await db.collection("stockMovements").createIndex({ medicineId: 1, createdAt: -1 });
  await db.collection("sales").createIndex({ createdAt: -1 });
}

module.exports = { connect };
