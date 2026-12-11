const state = {
  token: localStorage.getItem("tewiwi_token"),
  user: JSON.parse(localStorage.getItem("tewiwi_user") || "null"),
  page: "dashboard",
  products: [],
  orders: [],
  ingredients: [],
  revenue: { summary: { total: 0, transaction_count: 0 }, transactions: [], by_product: [] }
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const currency = (value) => new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", maximumFractionDigits: 0
}).format(Number(value) || 0);
const dateLabel = (value) => value
  ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`))
  : "—";
const today = () => new Date().toISOString().slice(0, 10);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
let toastTimer;

async function api(url, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(url, { ...options, headers });
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (response.status === 401 && state.token) {
    logout();
    throw new Error(result?.message || "Sesi berakhir. Silakan masuk kembali.");
  }
  if (!response.ok || result?.success === false) {
    throw new Error(result?.message || `Permintaan gagal (${response.status})`);
  }
  return result?.data;
}

function showToast(message, isError = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3300);
}

function showLogin(message = "") {
  $("#login-screen").classList.remove("hidden");
  $("#app-shell").classList.add("hidden");
  $("#login-error").textContent = message;
}

function logout() {
  localStorage.removeItem("tewiwi_token");
  localStorage.removeItem("tewiwi_user");
  state.token = null;
  state.user = null;
  showLogin();
}

async function loadData() {
  const [products, orders, ingredients, revenue] = await Promise.all([
    api("/products"),
    api("/orders"),
    api("/inventory/ingredients"),
    api("/finance/revenue")
  ]);
  state.products = products || [];
  state.orders = orders || [];
  state.ingredients = ingredients || [];
  state.revenue = revenue || { summary: { total: 0, transaction_count: 0 }, transactions: [], by_product: [] };
}

function statusPill(status) {
  const labels = {
    pending: "Menunggu", confirmed: "Dikonfirmasi", completed: "Selesai", cancelled: "Dibatalkan",
    ACTIVE: "Aktif", INACTIVE: "Nonaktif"
  };
  return `<span class="status status-${escapeHtml(status)}">${escapeHtml(labels[status] || status)}</span>`;
}

function orderRows(orders, limit = 0) {
  const compact = limit > 0;
  const rows = limit ? orders.slice(0, limit) : orders;
  if (!rows.length) return `<tr><td class="empty-row" colspan="${compact ? 4 : 6}">Belum ada pesanan. Buat pesanan pertama untuk memulai.</td></tr>`;
  return rows.map((order) => {
    const itemText = (order.items || []).map((item) => `${escapeHtml(item.product_name)} × ${item.quantity}`).join(", ");
    const actions = order.status === "pending"
      ? `<button class="row-action" data-status="confirmed" data-id="${order.id}">Konfirmasi</button> <button class="row-action danger" data-status="cancelled" data-id="${order.id}">Batal</button>`
      : order.status === "confirmed"
        ? `<button class="row-action" data-status="completed" data-id="${order.id}">Selesaikan</button> <button class="row-action danger" data-status="cancelled" data-id="${order.id}">Batal</button>`
        : "—";
    return `<tr>
      <td><strong>#${order.id} · ${escapeHtml(order.customer_name)}</strong><br><span class="muted">${itemText}</span></td>
      <td>${dateLabel(order.delivery_date)}</td>
      <td>${currency(order.total_price)}</td>
      <td>${statusPill(order.status)}</td>
      ${compact ? "" : `<td>${order.inventory_status === "INSUFFICIENT" ? '<span class="status status-pending">Stok kurang</span>' : '<span class="muted">—</span>'}</td><td>${actions}</td>`}
    </tr>`;
  }).join("");
}

function stockRows(ingredients) {
  if (!ingredients.length) return `<p class="empty-row">Belum ada bahan baku.</p>`;
  return ingredients.map((item) => {
    const isLow = Number(item.stock) <= Number(item.minimum_stock);
    const ratio = item.minimum_stock > 0
      ? Math.min(100, Math.round((Number(item.stock) / (Number(item.minimum_stock) * 2)) * 100))
      : (item.stock > 0 ? 100 : 0);
    return `<div class="stock-row">
      <strong>${escapeHtml(item.name)}</strong>
      <span>${Number(item.stock).toLocaleString("id-ID")} / min ${Number(item.minimum_stock).toLocaleString("id-ID")} ${escapeHtml(item.unit)}</span>
      <div class="stock-track"><i class="${isLow ? "low" : ""}" style="width:${ratio}%"></i></div>
    </div>`;
  }).join("");
}

function pageHeading(eyebrow, title, description, action = "") {
  return `<div class="page-heading"><div><p class="eyebrow-small">${eyebrow}</p><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}

