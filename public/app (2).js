/* The screens: three views over the REST API.
   No framework, no build step. Every list is one GET, every form is one POST or
   PATCH, and the server's error body is shown as it comes back. */

const $ = (selector) => document.querySelector(selector);
const banner = $("#banner");
let medicines = [];

/* ---------- talking to the API ---------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error((body && body.error && body.error.message) || `Request failed (${response.status})`);
    error.fields = (body && body.error && body.error.fields) || null;
    error.code = body && body.error && body.error.code;
    throw error;
  }
  return body;
}

function showError(error) {
  banner.hidden = false;
  banner.dataset.kind = "error";
  const fields = error.fields
    ? "<ul>" + Object.entries(error.fields).map(([field, message]) => `<li><strong>${field}</strong>: ${message}</li>`).join("") + "</ul>"
    : "";
  banner.innerHTML = `<strong>${error.message}</strong>${fields}`;
}

function showOk(message) {
  banner.hidden = false;
  banner.dataset.kind = "ok";
  banner.textContent = message;
  setTimeout(() => { banner.hidden = true; }, 3500);
}

function clearBanner() { banner.hidden = true; }

/* ---------- helpers ---------- */

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function stockPill(medicine) {
  if (medicine.stock === 0) return '<span class="pill pill--out">Out of stock</span>';
  if (medicine.lowStock) return '<span class="pill pill--low">At reorder level</span>';
  return '<span class="pill pill--ok">In stock</span>';
}

/* ---------- medicines ---------- */

async function loadMedicines() {
  const params = new URLSearchParams();
  const term = $("#search").value.trim();
  if (term) params.set("q", term);
  if ($("#lowonly").checked) params.set("lowStock", "1");

  const data = await api(`/api/medicines?${params.toString()}`);
  medicines = data.items;

  const body = $("#medicines-table tbody");
  body.innerHTML = medicines.map((medicine) => `
    <tr>
      <td><strong>${escapeHtml(medicine.name)}</strong>${medicine.strength ? `<br><span class="muted" style="padding:0">${escapeHtml(medicine.strength)}</span>` : ""}</td>
      <td>${escapeHtml(medicine.form || "—")}</td>
      <td>${escapeHtml(medicine.unit)}</td>
      <td class="num">${medicine.stock}</td>
      <td class="num"><input class="input" style="width:84px;text-align:right" type="number" min="0" step="1" value="${medicine.reorderLevel}" data-reorder="${medicine.id}" aria-label="Reorder level for ${escapeHtml(medicine.name)}"></td>
      <td>${stockPill(medicine)}</td>
      <td class="num"><button class="btn--link" data-move="${medicine.id}">Stock</button></td>
    </tr>`).join("") || '<tr><td colspan="7" class="muted">No medicines match that search.</td></tr>';

  $("#medicines-count").textContent = `${data.count} medicine${data.count === 1 ? "" : "s"}`;
  fillMedicineSelects();
}

async function saveReorderLevel(id, value) {
  try {
    await api(`/api/medicines/${id}`, { method: "PATCH", body: JSON.stringify({ reorderLevel: Number(value) }) });
    await loadMedicines();
    showOk("Reorder level updated.");
  } catch (error) { showError(error); }
}

/* ---------- stock ---------- */

function fillMedicineSelects() {
  const options = medicines.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} — ${m.stock} ${escapeHtml(m.unit)}</option>`).join("");
  const select = $("#movement-medicine");
  const previous = select.value;
  select.innerHTML = options;
  if (previous) select.value = previous;

  document.querySelectorAll("select[data-line]").forEach((lineSelect) => {
    const value = lineSelect.value;
    lineSelect.innerHTML = options;
    if (value) lineSelect.value = value;
  });
}

async function loadMovements() {
  const data = await api("/api/stock-movements");
  $("#movements-table tbody").innerHTML = data.items.map((movement) => `
    <tr>
      <td>${when(movement.createdAt)}</td>
      <td>${escapeHtml(movement.medicineName)}</td>
      <td>${escapeHtml(movement.type)}</td>
      <td class="num">${movement.quantity}</td>
      <td class="num">${movement.stockAfter}</td>
    </tr>`).join("") || '<tr><td colspan="5" class="muted">No movements yet.</td></tr>';
}

/* ---------- sales ---------- */

function addSaleLine() {
  const row = document.createElement("div");
  row.className = "line";
  row.innerHTML = `
    <label>Medicine<select class="input" data-line>${medicines.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} — ${m.stock} ${escapeHtml(m.unit)}</option>`).join("")}</select></label>
    <label>Qty<input class="input" type="number" min="1" step="1" value="1" data-qty></label>
    <button class="btn" type="button" aria-label="Remove item">×</button>`;
  row.querySelector("button").addEventListener("click", () => { if (document.querySelectorAll(".line").length > 1) row.remove(); });
  $("#sale-lines").appendChild(row);
}

