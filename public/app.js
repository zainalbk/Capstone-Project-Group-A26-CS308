const state = {
  token: localStorage.getItem("tewiwi_token"),
  user: JSON.parse(localStorage.getItem("tewiwi_user") || "null"),
  page: "dashboard",
  products: [],
  orders: [],
  ingredients: [],
  recipes: [],
  employees: [],
  commissions: [],
  financeSettings: { net_revenue_percentage: 100 },
  heroImageUrl: "",
  editingOrderId: null,
  editingProductId: null,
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
let productPreviewObjectUrl = null;
let heroPreviewObjectUrl = null;
let paymentProofObjectUrl = null;

async function api(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.body && !isFormData ? { "Content-Type": "application/json" } : {}), ...options.headers };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(url, { ...options, headers });
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (response.status === 401 && state.token) {
    logout(false);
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

function closePaymentProof() {
  $("#payment-proof-modal").classList.add("hidden");
  $("#payment-proof-content").replaceChildren();
  if (paymentProofObjectUrl) URL.revokeObjectURL(paymentProofObjectUrl);
  paymentProofObjectUrl = null;
}

async function showPaymentProof(orderId) {
  const response = await fetch(`/orders/${orderId}/payment-proof`, {
    headers: state.token ? { Authorization: `Bearer ${state.token}` } : {}
  });
  if (!response.ok) {
    let message = `Bukti pembayaran tidak dapat dimuat (${response.status}).`;
    try { message = (await response.json()).message || message; } catch {}
    throw new Error(message);
  }
  const file = await response.blob();
  closePaymentProof();
  paymentProofObjectUrl = URL.createObjectURL(file);
  const content = $("#payment-proof-content");
  const preview = document.createElement(file.type === "application/pdf" ? "iframe" : "img");
  preview.src = paymentProofObjectUrl;
  preview.title = "Bukti pembayaran pelanggan";
  if (preview instanceof HTMLImageElement) preview.alt = "Bukti pembayaran pelanggan";
  content.append(preview);
  $("#payment-proof-modal").classList.remove("hidden");
}

function showLogin(message = "") {
  $("#storefront").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
  $("#app-shell").classList.add("hidden");
  $("#login-error").textContent = message;
}

function showStorefront() {
  $("#storefront").classList.remove("hidden");
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.add("hidden");
  window.scrollTo(0, 0);
  loadStoreMenu();
}

async function logout(revoke = true) {
  const token = state.token;
  localStorage.removeItem("tewiwi_token");
  localStorage.removeItem("tewiwi_user");
  state.token = null;
  state.user = null;
  showLogin();
  if (!revoke || !token) return;
  try {
    const response = await fetch("/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Sesi di server tidak dapat dicabut (${response.status}).`);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function loadData() {
  const [products, orders, ingredients, recipes, revenue, employees, commissions, financeSettings, storefront] = await Promise.all([
    api("/products"),
    api("/orders"),
    api("/inventory/ingredients"),
    api("/inventory/recipes"),
    api("/finance/revenue"),
    api("/finance/employees"),
    api("/finance/commissions"),
    api("/finance/settings"),
    api("/storefront/public")
  ]);
  state.products = products || [];
  state.orders = orders || [];
  state.ingredients = ingredients || [];
  state.recipes = recipes || [];
  state.revenue = revenue || { summary: { total: 0, transaction_count: 0 }, transactions: [], by_product: [] };
  state.employees = employees || [];
  state.commissions = commissions || [];
  state.financeSettings = financeSettings || { net_revenue_percentage: 100 };
  state.heroImageUrl = storefront?.hero_image_url || "";
  applyHeroImage(state.heroImageUrl);
}

function statusPill(status) {
  const labels = {
    pending: "Menunggu", confirmed: "Dikonfirmasi", completed: "Selesai", cancelled: "Dibatalkan",
    ACTIVE: "Aktif", INACTIVE: "Nonaktif"
  };
  return `<span class="status status-${escapeHtml(status)}">${escapeHtml(labels[status] || status)}</span>`;
}

function storeMenuCard(product) {
  const art = product.image_url
    ? `<div class="product-art"><img class="store-product-image" src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy"></div>`
    : '<div class="product-art"><span class="product-image-empty">gambar kosong</span></div>';
  const description = product.description
    ? `<p class="product-detail">${escapeHtml(product.description)}</p>`
    : "";
  return `<article class="store-product">${art}<div class="product-info"><h3>${escapeHtml(product.name)}</h3>${description}<p class="product-price">${currency(product.selling_price)}</p></div></article>`;
}

async function loadStoreMenu() {
  const container = $("#store-menu-products");
  if (!container) return;
  try {
    const [products, storefront] = await Promise.all([
      api("/products/public"),
      api("/storefront/public")
    ]);
    state.heroImageUrl = storefront?.hero_image_url || "";
    applyHeroImage(state.heroImageUrl);
    container.innerHTML = products.length
      ? products.map(storeMenuCard).join("")
      : '<p class="menu-empty">Belum ada menu aktif. Silakan hubungi kami untuk informasi produk.</p>';
  } catch (error) {
    applyHeroImage("");
    container.innerHTML = '<p class="menu-empty">Menu tidak dapat dimuat. Silakan muat ulang halaman.</p>';
    showToast(error.message, true);
  }
}

function applyHeroImage(imageUrl) {
  const hero = $(".hero-art");
  const image = $("#store-hero-image");
  const emptyState = $("#hero-empty-state");
  if (!hero || !image || !emptyState) return;
  image.onerror = () => {
    image.classList.add("hidden");
    emptyState.classList.remove("hidden");
    hero.classList.remove("has-image");
    showToast("Foto utama tidak dapat dimuat.", true);
  };
  if (!imageUrl) {
    image.removeAttribute("src");
    image.classList.add("hidden");
    emptyState.classList.remove("hidden");
    hero.classList.remove("has-image");
    return;
  }
  image.src = imageUrl;
  image.classList.remove("hidden");
  emptyState.classList.add("hidden");
  hero.classList.add("has-image");
}

function orderRows(orders, limit = 0) {
  const compact = limit > 0;
  const rows = limit ? orders.slice(0, limit) : orders;
  if (!rows.length) return `<tr><td class="empty-row" colspan="${compact ? 4 : 7}">Belum ada pesanan. Buat pesanan pertama untuk memulai.</td></tr>`;
  return rows.map((order) => {
    const itemText = (order.items || []).map((item) => `${escapeHtml(item.product_name)} × ${item.quantity}`).join(", ");
    const contact = [order.customer_phone, order.delivery_address].filter(Boolean).map(escapeHtml).join("<br>");
    const actions = order.status === "pending"
      ? `<button class="row-action" data-edit-order="${order.id}">Ubah</button> <button class="row-action" data-status="confirmed" data-id="${order.id}">Konfirmasi</button> <button class="row-action danger" data-status="cancelled" data-id="${order.id}">Batal</button>`
      : order.status === "confirmed"
        ? `<button class="row-action" data-edit-order="${order.id}">Ubah</button> <button class="row-action" data-status="completed" data-id="${order.id}">Selesaikan</button> <button class="row-action danger" data-status="cancelled" data-id="${order.id}">Batal</button>`
        : "—";
    return `<tr>
      <td><strong>#${order.id} · ${escapeHtml(order.customer_name)}</strong>${contact ? `<br><span class="muted">${contact}</span>` : ""}<br><span class="muted">${itemText}</span></td>
      <td>${dateLabel(order.delivery_date)}</td>
      <td>${currency(order.total_price)}</td>
      <td>${statusPill(order.status)}</td>
      ${compact ? "" : `<td>${order.inventory_status === "INSUFFICIENT" ? '<span class="status status-pending">Stok kurang</span>' : '<span class="muted">—</span>'}</td><td>${order.payment_proof_filename ? `<button class="row-action" data-payment-proof="${order.id}">Lihat bukti</button>` : '<span class="muted">—</span>'}</td><td>${actions}</td>`}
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
    </div>
    <section class="panel ai-panel">
      <div class="panel-header"><div><h2>Ringkasan & prediksi</h2><p>Analisis historis lokal dan rekomendasi operasional.</p></div></div>
      <div class="ai-actions"><button id="generate-insights" class="button-outline" type="button">Buat ringkasan operasional</button><button id="generate-forecast" class="button-outline" type="button">Prediksi pengiriman berikutnya</button></div>
      <div id="ai-results" class="ai-results muted">Pilih analisis untuk melihat kondisi stok, tren pesanan, dan saran persiapan.</div>
    </section>`;
}

function productOptions(selected = "") {
  const active = state.products.filter((product) => product.status === "ACTIVE");
  if (!active.length) return `<option value="">Tambahkan produk terlebih dahulu</option>`;
  return active.map((product) => `<option value="${product.id}" ${String(product.id) === String(selected) ? "selected" : ""}>${escapeHtml(product.name)} · ${currency(product.selling_price)}</option>`).join("");
}

function lineItemHtml(productId = "", quantity = 1) {
  return `<div class="line-item"><select class="line-product" required>${productOptions(productId)}</select><input class="line-quantity" type="number" min="1" value="${quantity}" required aria-label="Jumlah produk"><button class="remove-line" type="button" aria-label="Hapus produk">×</button></div>`;
}

function scheduledDates() {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  const dates = [];
  while (dates.length < 2) {
    date.setUTCDate(date.getUTCDate() + 1);
    if ([2, 5].includes(date.getUTCDay())) dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

function updateSchedulePreview() {
  const input = $("#delivery-date-input");
  const preview = $("#delivery-capacity");
  if (!input || !preview || !input.value) return;
  const date = input.value;
  const rows = state.products.filter((product) => product.status === "ACTIVE").map((product) => {
    const booked = state.orders.reduce((total, order) => {
      if (order.delivery_date !== date || !["confirmed", "completed"].includes(order.status) ||
          Number(order.id) === Number(state.editingOrderId)) return total;
      return total + (order.items || []).reduce((quantity, item) =>
        quantity + (Number(item.product_id) === Number(product.id) ? Number(item.quantity) : 0), 0);
    }, 0);
    const remaining = Math.max(0, Number(product.quota_limit) - booked);
    return `<span class="capacity-chip ${remaining === 0 ? "capacity-full" : ""}">${escapeHtml(product.name)}: ${remaining}/${product.quota_limit} tersisa</span>`;
  });
  preview.innerHTML = `<span class="capacity-caption">Kuota terkonfirmasi · ${dateLabel(date)}</span>${rows.join("") || '<span class="muted">Belum ada produk aktif.</span>'}`;
}

function renderOrders() {
  const [firstSchedule, secondSchedule] = scheduledDates();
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
        <div class="table-wrap"><table><thead><tr><th>Pelanggan / item</th><th>Pengiriman</th><th>Total</th><th>Status</th><th>Stok</th><th>Bukti bayar</th><th>Aksi</th></tr></thead><tbody id="orders-table">${orderRows(state.orders)}</tbody></table></div>
      </section>
      <section class="panel form-panel">
        <h2>Catat pesanan</h2><p>Kuota dan kebutuhan bahan diperiksa otomatis.</p>
        <form id="order-form" class="form-grid">
          <label class="full">Nama pelanggan<input name="customer_name" placeholder="Contoh: Aisyah Putri" required></label>
          <label>Tanggal pesan<input name="order_date" type="date" value="${today()}" required></label>
          <label>Tanggal kirim<input id="delivery-date-input" name="delivery_date" type="date" value="${firstSchedule}" required></label>
          <div class="schedule-tools full"><span class="field-label">Jadwal rutin:</span><button type="button" class="schedule-choice" data-schedule-date="${firstSchedule}">${dateLabel(firstSchedule)}</button><button type="button" class="schedule-choice" data-schedule-date="${secondSchedule}">${dateLabel(secondSchedule)}</button><span class="muted">Pilih tanggal lain untuk permintaan khusus.</span></div>
          <div id="delivery-capacity" class="delivery-capacity full"></div>
          <label>Metode pengiriman<select name="delivery_method"><option>Kurir instan</option><option>Same day</option><option>Paxel</option><option>Pick up</option></select></label>
          <label>Status awal<select name="status"><option value="pending">Menunggu</option><option value="confirmed">Konfirmasi sekarang</option></select></label>
          <div class="full"><span class="field-label">Produk yang dipesan</span><div id="line-items" class="line-items">${lineItemHtml()}</div><button id="add-line" type="button" class="text-button" style="margin-top:10px">＋ Tambah produk</button></div>
          <label class="full">Catatan (opsional)<input name="notes" placeholder="Catatan tambahan untuk pesanan"></label>
          <div class="full form-actions"><button id="order-submit" class="button-primary" type="submit">Simpan pesanan</button><button id="cancel-order-edit" class="button-outline hidden" type="button">Batal ubah</button></div>
        </form>
      </section>
    </div>`;
}

function renderProducts() {
  const rows = state.products.length ? state.products.map((product) => `<tr>
    <td>${product.image_url ? `<img class="menu-thumb" src="${escapeHtml(product.image_url)}" alt="">` : '<span class="menu-thumb-placeholder">gambar kosong</span>'}</td>
    <td><strong>${escapeHtml(product.name)}</strong><br><span class="muted">${escapeHtml(product.description || "Belum ada deskripsi")}</span></td>
    <td>${currency(product.selling_price)}</td><td>${product.quota_limit} slot / pcs</td><td>${statusPill(product.status)}</td>
    <td>${product.status === "ACTIVE" ? `<button class="row-action" data-edit-product="${product.id}">Ubah</button>${state.user?.role === "OWNER" ? ` <button class="row-action danger" data-deactivate-product="${product.id}">Nonaktifkan</button>` : ""}` : "—"}</td></tr>`).join("") : `<tr><td class="empty-row" colspan="6">Belum ada menu terdaftar.</td></tr>`;
  return `${pageHeading("KATALOG", "Menu", "Kelola nama, harga, foto, deskripsi, dan kuota produk.")}
    <section class="panel form-panel storefront-image-panel"><h2>Foto utama beranda</h2><p>Ganti gambar besar di bagian atas etalase. Jika belum diunggah, etalase menampilkan “gambar kosong”.</p>
      <form id="hero-image-form" class="form-grid">
        <div id="hero-image-preview" class="product-image-preview full">${state.heroImageUrl ? `<img src="${escapeHtml(state.heroImageUrl)}" alt="Pratinjau foto utama">` : '<span>Belum ada foto utama</span>'}</div>
        <div class="full product-image-field">
          <label for="hero-image">Foto utama <span class="muted">(JPG, PNG, WebP · maks. 2 MB)</span></label>
          <input id="hero-image" name="image" type="file" accept="image/jpeg,image/png,image/webp">
        </div>
        <div class="full form-actions"><button class="button-primary" type="submit">Simpan foto utama</button><button id="remove-hero-image" class="button-outline${state.heroImageUrl ? "" : " hidden"}" type="button">Hapus foto utama</button></div>
      </form>
    </section>
    <div class="split-layout">
      <section class="panel"><div class="panel-header"><div><h2>Semua menu</h2><p>Perubahan menu aktif langsung tampil di etalase publik.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Foto</th><th>Nama &amp; deskripsi</th><th>Harga</th><th>Kuota</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table></div>
      </section>
      <section class="panel form-panel"><h2 id="product-form-title">Tambah menu</h2><p>Isi informasi produk yang akan ditampilkan di etalase.</p>
        <form id="product-form" class="form-grid">
          <label class="full">Nama produk<input name="name" required placeholder="Nama produk"></label>
          <label class="full">Kategori<input name="category" required placeholder="Roti, Brownies, dll."></label>
          <label class="full">Deskripsi<textarea name="description" rows="3" maxlength="2000" placeholder="Jelaskan rasa, ukuran, atau isi produk"></textarea></label>
          <label>Harga jual (Rp)<input name="selling_price" type="number" min="0" required></label>
          <label>Batas kuota<input name="quota_limit" type="number" min="0" required></label>
          <div class="full product-image-field">
            <label for="product-image">Foto produk <span class="muted">(JPG, PNG, WebP · maks. 2 MB)</span></label>
            <input id="product-image" name="image" type="file" accept="image/jpeg,image/png,image/webp">
            <div id="product-image-preview" class="product-image-preview hidden"></div>
          </div>
          <div class="full form-actions"><button id="product-submit" class="button-primary" type="submit">Simpan menu</button><button id="cancel-product-edit" class="button-outline hidden" type="button">Batal ubah</button></div>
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
  const recipeRows = state.recipes.length ? state.recipes.map((recipe) => `<tr><td>${escapeHtml(recipe.product_name)}</td><td>${escapeHtml(recipe.ingredient_name)}</td><td>${Number(recipe.ingredient_quantity).toLocaleString("id-ID")} ${escapeHtml(recipe.unit)}</td><td>per ${Number(recipe.batch_quantity)} produk</td></tr>`).join("") : '<tr><td colspan="4" class="empty-row">Resep belum dicatat.</td></tr>';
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
    </div>
    <section class="panel recipe-panel">
      <div class="panel-header"><div><h2>Resep & kebutuhan bahan</h2><p>Takaran per jumlah produk; kebutuhan dihitung otomatis saat pesanan dikonfirmasi.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Bahan</th><th>Takaran</th><th>Batch</th></tr></thead><tbody>${recipeRows}</tbody></table></div>
      <form id="recipe-form" class="form-grid recipe-form">
        <label class="full">Produk<select name="product_id" required>${productOptions()}</select></label>
        <div class="full"><span class="field-label">Bahan dalam resep</span><div id="recipe-lines" class="line-items">${recipeLineHtml()}</div><button id="add-recipe-line" type="button" class="text-button" style="margin-top:10px">＋ Tambah bahan</button></div>
        <div class="full form-actions"><button class="button-primary" type="submit">Simpan resep produk</button></div>
      </form>
    </section>`;
}

function recipeLineHtml() {
  const options = state.ingredients.map((item) =>
    `<option value="${item.id}">${escapeHtml(item.name)} (${escapeHtml(item.unit)})</option>`
  ).join("");
  return `<div class="recipe-line"><select class="recipe-ingredient" required>${options || '<option value="">Tambahkan bahan baku dahulu</option>'}</select><input class="recipe-batch" type="number" min="0.01" step="0.01" value="14" aria-label="Jumlah produk per batch" required><input class="recipe-quantity" type="number" min="0" step="0.01" placeholder="Takaran bahan" required><button class="remove-line" type="button" aria-label="Hapus bahan">×</button></div>`;
}

function renderFinance() {
  const transactions = state.revenue.transactions || [];
  const products = state.revenue.by_product || [];
  const employees = state.employees || [];
  const commissions = state.commissions || [];
  const employeeRows = employees.length ? employees.map((employee) => `<tr>
    <td><strong>${escapeHtml(employee.name)}</strong></td><td>${employee.commission_method === "PERCENTAGE" ? `${employee.commission_rate}%` : currency(employee.commission_rate)}</td>
    <td>${statusPill(employee.status)}</td><td><button class="row-action" data-edit-employee="${employee.id}">Ubah</button></td></tr>`).join("") : '<tr><td colspan="4" class="empty-row">Belum ada karyawan.</td></tr>';
  const commissionRows = commissions.length ? commissions.map((commission) => `<tr>
    <td>${escapeHtml(commission.employee_name)}</td><td>${escapeHtml(commission.period || "—")}</td><td>${currency(commission.commission_value)}</td>
    <td>${commission.payment_status === "PAID" ? '<span class="status status-active">Dibayar</span>' : '<span class="status status-pending">Belum dibayar</span>'}</td>
    <td>${state.user?.role === "OWNER" ? `<button class="row-action" data-payment-status="${commission.payment_status === "PAID" ? "UNPAID" : "PAID"}" data-commission-id="${commission.id}">${commission.payment_status === "PAID" ? "Tandai belum dibayar" : "Tandai dibayar"}</button>` : "—"}</td></tr>`).join("") : '<tr><td colspan="5" class="empty-row">Belum ada komisi yang dihitung.</td></tr>';
  return `${pageHeading("RINGKASAN PENJUALAN", "Keuangan", "Lihat omzet dari pesanan yang telah dikonfirmasi.")}
    <section class="revenue-hero"><div><span>Omzet kotor</span><strong>${currency(state.revenue.summary?.gross_total ?? state.revenue.summary?.total)}</strong><small>Omzet bersih ${state.revenue.summary?.net_revenue_percentage ?? 100}% · ${currency(state.revenue.summary?.net_total ?? state.revenue.summary?.total)}</small></div><div class="hero-side">${state.revenue.summary?.transaction_count || 0}<br>transaksi</div></section>
    <div class="finance-grid">
      <section class="panel"><div class="panel-header"><div><h2>Penjualan per produk</h2><p>Produk pada transaksi tercatat.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Terjual</th><th>Omzet</th></tr></thead><tbody>${products.length ? products.map((product) => `<tr><td><strong>${escapeHtml(product.name)}</strong></td><td>${product.quantity}</td><td>${currency(product.revenue)}</td></tr>`).join("") : '<tr><td colspan="3" class="empty-row">Belum ada data penjualan.</td></tr>'}</tbody></table></div>
      </section>
      <section class="panel"><div class="panel-header"><div><h2>Transaksi terakhir</h2><p>Catatan penjualan terkonfirmasi.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Omzet</th></tr></thead><tbody>${transactions.length ? transactions.slice(0, 8).map((transaction) => `<tr><td>${dateLabel(transaction.sale_date)}</td><td>${escapeHtml(transaction.customer_name)}</td><td><strong>${currency(transaction.total_revenue)}</strong></td></tr>`).join("") : '<tr><td colspan="3" class="empty-row">Belum ada transaksi.</td></tr>'}</tbody></table></div>
      </section>
    </div>
    <div class="finance-management">
      <section class="panel form-panel">
        <h2>Persentase omzet bersih</h2><p>Hitung estimasi omzet bersih dari omzet kotor terkonfirmasi.</p>
        <form id="finance-settings-form" class="inline-form"><label>Persentase bersih (%)<input name="net_revenue_percentage" type="number" min="0" max="100" step="0.1" value="${Number(state.financeSettings.net_revenue_percentage)}" required></label><button class="button-primary" type="submit">Simpan persentase</button></form>
      </section>
      <section class="panel form-panel">
        <h2>Komisi karyawan</h2><p>Atur tarif persentase atau nominal tetap; hitung berdasarkan penjualan terkonfirmasi per periode.</p>
        <div class="table-wrap"><table><thead><tr><th>Karyawan</th><th>Tarif</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${employeeRows}</tbody></table></div>
        <form id="employee-form" class="form-grid compact-form">
          <input name="employee_id" type="hidden">
          <label>Nama karyawan<input name="name" required></label>
          <label>Metode<select name="commission_method"><option value="PERCENTAGE">Persentase</option><option value="FIXED">Nominal tetap</option></select></label>
          <label>Tarif (% / Rp)<input name="commission_rate" type="number" min="0" step="0.01" value="5" required></label>
          <label>Status<select name="status"><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select></label>
          <div class="full form-actions"><button id="employee-submit" class="button-primary" type="submit">Tambah karyawan</button><button id="cancel-employee-edit" class="button-outline hidden" type="button">Batal ubah</button></div>
        </form>
      </section>
      <section class="panel form-panel">
        <h2>Hitung komisi periode</h2>
        <form id="commission-form" class="form-grid compact-form">
          <label class="full">Karyawan<select name="employee_id" required>${employees.filter((employee) => employee.status === "ACTIVE").map((employee) => `<option value="${employee.id}">${escapeHtml(employee.name)}</option>`).join("") || '<option value="">Tambahkan karyawan aktif</option>'}</select></label>
          <label>Periode<input name="period" type="month" value="${today().slice(0, 7)}" required></label>
          <label>Tanggal mulai<input name="start_date" type="date" value="${today().slice(0, 8)}01" required></label>
          <label class="full">Tanggal akhir<input name="end_date" type="date" value="${today()}" required></label>
          <div class="full form-actions"><button class="button-primary" type="submit">Hitung komisi</button></div>
        </form>
        <div class="table-wrap"><table><thead><tr><th>Karyawan</th><th>Periode</th><th>Komisi</th><th>Pembayaran</th><th>Aksi</th></tr></thead><tbody>${commissionRows}</tbody></table></div>
      </section>
    </div>`;
}

const pageTitles = { dashboard: "Ringkasan", orders: "Pesanan", products: "Menu", inventory: "Bahan baku", finance: "Keuangan" };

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

function resetOrderForm() {
  const form = $("#order-form");
  if (!form) return;
  state.editingOrderId = null;
  form.reset();
  $("#line-items").innerHTML = lineItemHtml();
  $("#order-submit").textContent = "Simpan pesanan";
  $("#cancel-order-edit").classList.add("hidden");
  updateSchedulePreview();
}

function editOrder(orderId) {
  const order = state.orders.find((item) => Number(item.id) === Number(orderId));
  const form = $("#order-form");
  if (!order || !form) return;
  state.editingOrderId = order.id;
  form.elements.namedItem("customer_name").value = order.customer_name;
  form.elements.namedItem("order_date").value = order.order_date;
  form.elements.namedItem("delivery_date").value = order.delivery_date;
  form.elements.namedItem("notes").value = order.notes || "";
  const method = form.elements.namedItem("delivery_method");
  if (![...method.options].some((option) => option.value === order.delivery_method)) {
    method.add(new Option(order.delivery_method, order.delivery_method));
  }
  method.value = order.delivery_method;
  form.elements.namedItem("status").value = order.status;
  $("#line-items").innerHTML = order.items.map((item) => lineItemHtml(item.product_id, item.quantity)).join("");
  $("#order-submit").textContent = "Simpan perubahan";
  $("#cancel-order-edit").classList.remove("hidden");
  updateSchedulePreview();
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetProductForm() {
  const form = $("#product-form");
  if (!form) return;
  state.editingProductId = null;
  form.reset();
  showProductImagePreview("");
  $("#product-form-title").textContent = "Tambah menu";
  $("#product-submit").textContent = "Simpan menu";
  $("#cancel-product-edit").classList.add("hidden");
}

function showProductImagePreview(source, isTemporary = false) {
  if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
  productPreviewObjectUrl = isTemporary ? source : null;
  const preview = $("#product-image-preview");
  if (!source) {
    preview.innerHTML = "";
    preview.classList.add("hidden");
    return;
  }
  preview.innerHTML = `<img src="${escapeHtml(source)}" alt="Pratinjau foto produk">`;
  preview.classList.remove("hidden");
}

function showHeroImagePreview(source, isTemporary = false) {
  if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
  heroPreviewObjectUrl = isTemporary ? source : null;
  const preview = $("#hero-image-preview");
  if (!preview) return;
  if (!source) {
    preview.innerHTML = "<span>Belum ada foto utama</span>";
    return;
  }
  preview.innerHTML = `<img src="${escapeHtml(source)}" alt="Pratinjau foto utama">`;
}

function editProduct(productId) {
  const product = state.products.find((item) => Number(item.id) === Number(productId));
  const form = $("#product-form");
  if (!product || !form) return;
  state.editingProductId = product.id;
  form.elements.namedItem("name").value = product.name;
  form.elements.namedItem("category").value = product.category;
  form.elements.namedItem("description").value = product.description || "";
  form.elements.namedItem("selling_price").value = product.selling_price;
  form.elements.namedItem("quota_limit").value = product.quota_limit;
  showProductImagePreview(product.image_url || "");
  $("#product-form-title").textContent = "Ubah menu";
  $("#product-submit").textContent = "Simpan perubahan";
  $("#cancel-product-edit").classList.remove("hidden");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function bindPageEvents() {
  $$("[data-go]").forEach((button) => button.addEventListener("click", () => setPage(button.dataset.go)));

  const heroImageForm = $("#hero-image-form");
  if (heroImageForm) {
    $("#hero-image").addEventListener("change", (event) => {
      const file = event.currentTarget.files[0];
      if (!file) {
        showHeroImagePreview(state.heroImageUrl);
        return;
      }
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
        event.currentTarget.value = "";
        showHeroImagePreview(state.heroImageUrl);
        showToast("Pilih foto JPG, PNG, atau WebP dengan ukuran maksimal 2 MB.", true);
        return;
      }
      showHeroImagePreview(URL.createObjectURL(file), true);
    });
    heroImageForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const image = new FormData(heroImageForm).get("image");
      if (!image || image.size === 0) {
        showToast("Pilih foto utama terlebih dahulu.", true);
        return;
      }
      const payload = new FormData();
      payload.append("image", image);
      try {
        await api("/storefront/hero-image", { method: "PUT", body: payload });
        if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
        heroPreviewObjectUrl = null;
        showToast("Foto utama beranda berhasil diperbarui.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
    $("#remove-hero-image").addEventListener("click", async () => {
      if (!confirm("Hapus foto utama? Beranda akan menampilkan “gambar kosong”.")) return;
      try {
        await api("/storefront/hero-image", { method: "DELETE" });
        if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
        heroPreviewObjectUrl = null;
        showToast("Foto utama dihapus.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
  }

  const orderForm = $("#order-form");
  if (orderForm) {
    updateSchedulePreview();
    $("#delivery-date-input").addEventListener("change", updateSchedulePreview);
    $$(".schedule-choice").forEach((button) => button.addEventListener("click", () => {
      $("#delivery-date-input").value = button.dataset.scheduleDate;
      updateSchedulePreview();
    }));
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
        await api(state.editingOrderId ? `/orders/${state.editingOrderId}` : "/orders", {
          method: state.editingOrderId ? "PUT" : "POST",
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
        showToast(state.editingOrderId ? "Pesanan berhasil diperbarui." : "Pesanan berhasil disimpan.");
        state.editingOrderId = null;
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
    $("#cancel-order-edit").addEventListener("click", resetOrderForm);
    $("#order-status-filter").addEventListener("change", filterOrders);
    $("#order-date-filter").addEventListener("change", filterOrders);
    $("#clear-order-filter").addEventListener("click", () => {
      $("#order-status-filter").value = "";
      $("#order-date-filter").value = "";
      filterOrders();
    });
    $("#orders-table").addEventListener("click", async (event) => {
      const proofButton = event.target.closest("[data-payment-proof]");
      if (proofButton) {
        try {
          await showPaymentProof(proofButton.dataset.paymentProof);
        } catch (error) { showToast(error.message, true); }
        return;
      }
      const editButton = event.target.closest("[data-edit-order]");
      if (editButton) {
        editOrder(editButton.dataset.editOrder);
        return;
      }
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
  if (productForm) {
    $("#product-image").addEventListener("change", (event) => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
        event.currentTarget.value = "";
        showToast("Pilih foto JPG, PNG, atau WebP dengan ukuran maksimal 2 MB.", true);
        return;
      }
      showProductImagePreview(URL.createObjectURL(file), true);
    });
    productForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(productForm);
      const payload = new FormData();
      ["name", "category", "description", "selling_price", "quota_limit"].forEach((name) =>
        payload.append(name, form.get(name) || "")
      );
      const image = form.get("image");
      if (image && image.size > 0) payload.append("image", image);
      try {
        await api(state.editingProductId ? `/products/${state.editingProductId}` : "/products", {
          method: state.editingProductId ? "PUT" : "POST",
          body: payload
        });
        showToast(state.editingProductId ? "Menu berhasil diperbarui." : "Menu berhasil ditambahkan.");
        showProductImagePreview("");
        state.editingProductId = null;
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
    $("#cancel-product-edit").addEventListener("click", resetProductForm);
  }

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

  const recipeForm = $("#recipe-form");
  if (recipeForm) {
    $("#add-recipe-line").addEventListener("click", () =>
      $("#recipe-lines").insertAdjacentHTML("beforeend", recipeLineHtml())
    );
    $("#recipe-lines").addEventListener("click", (event) => {
      if (event.target.closest(".remove-line") && $$(".recipe-line", $("#recipe-lines")).length > 1) {
        event.target.closest(".recipe-line").remove();
      }
    });
    recipeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const recipes = $$(".recipe-line", $("#recipe-lines")).map((row) => {
        const ingredient = state.ingredients.find((item) =>
          Number(item.id) === Number($(".recipe-ingredient", row).value)
        );
        return {
          ingredient_id: Number($(".recipe-ingredient", row).value),
          batch_quantity: Number($(".recipe-batch", row).value),
          ingredient_quantity: Number($(".recipe-quantity", row).value),
          unit: ingredient?.unit || ""
        };
      });
      try {
        await api(`/inventory/products/${recipeForm.elements.namedItem("product_id").value}/recipes`, {
          method: "PUT",
          body: JSON.stringify({ recipes })
        });
        showToast("Resep produk berhasil disimpan.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
  }

  const settingsForm = $("#finance-settings-form");
  if (settingsForm) settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(settingsForm);
    try {
      await api("/finance/settings", {
        method: "PATCH",
        body: JSON.stringify({ net_revenue_percentage: Number(form.get("net_revenue_percentage")) })
      });
      showToast("Persentase omzet bersih disimpan.");
      await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  const employeeForm = $("#employee-form");
  if (employeeForm) {
    employeeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(employeeForm);
      const employeeId = form.get("employee_id");
      try {
        await api(employeeId ? `/finance/employees/${employeeId}` : "/finance/employees", {
          method: employeeId ? "PUT" : "POST",
          body: JSON.stringify({
            name: form.get("name"),
            commission_method: form.get("commission_method"),
            commission_rate: Number(form.get("commission_rate")),
            status: form.get("status")
          })
        });
        showToast(employeeId ? "Karyawan berhasil diperbarui." : "Karyawan berhasil ditambahkan.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    });
    $("#cancel-employee-edit").addEventListener("click", () => {
      employeeForm.reset();
      employeeForm.elements.namedItem("employee_id").value = "";
      $("#employee-submit").textContent = "Tambah karyawan";
      $("#cancel-employee-edit").classList.add("hidden");
    });
  }

  const commissionForm = $("#commission-form");
  if (commissionForm) commissionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(commissionForm);
    try {
      const result = await api("/finance/commissions/calculate", {
        method: "POST",
        body: JSON.stringify({
          employee_id: Number(form.get("employee_id")),
          period: form.get("period"),
          start_date: form.get("start_date"),
          end_date: form.get("end_date")
        })
      });
      showToast(`${result.count} komisi dihitung · ${currency(result.total)}.`);
      await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  const insightsButton = $("#generate-insights");
  if (insightsButton) insightsButton.addEventListener("click", async () => {
    const result = $("#ai-results");
    result.textContent = "Menganalisis stok dan pesanan…";
    try {
      const insight = await api("/ai/insights", { method: "POST", body: JSON.stringify({}) });
      result.innerHTML = `<strong>${escapeHtml(insight.summary)}</strong><ul>${(insight.recommendations || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
    } catch (error) {
      result.textContent = error.message;
      showToast(error.message, true);
    }
  });

  const forecastButton = $("#generate-forecast");
  if (forecastButton) forecastButton.addEventListener("click", async () => {
    const result = $("#ai-results");
    result.textContent = "Menghitung prediksi dari histori pesanan…";
    try {
      const forecast = await api("/ai/predictions", {
        method: "POST",
        body: JSON.stringify({ delivery_date: scheduledDates()[0] })
      });
      if (Array.isArray(forecast.predictions)) {
        const rows = forecast.predictions.map((item) =>
          `<li><strong>${escapeHtml(item.product_name)}</strong>: ${Number(item.predicted_quantity)} pcs (rata-rata ${Number(item.historical_average)})</li>`
        ).join("");
        result.innerHTML = `<strong>Prediksi ${dateLabel(forecast.delivery_date)}</strong><ul>${rows}</ul><p class="muted">${forecast.history_available ? `Baseline tren hari yang sama · ${forecast.training_dates} minggu historis.` : escapeHtml(forecast.warning || "Histori belum tersedia.")}</p>`;
      } else {
        result.textContent = JSON.stringify(forecast);
      }
    } catch (error) {
      result.textContent = error.message;
      showToast(error.message, true);
    }
  });

  $("#page-content").addEventListener("click", async (event) => {
    const editProductButton = event.target.closest("[data-edit-product]");
    if (editProductButton) {
      editProduct(editProductButton.dataset.editProduct);
      return;
    }
    const button = event.target.closest("[data-deactivate-product]");
    if (button) {
      if (!confirm("Nonaktifkan produk ini?")) return;
      try {
        await api(`/products/${button.dataset.deactivateProduct}`, { method: "DELETE" });
        showToast("Produk dinonaktifkan.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
      return;
    }

    const editEmployeeButton = event.target.closest("[data-edit-employee]");
    if (editEmployeeButton && employeeForm) {
      const employee = state.employees.find((item) => Number(item.id) === Number(editEmployeeButton.dataset.editEmployee));
      if (!employee) return;
      employeeForm.elements.namedItem("employee_id").value = employee.id;
      employeeForm.elements.namedItem("name").value = employee.name;
      employeeForm.elements.namedItem("commission_method").value = employee.commission_method;
      employeeForm.elements.namedItem("commission_rate").value = employee.commission_rate;
      employeeForm.elements.namedItem("status").value = employee.status;
      $("#employee-submit").textContent = "Simpan perubahan";
      $("#cancel-employee-edit").classList.remove("hidden");
      employeeForm.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const paymentButton = event.target.closest("[data-commission-id]");
    if (paymentButton) {
      try {
        await api(`/finance/commissions/${paymentButton.dataset.commissionId}/payment`, {
          method: "PATCH",
          body: JSON.stringify({ payment_status: paymentButton.dataset.paymentStatus })
        });
        showToast("Status pembayaran komisi diperbarui.");
        await refresh();
      } catch (error) { showToast(error.message, true); }
    }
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
  $("#storefront").classList.add("hidden");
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

$("#show-login-button").addEventListener("click", () => showLogin());
$("#back-to-store").addEventListener("click", showStorefront);

$("#close-proof-modal").addEventListener("click", closePaymentProof);
$("#payment-proof-modal").addEventListener("click", (event) => {
  if (event.target.id === "payment-proof-modal") closePaymentProof();
});

$$(".nav-link, .brand").forEach((button) => button.addEventListener("click", (event) => {
  event.preventDefault();
  setPage(button.dataset.page);
}));
$("#logout-button").addEventListener("click", () => logout());

if (state.token && state.user) openDashboard();
else showStorefront();