function renderDashboard() {
  const pending = state.orders.filter((order) => order.status === "pending").length;
  const lowStock = state.ingredients.filter((item) => Number(item.stock) <= Number(item.minimum_stock));
  const activeProducts = state.products.filter((item) => item.status === "ACTIVE").length;
  const newOrders = [...state.orders].sort((a, b) => b.id - a.id);
  const insights = lowStock.length
    ? `<div class="alert-box">Perlu perhatian: ${lowStock.map((item) => escapeHtml(item.name)).join(", ")} berada di atau di bawah stok minimum.</div>`
    : `<div class="alert-box ai-box">Semua stok bahan baku berada di atas batas minimum.</div>`;
  return `${pageHeading("SELAMAT DATANG", "Operasional hari ini", "Pantau aktivitas bakehouse dalam satu tampilan.", `<button class="button-primary" data-go="orders">＋ Buat pesanan</button>`)}
    <div class="metrics-grid">
      <article class="metric-card"><div class="metric-head">Omzet tercatat <span class="metric-icon">↗</span></div><div class="metric-value">${currency(state.revenue.summary?.total)}</div><div class="metric-foot">${state.revenue.summary?.transaction_count || 0} transaksi tercatat</div></article>
      <article class="metric-card"><div class="metric-head">Total pesanan <span class="metric-icon">▤</span></div><div class="metric-value">${state.orders.length}</div><div class="metric-foot">${pending} menunggu konfirmasi</div></article>
      <article class="metric-card"><div class="metric-head">Produk aktif <span class="metric-icon">◈</span></div><div class="metric-value">${activeProducts}</div><div class="metric-foot">Dari ${state.products.length} produk terdaftar</div></article>
      <article class="metric-card"><div class="metric-head">Stok perlu dicek <span class="metric-icon">▦</span></div><div class="metric-value">${lowStock.length}</div><div class="metric-foot">${lowStock.length ? "Bahan di bawah batas minimum" : "Semua bahan tersedia"}</div></article>
    </div>
    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-header"><div><h2>Pesanan terbaru</h2><p>Periksa status pesanan dan jadwal kirim.</p></div><button class="text-button" data-go="orders">Lihat semua →</button></div>
        <div class="table-wrap"><table><thead><tr><th>Pelanggan</th><th>Pengiriman</th><th>Total</th><th>Status</th></tr></thead><tbody>${orderRows(newOrders, 5)}</tbody></table></div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>Stok bahan baku</h2><p>Ringkasan ketersediaan bahan.</p></div><button class="text-button" data-go="inventory">Kelola →</button></div>
        <div class="stock-list">${stockRows(state.ingredients.slice(0, 5))}</div>
        <div style="margin-top:16px">${insights}</div>
      </section>
    </div>`;
}

function productOptions(selected = "") {
  const active = state.products.filter((product) => product.status === "ACTIVE");
  if (!active.length) return `<option value="">Tambahkan produk terlebih dahulu</option>`;
  return active.map((product) => `<option value="${product.id}" ${String(product.id) === String(selected) ? "selected" : ""}>${escapeHtml(product.name)} · ${currency(product.selling_price)}</option>`).join("");
}

function lineItemHtml() {
  return `<div class="line-item"><select class="line-product" required>${productOptions()}</select><input class="line-quantity" type="number" min="1" value="1" required aria-label="Jumlah produk"><button class="remove-line" type="button" aria-label="Hapus produk">×</button></div>`;
}

