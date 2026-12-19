/* Input validation.
   Every endpoint validates before it touches the database and answers with a
   400 and a per-field message when something is wrong. Keeping the rules in
   one file is what makes the error responses consistent. */

const MEDICINE_FORMS = ["tablet", "capsule", "syrup", "injection", "cream", "drops", "other"];
const MOVEMENT_TYPES = ["in", "out", "adjust"];

class ValidationError extends Error {
  constructor(fields) {
    super("Validation failed");
    this.status = 400;
    this.code = "validation_failed";
    this.fields = fields;
  }
}

function isNonEmptyString(value, min = 1, max = 200) {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

function isInt(value) {
  return Number.isInteger(value);
}

function validateMedicine(body) {
  const fields = {};
  const out = {};

  if (!isNonEmptyString(body.name, 2, 80)) fields.name = "Name must be 2 to 80 characters.";
  else out.name = body.name.trim();

  if (body.form !== undefined) {
    if (!MEDICINE_FORMS.includes(body.form)) fields.form = `Form must be one of: ${MEDICINE_FORMS.join(", ")}.`;
    else out.form = body.form;
  }

  if (body.strength !== undefined) {
    if (!isNonEmptyString(body.strength, 1, 40)) fields.strength = "Strength must be 1 to 40 characters.";
    else out.strength = body.strength.trim();
  }

  if (!isNonEmptyString(body.unit, 1, 20)) fields.unit = "Unit is required (for example box or strip).";
  else out.unit = body.unit.trim();

  if (!isInt(body.reorderLevel) || body.reorderLevel < 0 || body.reorderLevel > 100000) {
    fields.reorderLevel = "Reorder level must be a whole number between 0 and 100000.";
  } else out.reorderLevel = body.reorderLevel;

  if (Object.keys(fields).length) throw new ValidationError(fields);
  return out;
}

function validateMovement(body) {
  const fields = {};
  const out = {};

  if (!isNonEmptyString(body.medicineId, 1, 64)) fields.medicineId = "medicineId is required.";
  else out.medicineId = body.medicineId.trim();

  if (!MOVEMENT_TYPES.includes(body.type)) fields.type = `Type must be one of: ${MOVEMENT_TYPES.join(", ")}.`;
  else out.type = body.type;

  if (!isInt(body.quantity) || body.quantity <= 0 || body.quantity > 100000) {
    fields.quantity = "Quantity must be a whole number between 1 and 100000.";
  } else out.quantity = body.quantity;

  if (body.batch !== undefined) {
    if (!isNonEmptyString(body.batch, 1, 40)) fields.batch = "Batch must be 1 to 40 characters.";
    else out.batch = body.batch.trim();
  }

  if (body.expiryDate !== undefined && body.expiryDate !== null && body.expiryDate !== "") {
    const date = new Date(body.expiryDate);
    if (Number.isNaN(date.getTime())) fields.expiryDate = "Expiry date must be a valid date (YYYY-MM-DD).";
    else out.expiryDate = date.toISOString();
  }

  if (body.note !== undefined) {
    if (!isNonEmptyString(body.note, 1, 200)) fields.note = "Note must be 1 to 200 characters.";
    else out.note = body.note.trim();
  }

  if (Object.keys(fields).length) throw new ValidationError(fields);
  return out;
}

function validateSale(body) {
  const fields = {};
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ValidationError({ items: "A sale needs at least one item." });
  }
  if (body.items.length > 50) {
    throw new ValidationError({ items: "A sale can hold at most 50 items." });
  }

  const items = body.items.map((item, index) => {
    const prefix = `items[${index}]`;
    if (!isNonEmptyString(item && item.medicineId, 1, 64)) fields[`${prefix}.medicineId`] = "medicineId is required.";
    if (!item || !isInt(item.quantity) || item.quantity <= 0 || item.quantity > 100000) {
      fields[`${prefix}.quantity`] = "Quantity must be a whole number between 1 and 100000.";
    }
    return { medicineId: item && item.medicineId, quantity: item && item.quantity };
  });

  let customer;
  if (body.customer !== undefined) {
    if (!isNonEmptyString(body.customer, 1, 80)) fields.customer = "Customer must be 1 to 80 characters.";
    else customer = body.customer.trim();
  }

  if (Object.keys(fields).length) throw new ValidationError(fields);
  return { items, customer };
}

module.exports = { validateMedicine, validateMovement, validateSale, ValidationError, MEDICINE_FORMS, MOVEMENT_TYPES };