async function loadSales() {
  const data = await api("/api/sales");
  $("#sales-table tbody").innerHTML = data.items.map((sale) => `
    <tr>
      <td>${when(sale.createdAt)}</td>
      <td>${escapeHtml(sale.customer || "—")}</td>
      <td>${sale.items.map((item) => `${escapeHtml(item.medicineName)} ×${item.quantity}`).join(", ")}</td>
      <td class="num">${sale.totalUnits}</td>
    </tr>`).join("") || '<tr><td colspan="4" class="muted">No sales yet.</td></tr>';
}

/* ---------- views ---------- */

const loaders = { medicines: loadMedicines, stock: loadMovements, sales: loadSales };

async function showView(name) {
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("is-active", tab.dataset.view === name));
  document.querySelectorAll(".view").forEach((view) => { view.hidden = view.id !== `view-${name}`; });
  clearBanner();
  try { await loaders[name](); } catch (error) { showError(error); }
}

/* ---------- wiring ---------- */

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => showView(tab.dataset.view));
});

$("#search").addEventListener("input", () => loadMedicines().catch(showError));
$("#lowonly").addEventListener("change", () => loadMedicines().catch(showError));

$("#new-medicine").addEventListener("click", () => {
  $("#medicine-form").hidden = false;
  $("#medicine-form").elements.namedItem("name").focus();
});
$("#cancel-medicine").addEventListener("click", () => { $("#medicine-form").reset(); $("#medicine-form").hidden = true; });

$("#medicine-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const payload = {
    name: form.elements.namedItem("name").value,
    form: form.elements.namedItem("form").value,
    strength: form.elements.namedItem("strength").value || undefined,
    unit: form.elements.namedItem("unit").value,
    reorderLevel: Number(form.elements.namedItem("reorderLevel").value),
  };
  try {
    await api("/api/medicines", { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    form.hidden = true;
    await loadMedicines();
    showOk("Medicine added. Its stock starts at 0, so record a delivery next.");
  } catch (error) { showError(error); }
});

document.addEventListener("change", (event) => {
  const id = event.target.dataset && event.target.dataset.reorder;
  if (id) saveReorderLevel(id, event.target.value);
});

document.addEventListener("click", (event) => {
  const id = event.target.dataset && event.target.dataset.move;
  if (!id) return;
  showView("stock");
  $("#movement-medicine").value = id;
  $("#movement-type").focus();
});

$("#movement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const payload = {
    medicineId: form.elements.namedItem("medicineId").value,
    type: form.elements.namedItem("type").value,
    quantity: Number(form.elements.namedItem("quantity").value),
    batch: form.elements.namedItem("batch").value || undefined,
    expiryDate: form.elements.namedItem("expiryDate").value || undefined,
    note: form.elements.namedItem("note").value || undefined,
  };
  try {
    await api("/api/stock-movements", { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    form.elements.namedItem("quantity").value = 1;
    await Promise.all([loadMovements(), loadMedicines()]);
    showOk("Movement recorded.");
  } catch (error) { showError(error); }
});

$("#add-line").addEventListener("click", addSaleLine);

$("#sale-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const lines = Array.from(document.querySelectorAll(".line")).map((row) => ({
    medicineId: row.querySelector("[data-line]").value,
    quantity: Number(row.querySelector("[data-qty]").value),
  }));
  try {
    await api("/api/sales", {
      method: "POST",
      body: JSON.stringify({ customer: event.target.elements.namedItem("customer").value || undefined, items: lines }),
    });
    event.target.reset();
    $("#sale-lines").innerHTML = "";
    addSaleLine();
    await Promise.all([loadSales(), loadMedicines()]);
    showOk("Sale recorded and stock updated.");
  } catch (error) { showError(error); }
});

/* first paint */
(async function start() {
  addSaleLine();
  try {
    await loadMedicines();
  } catch (error) {
    showError(error);
  }
})();