function renderOrders() {
  return `${pageHeading("MANAJEMEN PESANAN", "Daftar pesanan", "Kelola pesanan pelanggan dan jadwal pengiriman.")}
    <div class="split-layout">
      <section class="panel">
        <div class="page-toolbar">
          <select id="order-status-filter" aria-label="Filter status">
            <option value="">Semua status</option><option value="pending">Menunggu</option><option value="confirmed">Dikonfirmasi</option><option value="completed">Selesai</option><option value="cancelled">Dibatalkan</option>
          </select>
          <input id="order-date-filter" type="date" aria-label="Filter tanggal pengiriman">
          <button id="clear-order-filter" class="button-outline" type="button">Reset</button>
        </div>
        <div class="table-wrap"><table><thead><tr><th>Pelanggan / item</th><th>Pengiriman</th><th>Total</th><th>Status</th><th>Stok</th><th>Aksi</th></tr></thead><tbody id="orders-table">${orderRows(state.orders)}</tbody></table></div>
      </section>
      <section class="panel form-panel">
        <h2>Catat pesanan</h2><p>Kuota dan kebutuhan bahan diperiksa otomatis.</p>
        <form id="order-form" class="form-grid">
          <label class="full">Nama pelanggan<input name="customer_name" placeholder="Contoh: Aisyah Putri" required></label>
          <label>Tanggal pesan<input name="order_date" type="date" value="${today()}" required></label>
          <label>Tanggal kirim<input name="delivery_date" type="date" required></label>
          <label>Metode pengiriman<select name="delivery_method"><option>Delivery</option><option>Pickup</option><option>Custom</option></select></label>
          <label>Status awal<select name="status"><option value="pending">Menunggu</option><option value="confirmed">Konfirmasi sekarang</option></select></label>
          <div class="full"><span class="field-label">Produk yang dipesan</span><div id="line-items" class="line-items">${lineItemHtml()}</div><button id="add-line" type="button" class="text-button" style="margin-top:10px">＋ Tambah produk</button></div>
          <label class="full">Catatan (opsional)<input name="notes" placeholder="Catatan tambahan untuk pesanan"></label>
          <div class="full form-actions"><button class="button-primary" type="submit">Simpan pesanan</button></div>
        </form>
      </section>
    </div>`;
}

function renderProducts() {
  const rows = state.products.length ? state.products.map((product) => `<tr>
    <td><strong>${escapeHtml(product.name)}</strong></td><td>${escapeHtml(product.category)}</td>
    <td>${currency(product.selling_price)}</td><td>${product.quota_limit} slot / pcs</td><td>${statusPill(product.status)}</td>
    <td>${product.status === "ACTIVE" && state.user?.role === "OWNER" ? `<button class="row-action danger" data-deactivate-product="${product.id}">Nonaktifkan</button>` : "—"}</td></tr>`).join("") : `<tr><td class="empty-row" colspan="6">Belum ada produk terdaftar.</td></tr>`;
  return `${pageHeading("KATALOG", "Produk", "Atur produk, harga jual, dan kuota pengiriman.")}
    <div class="split-layout">
      <section class="panel"><div class="panel-header"><div><h2>Semua produk</h2><p>Kuota berlaku untuk setiap tanggal pengiriman.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Nama produk</th><th>Kategori</th><th>Harga</th><th>Kuota</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>
      <section class="panel form-panel"><h2>Tambah produk</h2><p>Produk baru langsung tersedia untuk pesanan.</p>
        <form id="product-form" class="form-grid">
          <label class="full">Nama produk<input name="name" required placeholder="Nama produk"></label>
          <label class="full">Kategori<input name="category" required placeholder="Roti, Brownies, dll."></label>
          <label>Harga jual (Rp)<input name="selling_price" type="number" min="0" required></label>
          <label>Batas kuota<input name="quota_limit" type="number" min="0" required></label>
          <div class="full form-actions"><button class="button-primary" type="submit">Simpan produk</button></div>
        </form>
      </section>
    </div>`;
}

function renderInventory() {
  const rows = state.ingredients.length ? state.ingredients.map((item) => `<tr>
    <td><strong>${escapeHtml(item.name)}</strong></td><td>${Number(item.stock).toLocaleString("id-ID")} ${escapeHtml(item.unit)}</td>
    <td>${Number(item.minimum_stock).toLocaleString("id-ID")} ${escapeHtml(item.unit)}</td>
    <td>${Number(item.stock) <= Number(item.minimum_stock) ? '<span class="status status-pending">Restok</span>' : '<span class="status status-active">Cukup</span>'}</td></tr>`).join("") : `<tr><td class="empty-row" colspan="4">Belum ada bahan baku.</td></tr>`;
  const options = state.ingredients.map((item) => `<option value="${item.id}">${escapeHtml(item.name)} (${escapeHtml(item.unit)})</option>`).join("");
  return `${pageHeading("INVENTARIS", "Bahan baku", "Pantau persediaan dan catat setiap pergerakan stok.")}
    <div class="split-layout">
      <section class="panel"><div class="panel-header"><div><h2>Stok saat ini</h2><p>Stok otomatis diperhitungkan saat pesanan dikonfirmasi.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Bahan</th><th>Stok tersedia</th><th>Minimum</th><th>Kondisi</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>
      <div style="display:grid;gap:15px">
        <section class="panel form-panel"><h2>Perbarui stok</h2><p>Semua perubahan tercatat pada riwayat stok.</p>
          <form id="stock-form" class="form-grid">
            <label class="full">Bahan baku<select name="ingredient_id" required>${options || '<option value="">Tambahkan bahan baku</option>'}</select></label>
            <label>Jenis pergerakan<select name="type"><option value="IN">Stok masuk</option><option value="OUT">Stok keluar</option><option value="ADJUSTMENT">Sesuaikan stok</option></select></label>
            <label><span id="stock-quantity-label">Jumlah</span><input name="quantity" type="number" min="0.01" step="0.01" required></label>
            <label class="full">Keterangan<input name="reason" placeholder="Contoh: pembelian bahan"></label>
            <div class="full form-actions"><button class="button-primary" type="submit">Perbarui stok</button></div>
          </form>
        </section>
        <section class="panel form-panel"><h2>Tambah bahan baku</h2><p>Masukkan bahan, satuan, dan jumlah stok awal.</p>
          <form id="ingredient-form" class="form-grid">
            <label class="full">Nama bahan<input name="name" required placeholder="Contoh: Tepung"></label>
            <label>Satuan<input name="unit" required placeholder="gram, kg, pcs"></label>
            <label>Stok awal<input name="stock" type="number" min="0" step="0.01" value="0" required></label>
            <label class="full">Batas minimum<input name="minimum_stock" type="number" min="0" step="0.01" value="0" required></label>
            <div class="full form-actions"><button class="button-primary" type="submit">Tambah bahan</button></div>
          </form>
        </section>
      </div>
    </div>`;
}

function renderFinance() {
  const transactions = state.revenue.transactions || [];
  const products = state.revenue.by_product || [];
  return `${pageHeading("RINGKASAN PENJUALAN", "Keuangan", "Lihat omzet dari pesanan yang telah dikonfirmasi.")}
    <section class="revenue-hero"><div><span>Total omzet tercatat</span><strong>${currency(state.revenue.summary?.total)}</strong></div><div class="hero-side">${state.revenue.summary?.transaction_count || 0}<br>transaksi</div></section>
    <div class="finance-grid">
      <section class="panel"><div class="panel-header"><div><h2>Penjualan per produk</h2><p>Produk pada transaksi tercatat.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Terjual</th><th>Omzet</th></tr></thead><tbody>${products.length ? products.map((product) => `<tr><td><strong>${escapeHtml(product.name)}</strong></td><td>${product.quantity}</td><td>${currency(product.revenue)}</td></tr>`).join("") : '<tr><td colspan="3" class="empty-row">Belum ada data penjualan.</td></tr>'}</tbody></table></div>
      </section>
      <section class="panel"><div class="panel-header"><div><h2>Transaksi terakhir</h2><p>Catatan penjualan terkonfirmasi.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Omzet</th></tr></thead><tbody>${transactions.length ? transactions.slice(0, 8).map((transaction) => `<tr><td>${dateLabel(transaction.sale_date)}</td><td>${escapeHtml(transaction.customer_name)}</td><td><strong>${currency(transaction.total_revenue)}</strong></td></tr>`).join("") : '<tr><td colspan="3" class="empty-row">Belum ada transaksi.</td></tr>'}</tbody></table></div>
      </section>
    </div>
    <div class="alert-box">Omzet hanya menghitung pesanan dengan status dikonfirmasi atau selesai. Aturan komisi dapat dikelola melalui API.</div>`;
}

const pageTitles = { dashboard: "Ringkasan", orders: "Pesanan", products: "Produk", inventory: "Bahan baku", finance: "Keuangan" };

function render() {
  const renderers = { dashboard: renderDashboard, orders: renderOrders, products: renderProducts, inventory: renderInventory, finance: renderFinance };
  $("#page-label").textContent = pageTitles[state.page];
  $("#page-content").innerHTML = renderers[state.page]();
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.page === state.page));
  bindPageEvents();
}

function setPage(page) {
  if (!pageTitles[page]) return;
  state.page = page;
  render();
}

async function refresh() {
  await loadData();
  render();
}

function bindPageEvents() {
  $$("[data-go]").forEach((button) => button.addEventListener("click", () => setPage(button.dataset.go)));

  const orderForm = $("#order-form");
  if (orderForm) {
    $("#add-line").addEventListener("click", () => $("#line-items").insertAdjacentHTML("beforeend", lineItemHtml()));
    $("#line-items").addEventListener("click", (event) => {
      if (event.target.closest(".remove-line")) {
        const rows = $$(".line-item", $("#line-items"));
        if (rows.length === 1) return;
        event.target.closest(".line-item").remove();
      }
    });
    orderForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(orderForm);
      const itemTotals = new Map();
      $$(".line-item", $("#line-items")).forEach((row) => {
        const productId = Number($(".line-product", row).value);
        const quantity = Number($(".line-quantity", row).value);
        itemTotals.set(productId, (itemTotals.get(productId) || 0) + quantity);
      });
      const items = [...itemTotals].map(([product_id, quantity]) => ({ product_id, quantity }));
      try {
        await api("/orders", {
          method: "POST",
          body: JSON.stringify({
            customer_name: form.get("customer_name"),
            order_date: form.get("order_date"),
            delivery_date: form.get("delivery_date"),
            delivery_method: form.get("delivery_method"),
            status: form.get("status"),
            notes: form.get("notes") || "",
            items
          })
        });
        showToast("Pesanan berhasil disimpan.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
    $("#order-status-filter").addEventListener("change", filterOrders);
    $("#order-date-filter").addEventListener("change", filterOrders);
    $("#clear-order-filter").addEventListener("click", () => {
      $("#order-status-filter").value = "";
      $("#order-date-filter").value = "";
      filterOrders();
    });
    $("#orders-table").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-status]");
      if (!button) return;
      try {
        await api(`/orders/${button.dataset.id}/status`, {
          method: "PATCH", body: JSON.stringify({ status: button.dataset.status })
        });
        showToast(`Status pesanan diperbarui: ${button.dataset.status}.`);
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
  }

  const productForm = $("#product-form");
  if (productForm) productForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(productForm);
    try {
      await api("/products", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"), category: form.get("category"),
          selling_price: Number(form.get("selling_price")), quota_limit: Number(form.get("quota_limit"))
        })
      });
      showToast("Produk berhasil ditambahkan.");
      await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  const stockForm = $("#stock-form");
  if (stockForm) {
    const stockType = $('select[name="type"]', stockForm);
    stockType.addEventListener("change", () => {
      $("#stock-quantity-label").textContent = stockType.value === "ADJUSTMENT" ? "Jumlah stok baru" : "Jumlah";
    });
    stockForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(stockForm);
      try {
        await api(`/inventory/ingredients/${form.get("ingredient_id")}/stock`, {
          method: "PATCH",
          body: JSON.stringify({ type: form.get("type"), quantity: Number(form.get("quantity")), reason: form.get("reason") || "" })
        });
        showToast("Stok bahan baku diperbarui.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
  }

  const ingredientForm = $("#ingredient-form");
  if (ingredientForm) ingredientForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(ingredientForm);
    try {
      await api("/inventory/ingredients", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"), unit: form.get("unit"),
          stock: Number(form.get("stock")), minimum_stock: Number(form.get("minimum_stock"))
        })
      });
      showToast("Bahan baku berhasil ditambahkan.");
      await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  $("#page-content").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-deactivate-product]");
    if (!button) return;
    if (!confirm("Nonaktifkan produk ini?")) return;
    try {
      await api(`/products/${button.dataset.deactivateProduct}`, { method: "DELETE" });
      showToast("Produk dinonaktifkan.");
      await refresh();
    } catch (error) { showToast(error.message, true); }
  });
}

function filterOrders() {
  const status = $("#order-status-filter").value;
  const date = $("#order-date-filter").value;
  const orders = state.orders.filter((order) =>
    (!status || order.status === status) && (!date || order.delivery_date === date)
  );
  $("#orders-table").innerHTML = orderRows(orders);
}

async function openDashboard() {
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  $("#user-name").textContent = state.user?.name || "Pengguna";
  $("#user-avatar").textContent = (state.user?.name || "T").trim().charAt(0).toUpperCase();
  $("#today-label").textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "short", day: "numeric", month: "short"
  }).format(new Date());
  $("#page-content").innerHTML = '<div class="loading">Memuat data operasional…</div>';
  try {
    await refresh();
  } catch (error) {
    showToast(error.message, true);
    if (!state.token) showLogin();
  }
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const button = $('button[type="submit"]', event.currentTarget);
  button.disabled = true;
  button.textContent = "Memeriksa akun…";
  $("#login-error").textContent = "";
  try {
    const result = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") })
    });
    state.token = result.token;
    state.user = result.user;
    localStorage.setItem("tewiwi_token", state.token);
    localStorage.setItem("tewiwi_user", JSON.stringify(state.user));
    state.page = "dashboard";
    await openDashboard();
  } catch (error) {
    $("#login-error").textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = 'Masuk ke dashboard <span>→</span>';
  }
});

$$(".nav-link, .brand").forEach((button) => button.addEventListener("click", (event) => {
  event.preventDefault();
  setPage(button.dataset.page);
}));
$("#logout-button").addEventListener("click", logout);

if (state.token && state.user) openDashboard();
else showLogin();
