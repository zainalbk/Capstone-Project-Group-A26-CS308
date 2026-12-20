const state = {
  token: localStorage.getItem(SystemStatus.TOKEN_KEY),
  user: JSON.parse(localStorage.getItem(SystemStatus.USER_KEY) || "null"),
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
  orderView: "list",
  orderSearch: "",
  orderStatusFilter: "",
  orderDateFilter: "all",
  orderPage: 1,
  orderListLoading: false,
  orderListError: "",
  orderRequestId: 0,
  selectedOrder: null,
  selectedOrderId: null,
  orderDetailRequestId: 0,
  orderDetailLoading: false,
  orderDetailError: "",
  orderDetailNotFound: false,
  activeOrderAction: null,
  editingProductId: null,
  menuSearch: "",
  menuCategoryFilter: "",
  menuDrawerOpen: false,
  menuHeroOpen: false,
  menuConfirm: null,
  productsLoading: false,
  productsError: "",
  productsRequestId: 0,
  inventoryTab: "stock",
  stockModal: null,
  ingredientModalOpen: false,
  movements: [],
  recipeProductId: null,
  recipeTarget: 100,
  ingredientsLoading: false,
  ingredientsError: "",
  movementsLoading: false,
  movementsError: "",
  inventoryRequestId: 0,
  recipeDirty: false,
  orderDirty: false,
  menuDirty: false,
  recipeConfirm: null,
  financeTab: "revenue",
  revenueRange: { start_date: "", end_date: "" },
  financeLoading: false,
  financeError: "",
  financeRequestId: 0,
  settingsModalOpen: false,
  employeeModal: null,
  commissionBusy: false,
  dashboardForecastMarkup: "",
  dashboardForecastLoading: false,
  dashboardInsightsLoading: false,
  insightHistory: [],
  insightHistoryTotal: 0,
  insightHistoryOffset: 0,
  insightHistoryHasMore: false,
  insightHistoryLoading: false,
  insightHistoryError: "",
  insightHistoryRefreshPending: false,
  aiStatus: { ml: false, genai: false, timeout_ms: 5000 },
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
/* Pakai escapeHtml dari modul bersama agar tidak ada duplikasi. */
const escapeHtml = SystemStatus.escapeHtml;
const isOwner = () => state.user?.role === "OWNER";
const OWNER_ONLY_TITLE = "Hanya Owner yang dapat melakukan ini";
const ownerOnlyAttr = () => (isOwner() ? "" : ` disabled aria-disabled="true" title="${OWNER_ONLY_TITLE}"`);
const lockedClass = () => (isOwner() ? "" : " is-locked");
let productPreviewObjectUrl = null;
let heroPreviewObjectUrl = null;
let paymentProofObjectUrl = null;
let paymentProofRequestId = 0;
let passwordChangeBusy = false;

/* Pembungkus fetch terpusat: 401 (sesi berakhir), 403, 404, 5xx, dan kegagalan
   jaringan ditangani oleh modul bersama SystemStatus agar konsisten di semua halaman. */
const api = SystemStatus.createApiClient({
  getToken: () => state.token,
  onSessionExpired: () => {
    state.token = null;
    state.user = null;
    showLogin();
    SystemStatus.showSessionExpired(() => $("#login-form input[name='email']")?.focus());
  }
});

/* Kompatibel dengan pemanggilan lama: showToast(pesan) atau showToast(pesan, true). */
function showToast(message, isError = false) {
  SystemStatus.showToast(message, isError);
}

function closePaymentProof() {
  paymentProofRequestId += 1;
  $("#payment-proof-modal").classList.add("hidden");
  $("#payment-proof-content").replaceChildren();
  $("#proof-modal-title").textContent = "Bukti pembayaran";
  if (paymentProofObjectUrl) URL.revokeObjectURL(paymentProofObjectUrl);
  paymentProofObjectUrl = null;
}

function showPaymentProofError(orderId, message) {
  const content = $("#payment-proof-content");
  content.innerHTML = `<div class="proof-load-error" role="alert">
    <span class="proof-error-icon" aria-hidden="true">▧</span>
    <strong>Gambar tidak dapat dimuat</strong>
    <p>${escapeHtml(message || "Periksa koneksi internet atau coba muat ulang lampiran.")}</p>
    <button class="button-primary" type="button" data-retry-proof="${escapeHtml(orderId)}">↻ Muat Ulang</button>
  </div>`;
}

async function showPaymentProof(orderId) {
  closePaymentProof();
  const requestId = ++paymentProofRequestId;
  const content = $("#payment-proof-content");
  $("#proof-modal-title").textContent = `Bukti pembayaran · #TW-${String(orderId).padStart(4, "0")}`;
  content.innerHTML = '<div class="proof-load-state" role="status"><span class="proof-loader"></span><strong>Memuat bukti pembayaran</strong><small>Mohon tunggu sebentar...</small></div>';
  $("#payment-proof-modal").classList.remove("hidden");
  try {
    const response = await fetch(`/orders/${orderId}/payment-proof`, {
      headers: state.token ? { Authorization: `Bearer ${state.token}` } : {}
    });
    if (!response.ok) {
      let message = `Bukti pembayaran tidak dapat dimuat (${response.status}).`;
      try { message = (await response.json()).message || message; } catch {}
      throw new Error(message);
    }
    const file = await response.blob();
    if (requestId !== paymentProofRequestId) return;
    paymentProofObjectUrl = URL.createObjectURL(file);
    content.replaceChildren();
    const preview = document.createElement(file.type === "application/pdf" ? "iframe" : "img");
    preview.src = paymentProofObjectUrl;
    preview.title = "Bukti pembayaran pelanggan";
    if (preview instanceof HTMLImageElement) {
      preview.alt = "Bukti pembayaran pelanggan";
      preview.addEventListener("error", () => {
        if (requestId === paymentProofRequestId) showPaymentProofError(orderId, "Berkas bukti pembayaran tidak dapat ditampilkan.");
      });
    }
    content.append(preview);
  } catch (error) {
    if (requestId === paymentProofRequestId) showPaymentProofError(orderId, error.message);
  }
}

function showLogin(message = "") {
  hideSystemPage();
  $("#storefront").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
  $("#app-shell").classList.add("hidden");
  $("#login-error").textContent = message;
}

function showStorefront() {
  hideSystemPage();
  $("#storefront").classList.remove("hidden");
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.add("hidden");
  window.scrollTo(0, 0);
  loadStoreMenu();
}

async function logout(revoke = true) {
  const token = state.token;
  SystemStatus.clearSession();
  state.token = null;
  state.user = null;
  setMobileNav(false);
  showLogin();
  showToast("Anda telah keluar", "success");
  if (!revoke || !token) return;
  try {
    const response = await fetch("/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Sesi di server tidak dapat dicabut (${response.status}).`);
  } catch (error) {
    showToast(error.message, true);
  }
}

/* Konfirmasi sebelum keluar dari akun. */
function requestLogout() {
  SystemStatus.confirmLeave({
    title: "Keluar dari akun?",
    message: "Anda perlu masuk kembali untuk mengelola toko.",
    confirmLabel: "Keluar",
    cancelLabel: "Batal",
    danger: true,
    onConfirm: () => logout()
  });
}

function openChangePasswordModal() {
  $("#change-password-error").textContent = "";
  $("#change-password-modal").classList.remove("hidden");
  $('#change-password-form input[name="current_password"]').focus();
  setMobileNav(false);
}

function closeChangePasswordModal() {
  if (passwordChangeBusy) return;
  $("#change-password-form").reset();
  $("#change-password-error").textContent = "";
  $("#change-password-modal").classList.add("hidden");
}

async function loadData() {
  const [products, orders, ingredients, recipes, movements, revenue, employees, commissions, financeSettings, storefront, aiStatus] = await Promise.all([
    api("/products"),
    api("/orders"),
    api("/inventory/ingredients"),
    api("/inventory/recipes"),
    api("/inventory/movements"),
    api("/finance/revenue"),
    api("/finance/employees"),
    api("/finance/commissions"),
    api("/finance/settings"),
    api("/storefront/public"),
    api("/ai/status")
  ]);
  state.products = products || [];
  state.orders = orders || [];
  state.ingredients = ingredients || [];
  state.recipes = recipes || [];
  state.movements = movements || [];
  state.revenue = revenue || { summary: { total: 0, transaction_count: 0 }, transactions: [], by_product: [] };
  state.employees = employees || [];
  state.commissions = commissions || [];
  state.financeSettings = financeSettings || { net_revenue_percentage: 100 };
  state.aiStatus = aiStatus || state.aiStatus;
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
  const remaining = Number(product.remaining_quota);
  const quotaDate = product.quota_delivery_date
    ? new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short" })
      .format(new Date(`${product.quota_delivery_date}T00:00:00`))
    : "";
  const quota = Number.isFinite(remaining)
    ? `<span class="product-quota${remaining === 0 ? " sold-out" : ""}">${remaining > 0 ? `Sisa kuota ${quotaDate}: ${remaining}` : `Kuota ${quotaDate} penuh`}</span>`
    : '<span class="product-quota quota-unavailable">Kuota dicek saat pemesanan</span>';
  return `<article class="store-product">${art}<div class="product-info"><div class="product-title-row"><h3>${escapeHtml(product.name)}</h3><strong class="product-price">${currency(product.selling_price)}</strong></div>${description}${quota}</div></article>`;
}

function getNextDeliveryDate() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  do {
    date.setDate(date.getDate() + 1);
  } while (![2, 5].includes(date.getDay()));
  return date;
}

function localDateValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function longDateLabel(date) {
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(date);
}

function storeMenuSkeleton() {
  return `<div class="store-menu-skeleton" aria-label="Memuat menu">${Array.from({ length: 3 }, () => "<span></span>").join("")}</div>`;
}

async function loadStoreMenu() {
  const container = $("#store-menu-products");
  if (!container) return;
  container.innerHTML = storeMenuSkeleton();
  const nextBatchDate = getNextDeliveryDate();
  const batchDateLabel = longDateLabel(nextBatchDate);
  const batchDate = localDateValue(nextBatchDate);
  const batchLabel = $("#next-batch-date");
  const batchStatus = $("#next-batch-status");
  if (batchLabel) batchLabel.textContent = `Batch terdekat: ${batchDateLabel}`;
  if (batchStatus) batchStatus.textContent = `Kuota ${batchDateLabel} sedang dicek`;

  try {
    const [products, storefront] = await Promise.all([
      api("/products/public"),
      api("/storefront/public")
    ]);
    state.heroImageUrl = storefront?.hero_image_url || "";
    applyHeroImage(state.heroImageUrl);
    let availability = null;
    try {
      availability = await api(`/products/public/availability?delivery_date=${encodeURIComponent(batchDate)}`);
    } catch (error) {
      if (batchStatus) batchStatus.textContent = "Kuota diperiksa saat pesanan dikirim";
      showToast(error.message, true);
    }

    const remainingById = new Map((availability?.products || []).map((product) => [
      Number(product.id),
      Number(product.remaining_quota)
    ]));
    const displayProducts = products.map((product) => ({
      ...product,
      remaining_quota: remainingById.get(Number(product.id)),
      quota_delivery_date: availability?.delivery_date || ""
    }));
    const hasOpenQuota = displayProducts.some((product) => Number(product.remaining_quota) > 0);
    if (batchStatus) {
      batchStatus.classList.toggle("batch-status-full", Boolean(availability) && !hasOpenQuota && displayProducts.length > 0);
      batchStatus.textContent = !displayProducts.length
        ? "Menu akan tersedia kembali"
        : availability
          ? hasOpenQuota ? `Kuota ${batchDateLabel} masih tersedia` : `Kuota ${batchDateLabel} telah penuh`
          : "Kuota diperiksa saat pesanan dikirim";
    }
    container.innerHTML = displayProducts.length
      ? displayProducts.map(storeMenuCard).join("")
      : `<div class="menu-state menu-state-empty">
          <span class="menu-state-icon" aria-hidden="true">♡</span>
          <h3>Menu sedang disiapkan</h3>
          <p>Belum ada menu yang tersedia saat ini. Hubungi kami untuk informasi produk dan jadwal berikutnya.</p>
          <a class="store-button store-whatsapp" href="https://api.whatsapp.com/send/?phone=628131451393&amp;text&amp;type=phone_number&amp;app_absent=0" target="_blank" rel="noopener noreferrer">Tanya lewat WhatsApp <span>↗</span></a>
        </div>`;
  } catch (error) {
    applyHeroImage("");
    container.innerHTML = `<div class="menu-state menu-state-error">
        <span class="menu-state-icon" aria-hidden="true">!</span>
        <h3>Menu gagal dimuat</h3>
        <p>${escapeHtml(error.message || "Terjadi kendala saat memuat menu.")} Silakan coba lagi atau hubungi kami.</p>
        <div class="menu-state-actions">
          <button class="store-button menu-retry-button" type="button" data-retry-store-menu>Coba lagi</button>
          <a class="store-button store-whatsapp" href="https://api.whatsapp.com/send/?phone=628131451393&amp;text&amp;type=phone_number&amp;app_absent=0" target="_blank" rel="noopener noreferrer">WhatsApp <span>↗</span></a>
        </div>
      </div>`;
    if (batchStatus) batchStatus.textContent = "Jadwal batch belum dapat dimuat";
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

function localDateValue(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function dashboardDateLabel(value) {
  return value
    ? new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short" })
      .format(new Date(`${value}T00:00:00`))
    : "—";
}

function dashboardMonthRange() {
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const end = localDateValue(now);
  const month = new Intl.DateTimeFormat("id-ID", { month: "short" }).format(now);
  return { start, end, label: `1–${now.getDate()} ${month}` };
}

function dashboardOrderList(orders, showTotal = true) {
  if (!orders.length) {
    return '<div class="dashboard-empty-orders">Belum ada pesanan untuk ditampilkan.</div>';
  }
  return orders.slice(0, 5).map((order) => `
    <div class="dashboard-order-row">
      <strong>${escapeHtml(order.customer_name)}</strong>
      <span>${dashboardDateLabel(order.delivery_date)}</span>
      ${showTotal ? `<span>${currency(order.total_price)}</span>` : ""}
      ${statusPill(order.status)}
    </div>`).join("");
}

function dashboardStockWarnings(items) {
  if (!items.length) {
    return '<div class="stock-warning-empty">Semua stok bahan berada di atas batas minimum.</div>';
  }
  return items.slice(0, 4).map((item) => {
    const stock = Number(item.stock);
    const minimum = Number(item.minimum_stock);
    return `<div class="stock-warning-row">
      <span><strong>${escapeHtml(item.name)}</strong><small>${stock.toLocaleString("id-ID")} ${escapeHtml(item.unit)} (min ${minimum.toLocaleString("id-ID")} ${escapeHtml(item.unit)})</small></span>
      <span class="stock-warning-badge ${stock <= 0 ? "empty" : ""}">${stock <= 0 ? "Habis" : "Restok"}</span>
    </div>`;
  }).join("");
}

function automaticDashboardRecommendations(pending, lowStock) {
  const recommendations = lowStock.slice(0, 3).map((item) =>
    `Segera restok ${item.name} (${Number(item.stock).toLocaleString("id-ID")} ${item.unit}) sebelum batch berikutnya.`
  );
  if (pending) recommendations.push(`Verifikasi ${pending} pesanan berstatus Pending.`);
  if (!recommendations.length) recommendations.push("Stok bahan aman dan tidak ada pesanan Pending yang perlu diverifikasi.");
  return recommendations;
}

function dashboardForecastLoadingMarkup() {
  return `<div class="forecast-loading" aria-label="Memuat prediksi">
    <span></span><span></span><span></span><span></span>
    <div><i></i><i></i></div>
  </div>`;
}

function renderDashboard() {
  const pending = state.orders.filter((order) => order.status === "pending").length;
  const lowStock = state.ingredients.filter((item) => Number(item.stock) <= Number(item.minimum_stock));
  const activeProducts = state.products.filter((item) => item.status === "ACTIVE").length;
  const period = dashboardMonthRange();
  const monthOrders = state.orders.filter((order) =>
    order.order_date >= period.start && order.order_date <= period.end
  );
  const monthRevenue = state.revenue.transactions
    .filter((transaction) => transaction.sale_date >= period.start && transaction.sale_date <= period.end)
    .reduce((total, transaction) => total + Number(transaction.total_revenue || 0), 0);
  const newOrders = [...state.orders].sort((a, b) => b.id - a.id);
  const nextDates = scheduledDates();
  const safeStock = state.ingredients.length - lowStock.length;
  const recommendations = automaticDashboardRecommendations(pending, lowStock);
  const insightDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date());
  const owner = isOwner();
  const bookedNext = state.orders.reduce((total, order) => {
    if (order.delivery_date !== nextDates[0] || !["confirmed", "completed"].includes(order.status)) return total;
    return total + (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  }, 0);
  const totalQuota = state.products.filter((item) => item.status === "ACTIVE")
    .reduce((sum, item) => sum + Number(item.quota_limit || 0), 0);
  const lowStockFoot = `${lowStock.filter((item) => Number(item.stock) <= 0).length} habis, ${lowStock.filter((item) => Number(item.stock) > 0).length} perlu restok`;
  const forecastProvider = state.aiStatus?.ml ? "ML eksternal" : "regresi lokal";
  const insightProvider = state.aiStatus?.genai_provider || (state.aiStatus?.genai ? "GenAI" : "aturan lokal");
  const aiStatusLabel = `Prediksi: ${forecastProvider} · Insight: ${insightProvider}`;
  const ownerMetrics = `
      <article class="metric-card"><div class="metric-head">Omzet ${period.label}</div><div class="metric-value">${currency(monthRevenue)}</div><div class="metric-foot">Batch ${period.label}</div></article>
      <article class="metric-card"><div class="metric-head">Jumlah Pesanan</div><div class="metric-value">${monthOrders.length}</div><div class="metric-foot">${dashboardDateLabel(nextDates[0])} &amp; ${dashboardDateLabel(nextDates[1])}</div></article>
      <article class="metric-card"><div class="metric-head">Produk Aktif</div><div class="metric-value">${activeProducts}</div><div class="metric-foot">Tampil di etalase</div></article>
      <article class="metric-card metric-warning"><div class="metric-head">Stok Perlu Dicek</div><div class="metric-value">${lowStock.length}</div><div class="metric-foot">${lowStockFoot}</div></article>`;
  const adminMetrics = `
      <article class="metric-card"><div class="metric-head">Pesanan Menunggu</div><div class="metric-value">${pending}</div><div class="metric-foot">Perlu dikonfirmasi</div></article>
      <article class="metric-card"><div class="metric-head">Pengiriman Terdekat</div><div class="metric-value metric-value-date">${dashboardDateLabel(nextDates[0])}</div><div class="metric-foot">Batch berikutnya</div></article>
      <article class="metric-card"><div class="metric-head">Kuota Terpakai</div><div class="metric-value">${bookedNext}</div><div class="metric-foot">dari ${totalQuota} slot · ${dashboardDateLabel(nextDates[0])}</div></article>
      <article class="metric-card metric-warning"><div class="metric-head">Stok Perlu Dicek</div><div class="metric-value">${lowStock.length}</div><div class="metric-foot">${lowStockFoot}</div></article>`;
  return `
    <div class="metrics-grid">${owner ? ownerMetrics : adminMetrics}
    </div>
    <div class="dashboard-grid">
      <section class="panel dashboard-orders-panel${owner ? "" : " admin-orders"}">
        <div class="dashboard-panel-header"><h2>Pesanan Terbaru</h2><button class="text-button" data-go="orders">Lihat Semua</button></div>
        <div class="dashboard-order-columns"><span>Pelanggan</span><span>Tanggal Kirim</span>${owner ? "<span>Total</span>" : ""}<span>Status</span></div>
        <div class="dashboard-order-list">${dashboardOrderList(newOrders, owner)}</div>
      </section>
      <div class="dashboard-stock-column">
        <section class="panel dashboard-stock-summary">
          <div class="dashboard-panel-header"><h2>Ringkasan Stok</h2><span class="stock-safe-label">${safeStock} Aman</span></div>
          <div class="stock-summary-grid">
            <div><strong>${state.ingredients.length}</strong><span>Total Bahan</span></div>
            <div class="safe"><strong>${safeStock}</strong><span>Aman</span></div>
            <div class="low"><strong>${lowStock.length}</strong><span>Perlu Cek</span></div>
          </div>
        </section>
        <section class="panel dashboard-stock-warnings">
          <div class="dashboard-panel-header"><h2>Peringatan Stok</h2><button class="text-button" data-go="inventory">Kelola Stok</button></div>
          <div class="stock-warning-list">${dashboardStockWarnings(lowStock)}</div>
        </section>
      </div>
    </div>
    <section class="panel dashboard-insights-panel">
      <div class="dashboard-insights-header">
        <div><h2>Insight &amp; Prediksi</h2><p>Rekomendasi harian dapur dan proyeksi kebutuhan batch pengiriman.</p><span class="ai-config-status${state.aiStatus?.ml || state.aiStatus?.genai ? " connected" : ""}">${escapeHtml(aiStatusLabel)}</span></div>
        <div class="dashboard-insights-actions">
          <button id="generate-insights" class="button-primary" type="button">✧ Buat Ringkasan Operasional</button>
          <button id="generate-forecast" class="button-outline" type="button">↗ Prediksi Pengiriman</button>
        </div>
      </div>
      <div class="dashboard-insights-grid">
        <section class="dashboard-insight-card">
          <div class="dashboard-insight-meta"><span id="insight-source">Dibuat otomatis berdasarkan aturan</span><time>${insightDate}</time></div>
          <div id="ai-results" class="dashboard-insight-results"><ul>${recommendations.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>
          <p id="insight-success" class="dashboard-notice success hidden" role="status">✓ Ringkasan diperbarui</p>
          <p id="insight-warning" class="dashboard-notice warning hidden" role="status"></p>
          <p id="insight-error" class="dashboard-notice error hidden" role="alert"></p>
        </section>
        <section class="dashboard-forecast-card">
          <div class="forecast-heading"><h3>Permintaan Mingguan (Unit)</h3><span>Baseline tren linear (statistik)</span></div>
          <div id="forecast-chart">${state.dashboardForecastMarkup || dashboardForecastLoadingMarkup()}</div>
        </section>
      </div>
      <section class="dashboard-insight-history" aria-labelledby="insight-history-title">
        <div class="dashboard-insight-history-heading">
          <h3 id="insight-history-title">Riwayat Ringkasan Operasional</h3>
          <span id="insight-history-count">${state.insightHistoryTotal} ringkasan</span>
        </div>
        <div id="insight-history-list">${dashboardInsightHistoryMarkup()}</div>
      </section>
    </section>`;
}

function dashboardInsightHistoryMarkup() {
  const entries = state.insightHistory.map((item) => `
    <details class="insight-history-item">
      <summary>
        <span>${escapeHtml(insightTimestamp(item.generated_at))}</span>
        <span class="insight-history-source${item.source === "ai" ? " ai" : ""}">${item.source === "ai" ? "AI" : "Aturan lokal"}</span>
      </summary>
      <div class="insight-history-content">
        <p>${escapeHtml(item.summary)}</p>
        ${item.recommendations.length
          ? `<ul>${item.recommendations.map((recommendation) => `<li>${escapeHtml(recommendation)}</li>`).join("")}</ul>`
          : ""}
      </div>
    </details>`).join("");
  const empty = state.insightHistoryError
    ? `<p class="insight-history-message error">${escapeHtml(state.insightHistoryError)}</p><button class="text-button" type="button" data-retry-insight-history>Coba lagi</button>`
    : state.insightHistoryLoading && !state.insightHistory.length
      ? '<p class="insight-history-message">Memuat riwayat ringkasan…</p>'
      : !state.insightHistory.length
        ? '<p class="insight-history-message">Belum ada ringkasan yang tersimpan.</p>'
        : "";
  const loadMore = state.insightHistoryHasMore
    ? `<button class="button-outline insight-history-more" type="button" data-load-more-insight-history${state.insightHistoryLoading ? " disabled" : ""}>${state.insightHistoryLoading ? "Memuat…" : "Muat ringkasan sebelumnya"}</button>`
    : "";
  return `${empty}${entries}${loadMore}`;
}

function insightTimestamp(value) {
  const normalized = value.includes("T")
    ? (value.endsWith("Z") ? value : `${value}Z`)
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function renderDashboardInsightHistory() {
  const container = $("#insight-history-list");
  if (!container) return;
  container.innerHTML = dashboardInsightHistoryMarkup();
  $("#insight-history-count").textContent = `${state.insightHistoryTotal} ringkasan`;
}

async function loadDashboardInsightHistory(append = false) {
  if (state.insightHistoryLoading) {
    if (!append) state.insightHistoryRefreshPending = true;
    return;
  }
  const offset = append ? state.insightHistoryOffset : 0;
  state.insightHistoryLoading = true;
  state.insightHistoryError = "";
  renderDashboardInsightHistory();
  try {
    const history = await api(`/ai/insights/history?limit=10&offset=${offset}`);
    state.insightHistory = append
      ? [...state.insightHistory, ...history.items]
      : history.items;
    state.insightHistoryTotal = history.pagination.total;
    state.insightHistoryOffset = offset + history.items.length;
    state.insightHistoryHasMore = history.pagination.has_more;
  } catch (error) {
    state.insightHistoryError = error.message || "Riwayat ringkasan gagal dimuat.";
  } finally {
    state.insightHistoryLoading = false;
    renderDashboardInsightHistory();
    if (state.insightHistoryRefreshPending) {
      state.insightHistoryRefreshPending = false;
      await loadDashboardInsightHistory();
    }
  }
}

function dashboardHistoryBatches() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 84);
  const cutoffValue = localDateValue(cutoff);
  const todayValue = localDateValue(new Date());
  const totals = new Map();
  state.orders.forEach((order) => {
    if (!["confirmed", "completed"].includes(order.status) ||
        order.delivery_date < cutoffValue || order.delivery_date >= todayValue) return;
    const quantity = (order.items || []).reduce((total, item) => total + Number(item.quantity || 0), 0);
    if (quantity) totals.set(order.delivery_date, (totals.get(order.delivery_date) || 0) + quantity);
  });
  return [...totals.entries()]
    .map(([date, quantity]) => ({ date, quantity }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

function forecastStateMarkup(title, message, type = "empty") {
  const icon = type === "error" ? "!" : "⌁";
  return `<div class="forecast-state ${type}">
    <span class="forecast-state-icon" aria-hidden="true">${icon}</span>
    <strong>${escapeHtml(title)}</strong>
    <p>${escapeHtml(message)}</p>
    ${type === "error" ? '<button id="retry-forecast" type="button">↻ Coba Lagi</button>' : ""}
  </div>`;
}

function forecastChartMarkup(history, forecasts, source) {
  const points = [...history, ...forecasts];
  const values = points.map((point) => Math.max(0, Number(point.quantity) || 0));
  const maxValue = Math.max(10, Math.ceil(Math.max(...values) / 10) * 10);
  const x = [62, 151, 240, 329, 418];
  const y = values.map((value) => 126 - (value / maxValue) * 88);
  const historyLine = history.map((_point, index) => `${x[index]},${y[index].toFixed(1)}`).join(" ");
  const forecastLine = [2, 3, 4].map((index) => `${x[index]},${y[index].toFixed(1)}`).join(" ");
  const grid = [0, 0.5, 1].map((ratio) => {
    const gridY = 126 - ratio * 88;
    const label = Math.round(maxValue * ratio);
    return `<line x1="42" y1="${gridY}" x2="438" y2="${gridY}" class="forecast-grid-line" />
      <text x="31" y="${gridY + 3}" class="forecast-axis-label" text-anchor="end">${label}</text>`;
  }).join("");
  const historyDots = history.map((point, index) =>
    `<circle cx="${x[index]}" cy="${y[index].toFixed(1)}" r="3.5" class="forecast-history-dot"><title>${escapeHtml(dashboardDateLabel(point.date))}: ${point.quantity} unit</title></circle>`
  ).join("");
  const forecastDots = forecasts.map((point, index) => {
    const position = index + history.length;
    return `<circle cx="${x[position]}" cy="${y[position].toFixed(1)}" r="4" class="forecast-prediction-dot"><title>${escapeHtml(dashboardDateLabel(point.date))}: ${point.quantity} unit diprediksi</title></circle>`;
  }).join("");
  const labels = points.map((point, index) =>
    `<text x="${x[index]}" y="149" class="forecast-date-label${index >= history.length ? " predicted" : ""}" text-anchor="middle">${escapeHtml(dashboardDateLabel(point.date))}</text>`
  ).join("");
  const sourceLabel = source === "ai" ? "Prediksi AI" : "Baseline tren linear (statistik)";
  return `<div class="forecast-chart-wrap">
    <span class="forecast-source">${sourceLabel}</span>
    <svg class="forecast-chart" viewBox="0 0 460 170" role="img" aria-label="Grafik permintaan historis dan prediksi per batch">
      ${grid}
      <polyline points="${historyLine}" class="forecast-history-line" />
      <polyline points="${forecastLine}" class="forecast-prediction-line" />
      ${historyDots}${forecastDots}${labels}
    </svg>
    <div class="forecast-legend"><span>Historis</span><span>Prediksi</span></div>
  </div>`;
}

async function loadDashboardForecast() {
  const chart = $("#forecast-chart");
  if (!chart || state.dashboardForecastLoading) return;
  state.dashboardForecastLoading = true;
  chart.innerHTML = dashboardForecastLoadingMarkup();
  const button = $("#generate-forecast");
  SystemStatus.setButtonBusy(button, true, { label: "Menghitung prediksi…" });

  let markup;
  try {
    const history = dashboardHistoryBatches();
    if (!history.length) {
      markup = forecastStateMarkup(
        "Belum ada data penjualan",
        "Grafik permintaan mingguan akan tampil otomatis setelah ada pesanan yang selesai diproses."
      );
    } else if (history.length < 3) {
      const [first, second] = scheduledDates();
      markup = forecastStateMarkup(
        "Belum cukup data historis",
        `Prediksi pengiriman untuk ${dashboardDateLabel(first)} dan ${dashboardDateLabel(second)} membutuhkan minimal 3 batch pengiriman sebelumnya.`
      );
    } else {
      const dates = scheduledDates();
      const forecasts = await Promise.all(dates.map((deliveryDate) =>
        api("/ai/predictions", {
          method: "POST",
          body: JSON.stringify({ delivery_date: deliveryDate })
        })
      ));
      if (forecasts.some((forecast) => !Array.isArray(forecast.predictions))) {
        throw new Error("Layanan prediksi mengembalikan data yang tidak valid.");
      }
      if (forecasts.some((forecast) => forecast.history_available === false)) {
        const [first, second] = dates;
        markup = forecastStateMarkup(
          "Belum cukup data historis",
          `Prediksi pengiriman untuk ${dashboardDateLabel(first)} dan ${dashboardDateLabel(second)} membutuhkan minimal 3 batch pengiriman sebelumnya.`
        );
      } else {
        const actual = history.slice(-3);
        const predicted = forecasts.map((forecast, index) => ({
          date: dates[index],
          quantity: forecast.predictions.reduce((total, item) =>
            total + Math.max(0, Number(item.predicted_quantity) || 0), 0)
        }));
        markup = forecastChartMarkup(actual, predicted, forecasts[0].source);
      }
    }
  } catch (error) {
    markup = forecastStateMarkup(
      "Gagal memuat data",
      "Tidak dapat mengambil data prediksi. Periksa koneksi Anda lalu coba lagi.",
      "error"
    );
    showToast(error.message, true);
  } finally {
    state.dashboardForecastLoading = false;
    SystemStatus.setButtonBusy(button, false);
    state.dashboardForecastMarkup = markup;
    if (chart.isConnected) chart.innerHTML = markup;
    const retryButton = chart.querySelector("#retry-forecast");
    if (retryButton) retryButton.addEventListener("click", loadDashboardForecast);
  }
}

async function loadDashboardInsights() {
  const result = $("#ai-results");
  if (!result || state.dashboardInsightsLoading) return;
  state.dashboardInsightsLoading = true;
  result.innerHTML = '<div class="insight-loading"><span></span><span></span><span></span></div>';
  ["insight-success", "insight-warning", "insight-error"].forEach((id) => $(`#${id}`).classList.add("hidden"));
  const button = $("#generate-insights");
  SystemStatus.setButtonBusy(button, true, { label: "Menyusun ringkasan…" });
  try {
    const savedToday = await api("/ai/insights/today");
    const reusedToday = Boolean(savedToday);
    const insight = savedToday || await api("/ai/insights", {
      method: "POST",
      body: JSON.stringify({})
    });
    const recommendations = Array.isArray(insight.recommendations) ? insight.recommendations : [];
    if (!insight.summary && !recommendations.length) throw new Error("Ringkasan operasional tidak berisi rekomendasi.");
    result.innerHTML = `${insight.summary ? `<p>${escapeHtml(insight.summary)}</p>` : ""}<ul>${recommendations.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
    $("#insight-source").textContent = insight.source === "ai" ? "Dihasilkan oleh AI" : "Dibuat otomatis berdasarkan aturan";
    if (reusedToday) {
      $("#insight-success").textContent = "Ringkasan hari ini sudah dibuat; menampilkan hasil tersimpan.";
      $("#insight-success").classList.remove("hidden");
    }
    if (insight.source === "fallback") {
      $("#insight-warning").textContent = "AI tidak tersedia. Rekomendasi ini dibuat dari aturan operasional dan data lokal.";
      $("#insight-warning").classList.remove("hidden");
    } else if (!reusedToday) {
      $("#insight-success").classList.remove("hidden");
    }
    await loadDashboardInsightHistory();
  } catch (error) {
    result.textContent = "Ringkasan belum dapat dimuat.";
    $("#insight-error").textContent = error.message || "Terjadi kesalahan saat memuat ringkasan.";
    $("#insight-error").classList.remove("hidden");
  } finally {
    state.dashboardInsightsLoading = false;
    SystemStatus.setButtonBusy(button, false);
  }
}

function productOptions(selected = "") {
  const active = state.products.filter((product) => product.status === "ACTIVE");
  if (!active.length) return `<option value="">Tambahkan produk terlebih dahulu</option>`;
  return active.map((product) => `<option value="${product.id}" ${String(product.id) === String(selected) ? "selected" : ""}>${escapeHtml(product.name)} · ${currency(product.selling_price)}</option>`).join("");
}

function lineItemHtml(productId = "", quantity = 1) {
  const product = state.products.find((item) => String(item.id) === String(productId));
  const subtotal = product ? Number(product.selling_price) * Number(quantity) : 0;
  return `<div class="line-item"><select class="line-product" required>${productOptions(productId)}</select>
    <input class="line-quantity" type="number" min="1" max="10000" value="${quantity}" required aria-label="Jumlah produk">
    <strong class="line-item-total">${currency(subtotal)}</strong>
    <button class="remove-line" type="button" aria-label="Hapus produk">×</button></div>`;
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

function updateOrderFormPreview() {
  const input = $("#delivery-date-input");
  if (!input) return;
  const date = input.value;
  const quota = $(".order-quota-panel");
  if (quota && date) quota.outerHTML = quotaSummary(date);
  $$("[data-schedule-date]").forEach((button) =>
    button.classList.toggle("selected", button.dataset.scheduleDate === date)
  );
  let total = 0;
  let count = 0;
  $$(".line-item", $("#line-items")).forEach((row) => {
    const productId = Number($(".line-product", row).value);
    const quantity = Number($(".line-quantity", row).value) || 0;
    const product = state.products.find((item) => Number(item.id) === productId);
    const subtotal = product ? Number(product.selling_price) * quantity : 0;
    total += subtotal;
    count += quantity;
    $(".line-item-total", row).textContent = currency(subtotal);
  });
  $("#order-item-count").textContent = `${count} item`;
  $("#order-subtotal").textContent = currency(total);
  $("#order-total").textContent = currency(total);
}

function renderOrders() {
  if (state.orderView === "form") return renderOrderForm();
  if (state.orderView === "detail") return renderOrderDetail();
  return renderOrderList();
}

function orderNumber(orderId) {
  return `#TW-${String(orderId).padStart(4, "0")}`;
}

function orderDateTimeLabel(value) {
  if (!value) return "—";
  const parsed = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  if (Number.isNaN(parsed.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta"
  }).format(parsed);
}

function filteredOrders() {
  const query = state.orderSearch.trim().toLocaleLowerCase("id-ID").replace(/^#/, "");
  const todayValue = today();
  const dates = state.orderDateFilter === "next"
    ? scheduledDates()
    : state.orderDateFilter === "week"
      ? (() => {
        const datesInWeek = [];
        for (let offset = 0; offset < 7; offset++) {
          const date = new Date(`${todayValue}T00:00:00Z`);
          date.setUTCDate(date.getUTCDate() + offset);
          datesInWeek.push(date.toISOString().slice(0, 10));
        }
        return datesInWeek;
      })()
      : state.orderDateFilter === "all" ? null : [state.orderDateFilter];
  return [...state.orders]
    .filter((order) => !state.orderStatusFilter || order.status === state.orderStatusFilter)
    .filter((order) => !dates || dates.includes(order.delivery_date))
    .filter((order) => !query || [
      order.id, `tw-${String(order.id).padStart(4, "0")}`, order.customer_name, order.customer_phone
    ].some((value) => String(value || "").toLocaleLowerCase("id-ID").includes(query)))
    .sort((left, right) => right.id - left.id);
}

function orderStatusTabs() {
  const tabs = [
    ["", "Semua"], ["pending", "Pending"], ["confirmed", "Dikonfirmasi"],
    ["completed", "Selesai"], ["cancelled", "Dibatalkan"]
  ];
  return tabs.map(([value, label]) => {
    const count = value ? state.orders.filter((order) => order.status === value).length : state.orders.length;
    return `<button type="button" class="order-status-tab${state.orderStatusFilter === value ? " active" : ""}" data-order-filter="${value}">
      ${label}${value === state.orderStatusFilter ? `<span>${count}</span>` : ""}
    </button>`;
  }).join("");
}

function orderTableRows(orders) {
  return orders.map((order) => {
    const itemText = (order.items || []).map((item) =>
      `${escapeHtml(item.product_name)} × ${Number(item.quantity)}`
    ).join(", ");
    const actions = [
      `<button class="order-action-button" data-order-detail="${order.id}">Detail</button>`,
      order.payment_proof_filename
        ? `<button class="order-action-button" data-payment-proof="${order.id}">Bukti Bayar</button>`
        : "",
      order.status === "pending"
        ? `<button class="order-action-button primary" data-order-status="${order.id}" data-next-status="confirmed">Konfirmasi</button>`
        : order.status === "confirmed"
          ? `<button class="order-action-button success" data-order-status="${order.id}" data-next-status="completed">Tandai Selesai</button>`
          : "",
      ["pending", "confirmed"].includes(order.status)
        ? `<button class="order-action-button" data-edit-order="${order.id}">Ubah</button>
           <button class="order-action-button danger" data-order-status="${order.id}" data-next-status="cancelled">Batalkan</button>`
        : ""
    ].filter(Boolean).join("");
    return `<tr>
      <td><button class="order-customer-link" type="button" data-order-detail="${order.id}">${escapeHtml(order.customer_name)}</button><small>${orderNumber(order.id)}</small></td>
      <td>${dateLabel(order.order_date)}</td>
      <td><strong>${dateLabel(order.delivery_date)}</strong><small>${escapeHtml(order.delivery_method)}</small></td>
      <td>${escapeHtml(order.delivery_method)}</td>
      <td class="order-total-cell">${currency(order.total_price)}</td>
      <td><div class="order-status-cell">${statusPill(order.status)}${order.inventory_status === "INSUFFICIENT" ? '<span class="status status-shortage">Stok kurang</span>' : ""}</div></td>
      <td><small class="order-item-summary">${itemText || "—"}</small></td>
      <td><div class="order-row-actions">${actions}</div></td>
    </tr>`;
  }).join("");
}

function orderListContent() {
  if (state.orderListLoading) {
    return `<div class="order-list-skeleton" aria-label="Memuat daftar pesanan"><span></span><span></span><span></span><span></span><span></span></div>`;
  }
  if (state.orderListError) {
    return `<div class="order-list-message error" role="alert"><span>!</span><strong>Gagal memuat daftar pesanan</strong><p>${escapeHtml(state.orderListError)}</p><button class="button-primary" type="button" data-retry-orders>↻ Coba Lagi</button></div>`;
  }
  const orders = filteredOrders();
  if (!state.orders.length) {
    return `<div class="order-list-message empty"><span>▤</span><strong>Belum ada pesanan</strong><p>Pesanan baru dari etalase atau input manual akan muncul di sini.</p><button class="button-primary" type="button" data-new-order>＋ Tambah Pesanan</button></div>`;
  }
  if (!orders.length) {
    return `<div class="order-list-message empty"><span>⌕</span><strong>Tidak ada hasil</strong><p>Tidak ada pesanan yang cocok dengan kata kunci atau filter tanggal ini.</p><button class="button-outline" type="button" data-clear-order-filters>Reset Filter</button></div>`;
  }
  const pageSize = 5;
  const pageCount = Math.ceil(orders.length / pageSize);
  const page = Math.min(state.orderPage, pageCount);
  const start = (page - 1) * pageSize;
  const visible = orders.slice(start, start + pageSize);
  return `<div class="order-table-scroll"><table class="orders-data-table">
    <thead><tr><th>Pelanggan</th><th>Tanggal Pesan</th><th>Tanggal Kirim</th><th>Metode</th><th>Total</th><th>Status</th><th>Item</th><th>Aksi</th></tr></thead>
    <tbody>${orderTableRows(visible)}</tbody>
  </table></div>
  <footer class="order-pagination"><small>Menampilkan ${start + 1}–${Math.min(start + pageSize, orders.length)} dari ${orders.length} pesanan</small>
    <div><button type="button" data-order-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Sebelumnya</button>
    ${Array.from({ length: pageCount }, (_value, index) => `<button type="button" class="${index + 1 === page ? "active" : ""}" data-order-page="${index + 1}">${index + 1}</button>`).join("")}
    <button type="button" data-order-page="${page + 1}" ${page >= pageCount ? "disabled" : ""}>Berikutnya</button></div>
  </footer>`;
}

function updateOrderListResult() {
  const result = $("#order-list-result");
  if (result) result.innerHTML = orderListContent();
}

function renderOrderList() {
  const [first, second] = scheduledDates();
  return `<section class="order-filter-panel">
      <nav class="order-status-tabs" aria-label="Filter status pesanan">${orderStatusTabs()}</nav>
      <div class="order-filter-controls">
        <label class="order-search"><span aria-hidden="true">⌕</span><input id="order-search" type="search" value="${escapeHtml(state.orderSearch)}" placeholder="Cari nomor pesanan atau nama pelanggan..." aria-label="Cari pesanan"></label>
        <select id="order-date-filter" aria-label="Filter tanggal kirim">
          <option value="all" ${state.orderDateFilter === "all" ? "selected" : ""}>Tanggal Kirim: Semua</option>
          <option value="next" ${state.orderDateFilter === "next" ? "selected" : ""}>Batch berikutnya (${dateLabel(first)}, ${dateLabel(second)})</option>
          <option value="week" ${state.orderDateFilter === "week" ? "selected" : ""}>7 hari ke depan</option>
          ${state.orderDateFilter !== "all" && !["next", "week"].includes(state.orderDateFilter) ? `<option value="${escapeHtml(state.orderDateFilter)}" selected>${dateLabel(state.orderDateFilter)}</option>` : ""}
        </select>
        <button class="button-primary" type="button" data-new-order>＋ Tambah Pesanan</button>
      </div>
    </section>
    <section class="order-list-panel" id="order-list-result">${orderListContent()}</section>
    ${renderOrderActionModal()}`;
}

function quotaSummary(date) {
  const products = state.products.filter((product) => product.status === "ACTIVE");
  const isRoutineDate = scheduledDates().includes(date);
  const rows = products.map((product) => {
    const booked = state.orders.reduce((total, order) => {
      if (order.delivery_date !== date || !["confirmed", "completed"].includes(order.status) ||
          Number(order.id) === Number(state.editingOrderId)) return total;
      return total + (order.items || []).reduce((sum, item) =>
        sum + (Number(item.product_id) === Number(product.id) ? Number(item.quantity) : 0), 0);
    }, 0);
    const limit = Number(product.quota_limit);
    const percent = limit ? Math.min(100, Math.round(booked / limit * 100)) : 0;
    const unit = String(product.category).toLocaleLowerCase("id-ID").includes("roti") ? "box" : "pcs";
    return `<div class="quota-product-card"><div><strong>${escapeHtml(product.name)}</strong><span>${booked}/${limit} terpakai</span></div>
      <div class="quota-progress"><i class="${percent >= 80 ? "near-full" : ""}" style="width:${percent}%"></i></div>
      <small>Sisa kuota: ${Math.max(0, limit - booked)} ${unit}</small></div>`;
  }).join("");
  return `<aside class="order-quota-panel"><header><div><h2>Kuota Tanggal Kirim</h2><p>${dateLabel(date)}</p></div><span class="quota-type-badge">${isRoutineDate ? "Rutin" : "Kustom"}</span></header>
    ${rows || '<p class="muted">Belum ada produk aktif.</p>'}
    <p class="quota-note">ⓘ Kuota dihitung dari pesanan yang sudah dikonfirmasi.</p></aside>`;
}

function renderOrderForm() {
  const order = state.orders.find((item) => Number(item.id) === Number(state.editingOrderId));
  const [firstSchedule, secondSchedule] = scheduledDates();
  const deliveryDate = order?.delivery_date || firstSchedule;
  const methodOptions = [...new Set([
    "Kurir Internal", "GoSend Instant", "GrabExpress", "Ambil di Dapur",
    "Kurir instan", "Same day", "Paxel", "Pick up", ...(order?.delivery_method ? [order.delivery_method] : [])
  ])];
  return `<div class="order-form-layout"><div class="order-form-main">
      <section class="order-form-card">
        <h2>Data Pelanggan &amp; Jadwal</h2>
        <form id="order-form" novalidate>
          <div class="order-customer-fields">
            <label>Nama Pelanggan<input name="customer_name" value="${escapeHtml(order?.customer_name || "")}" placeholder="Contoh: Nadia Larasati" required></label>
            <label>Tanggal Pesan<input name="order_date" type="date" value="${escapeHtml(order?.order_date || today())}" required></label>
            <label class="wide">Nomor WhatsApp<input name="customer_phone" value="${escapeHtml(order?.customer_phone || "")}" type="tel" placeholder="08xx-xxxx-xxxx"></label>
            <label class="wide">Tanggal Pengiriman
              <span class="order-schedule-choices">
                <button type="button" data-schedule-date="${firstSchedule}" class="${deliveryDate === firstSchedule ? "selected" : ""}">${dateLabel(firstSchedule)}</button>
                <button type="button" data-schedule-date="${secondSchedule}" class="${deliveryDate === secondSchedule ? "selected" : ""}">${dateLabel(secondSchedule)}</button>
                <span class="custom-date-field">▦ <input id="delivery-date-input" name="delivery_date" type="date" value="${escapeHtml(deliveryDate)}" required aria-label="Tanggal pengiriman khusus"></span>
              </span>
            </label>
            <label>Metode Pengiriman<select name="delivery_method" required>${methodOptions.map((method) =>
              `<option value="${escapeHtml(method)}" ${(order?.delivery_method || "Kurir Internal") === method ? "selected" : ""}>${escapeHtml(method)}</option>`
            ).join("")}</select></label>
            <label class="wide">Alamat Pengiriman<input name="delivery_address" value="${escapeHtml(order?.delivery_address || "")}" placeholder="Alamat lengkap (opsional untuk ambil di dapur)"></label>
          </div>
          <details class="order-extra-fields"><summary>Catatan dan status</summary>
            <div class="order-extra-grid">
              <label>Catatan (opsional)<input name="notes" value="${escapeHtml(order?.notes || "")}" placeholder="Catatan tambahan untuk pesanan"></label>
              <label>Status awal<select name="status">
                <option value="pending" ${(order?.status || "pending") === "pending" ? "selected" : ""}>Pending</option>
                <option value="confirmed" ${order?.status === "confirmed" ? "selected" : ""}>Dikonfirmasi</option>
              </select></label>
            </div>
          </details>
          <p id="order-form-feedback" class="order-form-feedback hidden" role="alert"></p>
        </form>
      </section>
      <section class="order-form-card order-items-card">
        <div class="order-items-heading"><h2>Item Pesanan</h2><button id="add-line" class="button-outline" type="button">＋ Tambah Baris Menu</button></div>
        <div id="line-items" class="line-items">${order?.items?.length
          ? order.items.map((item) => lineItemHtml(item.product_id, item.quantity)).join("")
          : lineItemHtml()}</div>
        <div class="order-price-summary"><p><span>Subtotal Produk (<b id="order-item-count">0 item</b>)</span><span id="order-subtotal">${currency(0)}</span></p>
          <p><span>Ongkos Kirim</span><span>Dihitung saat pengiriman</span></p><strong><span>Total Pesanan</span><b id="order-total">${currency(0)}</b></strong></div>
        <div class="order-form-actions"><button class="button-outline" type="button" data-orders-back>Batal</button>
          <button class="button-primary" id="order-submit" type="submit" form="order-form">${order ? "▣ Simpan Perubahan" : "▣ Simpan Pesanan"}</button></div>
      </section>
    </div>
    ${quotaSummary(deliveryDate)}</div>`;
}

function orderDetailStateMarkup() {
  if (state.orderDetailLoading) {
    return `<div class="order-detail-skeleton"><span></span><div><i></i><i></i><i></i></div><span></span></div>`;
  }
  if (state.orderDetailNotFound) {
    return `<div class="order-detail-state"><span class="order-detail-state-icon">⌕</span><strong>Pesanan tidak ditemukan</strong><p>Nomor pesanan tidak tersedia atau sudah dihapus.</p><button class="button-outline" type="button" data-orders-back>Kembali ke Daftar Pesanan</button></div>`;
  }
  if (state.orderDetailError) {
    return `<div class="order-detail-state error" role="alert"><span class="order-detail-state-icon">⊘</span><strong>Gagal memuat detail pesanan</strong><p>${escapeHtml(state.orderDetailError)}</p><button class="button-primary" type="button" data-retry-order-detail>↻ Coba Lagi</button></div>`;
  }
  return "";
}

function renderOrderDetail() {
  const order = state.selectedOrder;
  const emptyState = orderDetailStateMarkup();
  if (!order) return emptyState;
  const products = (order.items || []).map((item) => `<tr><td><strong>${escapeHtml(item.product_name)}</strong></td><td>${currency(item.unit_price)}</td>
    <td>${Number(item.quantity)}</td><td>${currency(item.subtotal)}</td></tr>`).join("");
  const currentLabel = { pending: "Menunggu konfirmasi", confirmed: "Menunggu pengiriman", completed: "Pesanan selesai", cancelled: "Pesanan dibatalkan" }[order.status] || order.status;
  return `<div class="order-detail-toolbar"><div><button class="order-action-button" data-payment-proof="${order.id}" ${order.payment_proof_filename ? "" : "disabled"}>▣ Lihat Bukti Pembayaran</button>
      ${["pending", "confirmed"].includes(order.status) ? `<button class="order-action-button" data-edit-order="${order.id}">✎ Ubah Pesanan</button>` : ""}</div>
      <div>${order.status === "pending" ? `<button class="order-action-button danger" data-order-status="${order.id}" data-next-status="cancelled">Batalkan</button><button class="order-action-button primary" data-order-status="${order.id}" data-next-status="confirmed">Konfirmasi</button>` : ""}
      ${order.status === "confirmed" ? `<button class="order-action-button danger" data-order-status="${order.id}" data-next-status="cancelled">Batalkan</button><button class="order-action-button success" data-order-status="${order.id}" data-next-status="completed">Tandai Selesai</button>` : ""}</div>
    </div>
    <div class="order-detail-grid">
      <section class="order-detail-card"><h2>♙ Info Pelanggan</h2><strong>${escapeHtml(order.customer_name)}</strong>
        <p>${order.customer_phone ? `WhatsApp: ${escapeHtml(order.customer_phone)}` : "Nomor WhatsApp belum dicatat."}</p>
        <p>${escapeHtml(order.delivery_address || "Alamat tidak dicatat.")}</p></section>
      <section class="order-detail-card"><h2>▣ Info Pengiriman</h2><strong>${dateLabel(order.delivery_date)} (${[2, 5].includes(new Date(`${order.delivery_date}T00:00:00Z`).getUTCDay()) ? "Rutin" : "Kustom"})</strong>
        <p>Metode: ${escapeHtml(order.delivery_method)}</p><p>Catatan: ${escapeHtml(order.notes || "—")}</p>
        ${order.cancellation_reason ? `<p class="order-cancellation-note">Alasan pembatalan: ${escapeHtml(order.cancellation_reason)}</p>` : ""}</section>
      <section class="order-detail-card order-status-history"><h2>Riwayat Status</h2>
        <div><i class="done">✓</i><span><strong>Pesanan dibuat</strong><small>${orderDateTimeLabel(order.created_at)}</small></span></div>
        <div><i class="${order.status === "pending" ? "waiting" : order.status === "cancelled" ? "cancelled" : "done"}">${order.status === "cancelled" ? "×" : order.status === "pending" ? "◷" : "✓"}</i>
          <span><strong>${escapeHtml(currentLabel)}</strong><small>${orderDateTimeLabel(order.updated_at)}</small>${order.inventory_status === "INSUFFICIENT" ? '<em>Stok bahan kurang; pengadaan diperlukan.</em>' : ""}</span></div>
      </section>
      <section class="order-detail-card order-detail-items"><header><h2>Daftar Item Pesanan</h2><small>${(order.items || []).length} produk</small></header>
        <div class="order-table-scroll"><table><thead><tr><th>Menu</th><th>Harga Satuan</th><th>Jumlah</th><th>Subtotal</th></tr></thead><tbody>${products || '<tr><td colspan="4" class="empty-row">Tidak ada item.</td></tr>'}</tbody>
          <tfoot><tr><th colspan="3">Total Pembayaran</th><th>${currency(order.total_price)}</th></tr></tfoot></table></div>
      </section>
    </div>${renderOrderActionModal(order)}`;
}

function orderRequirements(order) {
  const requirements = new Map();
  for (const item of order.items || []) {
    state.recipes.filter((recipe) => Number(recipe.product_id) === Number(item.product_id)).forEach((recipe) => {
      const ingredient = state.ingredients.find((row) => Number(row.id) === Number(recipe.ingredient_id));
      if (!ingredient) return;
      const current = requirements.get(ingredient.id) || {
        name: ingredient.name, unit: recipe.unit || ingredient.unit, required: 0, available: Number(ingredient.stock)
      };
      current.required += Number(item.quantity) / Number(recipe.batch_quantity) * Number(recipe.ingredient_quantity);
      requirements.set(ingredient.id, current);
    });
  }
  return [...requirements.values()].map((item) => ({ ...item, shortage: Math.max(0, item.required - item.available) }));
}

function renderOrderActionModal(order = null) {
  const action = state.activeOrderAction;
  if (!action) return "";
  const targetOrder = order || state.orders.find((item) => Number(item.id) === Number(action.orderId));
  if (!targetOrder) return "";
  const requirements = action.status === "confirmed" ? orderRequirements(targetOrder) : [];
  const shortage = requirements.some((item) => item.shortage > 0);
  const title = action.status === "confirmed" ? "Konfirmasi pesanan" : action.status === "completed" ? "Tandai Selesai" : "Batalkan Pesanan";
  const description = action.status === "confirmed"
    ? `Dengan mengonfirmasi pesanan ini, kuota pengiriman ${dateLabel(targetOrder.delivery_date)} akan langsung terpakai dan stok bahan baku di dapur akan otomatis dikurangi.`
    : action.status === "completed"
      ? "Pastikan seluruh item pesanan telah selesai dipanggang dan diserahkan ke kurir atau pelanggan. Status pesanan akan berubah menjadi Selesai."
      : "Kuota dilepas dan stok bahan yang sudah dikurangi akan dikembalikan.";
  return `<div class="order-action-backdrop" role="presentation"><section class="order-action-modal" role="dialog" aria-modal="true" aria-labelledby="order-action-title">
    <header><span class="order-action-icon ${action.status}">${action.status === "confirmed" ? "✓" : action.status === "completed" ? "✓" : "×"}</span>
      <div><h2 id="order-action-title">${title} ${orderNumber(targetOrder.id)}?</h2><p>${escapeHtml(targetOrder.customer_name)} · ${dateLabel(targetOrder.delivery_date)} · ${currency(targetOrder.total_price)}</p></div>
      <button type="button" class="modal-close" data-close-order-action aria-label="Tutup">×</button></header>
    <div class="order-action-content">
      ${action.status === "confirmed" ? `<div class="order-action-info">ⓘ ${escapeHtml(description)}</div>
        <div class="requirements-heading"><strong>Kebutuhan Bahan</strong><small>Estimasi resep pesanan ini</small></div>
        ${requirements.length ? `<div class="requirements-table"><div><b>Bahan Baku</b><b>Dibutuhkan</b><b>Tersedia</b><b>Status</b></div>
          ${requirements.map((item) => `<div><strong>${escapeHtml(item.name)}</strong><span>${item.required.toLocaleString("id-ID", { maximumFractionDigits: 2 })} ${escapeHtml(item.unit)}</span>
            <span class="${item.shortage ? "short" : ""}">${item.available.toLocaleString("id-ID")} ${escapeHtml(item.unit)}</span>
            <b class="${item.shortage ? "short" : "enough"}">${item.shortage ? `Kurang ${item.shortage.toLocaleString("id-ID", { maximumFractionDigits: 2 })} ${escapeHtml(item.unit)}` : "Cukup"}</b></div>`).join("")}
        </div>` : '<p class="muted">Resep bahan belum tersedia untuk item pesanan ini.</p>'}
        ${shortage ? '<p class="order-action-warning">⚠ Pesanan tetap dapat dikonfirmasi. Status "Stok kurang" akan ditandai untuk pengadaan dapur.</p>' : ""}`
        : action.status === "completed" ? `<p class="order-action-description">${escapeHtml(description)}</p><div class="order-action-total"><span>Total Pesanan</span><strong>${currency(targetOrder.total_price)}</strong></div>`
          : `<p class="order-action-warning danger">⚠ ${escapeHtml(description)}</p><label class="cancel-reason-label">Alasan pembatalan (opsional)<input id="cancel-order-reason" maxlength="500" placeholder="Contoh: Pelanggan membatalkan sebelum produksi"></label>`}
      ${action.error ? `<p class="order-action-error" role="alert">${escapeHtml(action.error)}</p>` : ""}
    </div>
    <footer><button class="button-outline" type="button" data-close-order-action>${action.status === "cancelled" ? "Kembali" : "Batal"}</button>
      <button class="button-primary ${action.status}" type="button" data-submit-order-action ${action.loading ? "disabled" : ""}>
        ${action.loading ? "◌ Memproses..." : action.status === "confirmed" ? "✓ Konfirmasi Pesanan" : action.status === "completed" ? "✓ Tandai Selesai" : "▧ Batalkan Pesanan"}
      </button></footer>
  </section></div>`;
}

function menuCategories() {
  return [...new Set(state.products.map((product) => product.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "id"));
}

function filteredProducts() {
  const query = state.menuSearch.trim().toLowerCase();
  const category = state.menuCategoryFilter;
  return state.products.filter((product) =>
    (!query || product.name.toLowerCase().includes(query)) &&
    (!category || product.category === category)
  );
}

function menuRowsHtml() {
  const locked = lockedClass();
  const lockAttr = ownerOnlyAttr();
  return filteredProducts().map((product) => {
    const active = product.status === "ACTIVE";
    return `<tr>
      <td>${product.image_url ? `<img class="menu-thumb" src="${escapeHtml(product.image_url)}" alt="">` : '<span class="menu-thumb-placeholder">gambar kosong</span>'}</td>
      <td><strong>${escapeHtml(product.name)}</strong></td>
      <td>${escapeHtml(product.category || "—")}</td>
      <td>${currency(product.selling_price)}</td>
      <td>${Number(product.quota_limit)} slot</td>
      <td>${statusPill(product.status)}</td>
      <td class="menu-actions"><button class="row-action${locked}" data-edit-product="${product.id}"${lockAttr}>Ubah</button>${active
        ? `<button class="row-action danger${locked}" data-toggle-product="${product.id}"${lockAttr}>Nonaktifkan</button>`
        : `<button class="row-action activate${locked}" data-toggle-product="${product.id}"${lockAttr}>Aktifkan kembali</button>`}</td></tr>`;
  }).join("");
}

const MENU_TABLE_HEAD = "<thead><tr><th>Foto</th><th>Nama Menu</th><th>Kategori</th><th>Harga</th><th>Kuota Harian</th><th>Status</th><th>Aksi</th></tr></thead>";

function menuBodyHtml() {
  if (state.productsError) {
    return `<div class="menu-state"><span class="menu-state-icon error" aria-hidden="true">⚠</span><strong>Gagal memuat menu</strong><p>Periksa koneksi lalu coba lagi.</p><button class="button-primary" type="button" data-reload-products>↻ Coba lagi</button></div>`;
  }
  if (state.productsLoading) {
    const row = `<tr>${'<td><span class="skeleton"></span></td>'.repeat(7)}</tr>`;
    return `<div class="table-wrap"><table class="menu-table">${MENU_TABLE_HEAD}<tbody>${row.repeat(6)}</tbody></table></div>`;
  }
  if (!state.products.length) {
    return `<div class="menu-state"><span class="menu-state-icon" aria-hidden="true">▤</span><strong>Belum ada menu</strong><p>Tambahkan menu pertama untuk ditampilkan di etalase.</p><button class="button-primary${lockedClass()}" type="button" data-open-product-drawer${ownerOnlyAttr()}>＋ Tambah Menu</button></div>`;
  }
  if (!filteredProducts().length) {
    const keyword = state.menuSearch.trim();
    return `<div class="menu-state"><span class="menu-state-icon" aria-hidden="true">⌕</span><strong>Tidak ada menu yang cocok</strong><p>${keyword ? `Tidak ditemukan menu dengan kata kunci “${escapeHtml(keyword)}”.` : "Tidak ada menu pada kategori ini."}</p><div class="menu-state-actions"><button class="button-outline" type="button" data-reset-menu-filter>Reset Filter</button><button class="button-primary${lockedClass()}" type="button" data-open-product-drawer${ownerOnlyAttr()}>＋ Tambah Menu</button></div></div>`;
  }
  return `<div class="table-wrap"><table class="menu-table">${MENU_TABLE_HEAD}<tbody>${menuRowsHtml()}</tbody></table></div>`;
}

function productDrawerHtml() {
  if (!state.menuDrawerOpen) return "";
  const product = state.editingProductId
    ? state.products.find((item) => Number(item.id) === Number(state.editingProductId))
    : null;
  const value = (key) => escapeHtml(product ? (product[key] ?? "") : "");
  return `<div class="drawer-backdrop" data-close-drawer></div>
    <aside class="menu-drawer" role="dialog" aria-modal="true" aria-labelledby="menu-drawer-title">
      <header><div><h2 id="menu-drawer-title">${product ? "Ubah Menu" : "Tambah Menu"}</h2></div><button class="modal-close" type="button" data-close-drawer aria-label="Tutup">×</button></header>
      <div class="menu-drawer-body">
        <p id="menu-drawer-error" class="drawer-banner-error hidden" role="alert"></p>
        <form id="product-form" class="menu-form" novalidate>
          <label class="menu-field">Nama Menu<input name="name" required maxlength="120" placeholder="Contoh: Paket Alit" value="${value("name")}"></label>
          <label class="menu-field">Kategori<input name="category" required list="menu-category-options" placeholder="Pilih kategori" value="${value("category")}"></label>
          <div class="menu-field-row">
            <label class="menu-field">Harga (Rp)<input name="selling_price" type="number" min="0" required placeholder="0" value="${value("selling_price")}"></label>
            <label class="menu-field">Kuota harian (slot)<input name="quota_limit" type="number" min="0" required placeholder="0" value="${value("quota_limit")}"></label>
          </div>
          <label class="menu-field">Deskripsi<textarea name="description" rows="4" maxlength="2000" placeholder="Deskripsi singkat menu...">${value("description")}</textarea></label>
          <div class="menu-field">
            <span class="field-label">Foto Menu</span>
            <label class="upload-drop"><input id="product-image" name="image" type="file" accept="image/jpeg,image/png,image/webp" class="upload-input">
              <span class="upload-icon" aria-hidden="true">▣</span><strong>Pilih File Menu</strong><small>JPG atau PNG, maksimal 2 MB</small></label>
            <div id="product-image-preview" class="upload-preview${product?.image_url ? "" : " hidden"}">${product?.image_url ? `<img src="${escapeHtml(product.image_url)}" alt="Pratinjau foto menu">` : ""}</div>
          </div>
        </form>
      </div>
      <footer><button class="button-outline" type="button" data-close-drawer>Batal</button><button id="product-submit" class="button-primary" type="button">Simpan</button></footer>
      <datalist id="menu-category-options">${menuCategories().map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}</datalist>
    </aside>`;
}

function menuHeroModalHtml() {
  if (!state.menuHeroOpen) return "";
  const hasImage = Boolean(state.heroImageUrl);
  return `<div class="modal-backdrop" data-close-hero></div>
    <section class="hero-modal" role="dialog" aria-modal="true" aria-labelledby="hero-modal-title">
      <header><div><h2 id="hero-modal-title">Atur Foto Utama Beranda</h2><p>Foto ini tampil di bagian atas etalase pelanggan.</p></div><button class="modal-close" type="button" data-close-hero aria-label="Tutup">×</button></header>
      <div class="hero-modal-body">
        <p id="menu-hero-error" class="drawer-banner-error hidden" role="alert"></p>
        <div id="hero-image-preview" class="hero-image-preview">${hasImage ? `<img src="${escapeHtml(state.heroImageUrl)}" alt="Pratinjau foto utama">` : "<span>Belum ada foto utama yang diatur.</span>"}</div>
        <label class="upload-drop"><input id="hero-image" name="image" type="file" accept="image/jpeg,image/png,image/webp" class="upload-input">
          <span class="upload-icon" aria-hidden="true">▣</span><strong>Pilih File Foto</strong><small>JPG atau PNG, maksimal 2 MB</small></label>
      </div>
      <footer><button id="remove-hero-image" class="button-danger${hasImage ? "" : " hidden"}" type="button">Hapus Foto</button><span class="modal-footer-spacer"></span><button class="button-outline" type="button" data-close-hero>Batal</button><button id="hero-submit" class="button-primary" type="button">Simpan</button></footer>
    </section>`;
}

function menuConfirmHtml() {
  const confirm = state.menuConfirm;
  if (!confirm) return "";
  return `<div class="modal-backdrop" data-cancel-confirm></div>
    <section class="confirm-modal${confirm.danger ? " danger" : ""}" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
      <span class="confirm-icon" aria-hidden="true">${confirm.danger ? "⚠" : "✓"}</span>
      <h2 id="confirm-title">${escapeHtml(confirm.title)}</h2>
      <p>${escapeHtml(confirm.description)}</p>
      <footer><button class="button-outline" type="button" data-cancel-confirm>Batal</button><button class="button-primary${confirm.danger ? " danger" : ""}" type="button" data-confirm-menu>${escapeHtml(confirm.confirmLabel)}</button></footer>
    </section>`;
}

function renderProducts() {
  const categories = menuCategories();
  const locked = lockedClass();
  const lockAttr = ownerOnlyAttr();
  return `${pageHeading("KATALOG", "Menu", "Kelola produk, kuota harian, status aktif, dan foto utama beranda.")}
    ${isOwner() ? "" : `<p class="role-banner" role="status"><span class="role-banner-icon" aria-hidden="true">ⓘ</span> Anda dapat melihat menu. Perubahan harga dan kuota dilakukan oleh Owner.</p>`}
    <div class="menu-toolbar">
      <input id="menu-search" class="menu-search" type="search" placeholder="Cari nama menu..." value="${escapeHtml(state.menuSearch)}">
      <select id="menu-category-filter" class="menu-filter">
        <option value="">Semua Kategori</option>
        ${categories.map((item) => `<option value="${escapeHtml(item)}"${item === state.menuCategoryFilter ? " selected" : ""}>${escapeHtml(item)}</option>`).join("")}
      </select>
      <div class="menu-toolbar-actions">
        <button id="open-hero-modal" class="button-outline${locked}" type="button"${lockAttr}><span aria-hidden="true">▣</span> Atur Foto Utama Beranda</button>
        <button id="open-product-drawer" class="button-primary${locked}" type="button"${lockAttr}>＋ Tambah Menu</button>
      </div>
    </div>
    <section class="panel menu-panel">
      <div id="menu-body">${menuBodyHtml()}</div>
      ${!state.productsLoading && !state.productsError ? `<p class="menu-panel-note">Kuota harian berkurang otomatis saat pesanan dikonfirmasi. Menu nonaktif disembunyikan dari etalase publik.</p>` : ""}
    </section>
    ${productDrawerHtml()}${menuHeroModalHtml()}${menuConfirmHtml()}`;
}

const INVENTORY_TABS = [
  { id: "stock", label: "Stok Bahan" },
  { id: "recipes", label: "Resep" }
];
const MOVEMENT_TYPE_LABELS = { IN: "Masuk", OUT: "Keluar", ADJUSTMENT: "Penyesuaian" };
const STOCK_MOVEMENT_TYPES = [
  { id: "IN", label: "Masuk" },
  { id: "OUT", label: "Keluar" },
  { id: "ADJUSTMENT", label: "Penyesuaian" }
];

function ingredientCondition(item) {
  const stock = Number(item.stock);
  if (stock <= 0) return '<span class="status status-shortage">Habis</span>';
  if (stock <= Number(item.minimum_stock)) return '<span class="status status-pending">Restok</span>';
  return '<span class="status status-active">Aman</span>';
}

const INGREDIENT_TABLE_HEAD = "<thead><tr><th>Nama Bahan</th><th>Stok Saat Ini</th><th>Satuan</th><th>Stok Minimum</th><th>Status</th><th>Aksi</th></tr></thead>";

function ingredientRowsHtml() {
  if (state.ingredientsError) {
    return `<div class="menu-state"><span class="menu-state-icon error" aria-hidden="true">⚠</span><strong>Gagal memuat data bahan</strong><p>Periksa koneksi lalu coba lagi.</p><button class="button-primary" type="button" data-reload-inventory>↻ Coba lagi</button></div>`;
  }
  if (state.ingredientsLoading) {
    const row = `<tr>${'<td><span class="skeleton"></span></td>'.repeat(6)}</tr>`;
    return `<div class="table-wrap"><table class="menu-table">${INGREDIENT_TABLE_HEAD}<tbody>${row.repeat(6)}</tbody></table></div>`;
  }
  if (!state.ingredients.length) {
    return `<div class="menu-state"><span class="menu-state-icon" aria-hidden="true">▦</span><strong>Belum ada bahan baku</strong><p>Tambahkan bahan agar stok dan resep bisa diukur.</p><button class="button-primary" type="button" data-open-ingredient-modal>＋ Tambah Bahan</button></div>`;
  }
  const rows = state.ingredients.map((item) => `<tr>
    <td><strong>${escapeHtml(item.name)}</strong></td>
    <td>${Number(item.stock).toLocaleString("id-ID")}</td>
    <td>${escapeHtml(item.unit)}</td>
    <td>min ${Number(item.minimum_stock).toLocaleString("id-ID")}</td>
    <td>${ingredientCondition(item)}</td>
    <td><button class="row-action" data-update-stock="${item.id}">Update Stok</button></td></tr>`).join("");
  return `<div class="table-wrap"><table class="menu-table">${INGREDIENT_TABLE_HEAD}<tbody>${rows}</tbody></table></div>`;
}

function movementDateLabel(value) {
  if (!value) return "—";
  const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(parsed.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Jakarta" }).format(parsed);
}

function inventorySummaryHtml(count) {
  return `<summary><span><strong>Riwayat Pergerakan Stok</strong><small>Pergerakan terbaru, termasuk otomatis dari pesanan.</small></span>${count === null ? "" : `<span class="inventory-history-count">${count} catatan</span>`}</summary>`;
}

function inventoryHistoryHtml() {
  if (state.movementsError) {
    return `<details class="inventory-history" open>${inventorySummaryHtml(null)}<div class="menu-state"><span class="menu-state-icon error" aria-hidden="true">⚠</span><strong>Gagal memuat riwayat</strong><p>Periksa koneksi lalu coba lagi.</p><button class="button-primary" type="button" data-reload-inventory>↻ Coba lagi</button></div></details>`;
  }
  if (state.movementsLoading) {
    const row = `<tr>${'<td><span class="skeleton"></span></td>'.repeat(5)}</tr>`;
    return `<details class="inventory-history" open>${inventorySummaryHtml(null)}<div class="table-wrap"><table class="menu-table"><thead><tr><th>Tanggal</th><th>Bahan</th><th>Tipe</th><th>Jumlah</th><th>Tertulis Pesanan</th></tr></thead><tbody>${row.repeat(4)}</tbody></table></div></details>`;
  }
  if (!state.movements.length) {
    return `<details class="inventory-history" open>${inventorySummaryHtml(0)}<div class="menu-state"><strong>Belum ada pergerakan stok</strong><p>Pergerakan stok akan tampil di sini setelah ada aktivitas.</p></div></details>`;
  }
  const rows = state.movements.map((movement) => {
    const ingredient = state.ingredients.find((item) => Number(item.id) === Number(movement.ingredient_id));
    const unit = ingredient ? ` ${escapeHtml(ingredient.unit)}` : "";
    const tone = movement.type === "IN" ? " in" : movement.type === "OUT" ? " out" : "";
    const sign = movement.type === "IN" ? "+" : movement.type === "OUT" ? "−" : "";
    return `<tr>
      <td>${movementDateLabel(movement.transaction_date)}</td>
      <td><strong>${escapeHtml(movement.ingredient_name)}</strong></td>
      <td><span class="movement-type${tone}">${MOVEMENT_TYPE_LABELS[movement.type] || escapeHtml(movement.type)}</span></td>
      <td class="movement-amount${tone}">${sign}${Number(movement.quantity).toLocaleString("id-ID")}${unit}</td>
      <td>${movement.order_id ? escapeHtml(orderNumber(movement.order_id)) : '<span class="muted">—</span>'}</td>
    </tr>`;
  }).join("");
  return `<details class="inventory-history" open>${inventorySummaryHtml(state.movements.length)}<div class="table-wrap"><table class="menu-table"><thead><tr><th>Tanggal</th><th>Bahan</th><th>Tipe</th><th>Jumlah</th><th>Tertulis Pesanan</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

function inventoryToolbarHtml() {
  return `<div class="menu-toolbar">
    <div class="menu-tabs" role="tablist">
      ${INVENTORY_TABS.map((tab) => `<button class="menu-tab${state.inventoryTab === tab.id ? " active" : ""}" type="button" role="tab" aria-selected="${state.inventoryTab === tab.id}" data-inventory-tab="${tab.id}">${tab.label}</button>`).join("")}
    </div>
    <div class="menu-toolbar-actions">
      <button class="button-primary" type="button" data-open-ingredient-modal>＋ Tambah Bahan</button>
    </div>
  </div>`;
}

function selectedRecipeProductId() {
  if (state.recipeProductId && state.products.some((item) => Number(item.id) === Number(state.recipeProductId))) {
    return Number(state.recipeProductId);
  }
  return state.products.length ? Number(state.products[0].id) : null;
}

function recipeLineHtml(line = {}) {
  const options = state.ingredients.map((item) => `<option value="${item.id}"${Number(item.id) === Number(line.ingredient_id) ? " selected" : ""}>${escapeHtml(item.name)}</option>`).join("");
  const ingredient = state.ingredients.find((item) => Number(item.id) === Number(line.ingredient_id));
  const locked = lockedClass();
  const lockAttr = ownerOnlyAttr();
  return `<div class="recipe-line">
    <select class="recipe-ingredient${locked}"${lockAttr}>${options || '<option value="">Tambahkan bahan baku dahulu</option>'}</select>
    <input class="recipe-quantity${locked}" type="number" min="0" step="0.01" placeholder="Takaran" value="${line.ingredient_quantity ?? ""}"${lockAttr}>
    <span class="recipe-unit">${escapeHtml(ingredient?.unit || "")}</span>
    <button class="remove-line${locked}" type="button" aria-label="Hapus bahan"${lockAttr}>×</button>
  </div>`;
}

function recipeLinesHtml() {
  const productId = selectedRecipeProductId();
  const lines = state.recipes.filter((recipe) => Number(recipe.product_id) === productId);
  if (!lines.length) {
    return `<div class="menu-state"><span class="menu-state-icon" aria-hidden="true">◈</span><strong>Produk ini belum punya resep</strong><p>Tambahkan bahan per batch untuk menghitung kebutuhan stok.</p><button class="button-primary${lockedClass()}" type="button" data-add-recipe-line${ownerOnlyAttr()}>＋ Tambah Bahan</button></div>`;
  }
  return lines.map((line) => recipeLineHtml(line)).join("");
}

function recipeBoardHtml() {
  if (!state.products.length) {
    return `<section class="panel menu-panel"><div class="menu-state"><span class="menu-state-icon" aria-hidden="true">◈</span><strong>Belum ada produk</strong><p>Tambahkan menu terlebih dahulu sebelum menyusun resep.</p></div></section>`;
  }
  const locked = lockedClass();
  const lockAttr = ownerOnlyAttr();
  const productId = selectedRecipeProductId();
  const product = state.products.find((item) => Number(item.id) === productId);
  const recipes = state.recipes.filter((recipe) => Number(recipe.product_id) === productId);
  const batch = recipes.length ? Number(recipes[0].batch_quantity) || 14 : 14;
  return `<div class="recipe-board">
    ${isOwner() ? "" : `<p class="role-banner" role="status"><span class="role-banner-icon" aria-hidden="true">ⓘ</span> Anda hanya dapat melihat resep. Perubahan takaran resep dilakukan oleh Owner.</p>`}
    <div class="menu-toolbar recipe-board-head">
      <label class="menu-field recipe-product">Pilih Produk<select id="recipe-product">${state.products.map((item) => `<option value="${item.id}"${Number(item.id) === productId ? " selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
      <div class="menu-toolbar-actions"><button class="button-primary${locked}" type="button" data-add-recipe-line${lockAttr}>＋ Tambah Bahan</button></div>
    </div>
    <div class="recipe-columns">
      <section class="panel recipe-batch">
        <div class="panel-header"><div><h3>Takaran Bahan per Batch</h3><p>Untuk menghasilkan <input id="recipe-batch" class="recipe-batch-input${locked}" type="number" min="1" step="1" value="${batch}" aria-label="Jumlah produk per batch"${lockAttr}> pcs <strong>${escapeHtml(product?.name || "")}</strong></p></div></div>
        <div id="recipe-lines" class="line-items recipe-lines">${recipeLinesHtml()}</div>
        <button class="text-button recipe-add${locked}" type="button" data-add-recipe-line${lockAttr}>＋ Tambah Bahan</button>
      </section>
      <section class="panel recipe-need">
        <div class="panel-header"><div><h3>Kebutuhan Bahan</h3></div></div>
        <label class="menu-field recipe-target">Target produksi (pcs)<input id="recipe-target" type="number" min="1" step="1" value="${Number(state.recipeTarget) || 100}"></label>
        <div id="recipe-requirements" class="recipe-requirements"></div>
      </section>
    </div>
    <div class="recipe-save"><button id="recipe-submit" class="button-primary${locked}" type="button"${lockAttr}>Simpan Resep</button></div>
  </div>`;
}

function stockModalHtml() {
  const modal = state.stockModal;
  if (!modal) return "";
  const ingredient = state.ingredients.find((item) => Number(item.id) === Number(modal.ingredientId));
  if (!ingredient) return "";
  const unit = escapeHtml(ingredient.unit);
  const label = modal.type === "ADJUSTMENT" ? `Jumlah stok baru (${unit})` : `Jumlah (${unit})`;
  return `<div class="modal-backdrop" data-close-stock></div>
    <section class="stock-modal" role="dialog" aria-modal="true" aria-labelledby="stock-modal-title">
      <header><div><h2 id="stock-modal-title">Update Stok Bahan</h2><p>${escapeHtml(ingredient.name)} · Stok saat ini ${Number(ingredient.stock).toLocaleString("id-ID")} ${unit}</p></div><button class="modal-close" type="button" data-close-stock aria-label="Tutup">×</button></header>
      <div class="stock-modal-body">
        <p id="stock-modal-error" class="drawer-banner-error hidden" role="alert"></p>
        <div class="segmented" role="group" aria-label="Jenis pergerakan">
          ${STOCK_MOVEMENT_TYPES.map((type) => `<button class="segmented-item${modal.type === type.id ? " active" : ""}" type="button" aria-pressed="${modal.type === type.id}" data-stock-type="${type.id}">${type.label}</button>`).join("")}
        </div>
        <label class="menu-field" id="stock-quantity-field"><span id="stock-quantity-label" data-unit="${unit}">${label}</span><input id="stock-quantity" name="quantity" type="number" min="0" step="0.01" placeholder="0"><span class="field-error hidden"></span></label>
        <label class="menu-field">Catatan<textarea id="stock-reason" name="reason" rows="3" placeholder="Contoh: restok mingguan dari toko bahan baku Pasar Baru"></textarea></label>
      </div>
      <footer><button class="button-outline" type="button" data-close-stock>Batal</button><button id="stock-submit" class="button-primary" type="button">Simpan Perubahan</button></footer>
    </section>`;
}

function ingredientModalHtml() {
  if (!state.ingredientModalOpen) return "";
  return `<div class="modal-backdrop" data-close-ingredient></div>
    <section class="stock-modal" role="dialog" aria-modal="true" aria-labelledby="ingredient-modal-title">
      <header><div><h2 id="ingredient-modal-title">Tambah Bahan Baku</h2><p>Catat bahan baru beserta satuan dan batas minimumnya.</p></div><button class="modal-close" type="button" data-close-ingredient aria-label="Tutup">×</button></header>
      <div id="ingredient-modal-body" class="stock-modal-body">
        <p id="ingredient-modal-error" class="drawer-banner-error hidden" role="alert"></p>
        <label class="menu-field" id="ingredient-name-field">Nama Bahan<input id="ingredient-name" name="name" maxlength="120" placeholder="Contoh: Biji Wijen Putih"></label>
        <label class="menu-field">Satuan<select id="ingredient-unit" name="unit"><option value="kg">kg</option><option value="gram">gram</option><option value="liter">liter</option><option value="pcs">pcs</option></select></label>
        <div class="menu-field-row">
          <label class="menu-field">Stok Awal<input id="ingredient-stock" name="stock" type="number" min="0" step="0.01" value="0"></label>
          <label class="menu-field">Stok Minimum<input id="ingredient-minimum" name="minimum_stock" type="number" min="0" step="0.01" value="0"></label>
        </div>
      </div>
      <footer><button class="button-outline" type="button" data-close-ingredient>Batal</button><button id="ingredient-submit" class="button-primary" type="button">Simpan</button></footer>
    </section>`;
}

function recipeConfirmHtml() {
  if (!state.recipeConfirm) return "";
  return `<div class="modal-backdrop" data-cancel-recipe-confirm></div>
    <section class="confirm-modal danger" role="alertdialog" aria-modal="true" aria-labelledby="recipe-confirm-title">
      <span class="confirm-icon" aria-hidden="true">⚠</span>
      <h2 id="recipe-confirm-title">Tinggalkan halaman?</h2>
      <p>Perubahan belum disimpan.</p>
      <footer><button class="button-outline" type="button" data-cancel-recipe-confirm>Tetap di halaman</button><button class="button-primary danger" type="button" data-confirm-recipe>Tinggalkan</button></footer>
    </section>`;
}

function renderInventory() {
  return `${pageHeading("INVENTARIS", "Bahan Baku", "Pantau stok bahan baku, catat pergerakan, dan hitung kebutuhan resep batch.")}
    ${inventoryToolbarHtml()}
    ${state.inventoryTab === "recipes"
      ? recipeBoardHtml()
      : `<section class="panel menu-panel">${ingredientRowsHtml()}</section>${inventoryHistoryHtml()}`}
    ${stockModalHtml()}${ingredientModalHtml()}${recipeConfirmHtml()}`;
}

const FINANCE_TABS = [
  { id: "revenue", label: "Omzet" },
  { id: "commission", label: "Komisi" }
];

function defaultRevenueRange() {
  const now = new Date();
  return {
    start_date: localDateValue(new Date(now.getFullYear(), now.getMonth(), 1)),
    end_date: localDateValue(now)
  };
}

function monthStartValue() {
  const now = new Date();
  return localDateValue(new Date(now.getFullYear(), now.getMonth(), 1));
}

function revenueQueryPath() {
  const { start_date, end_date } = state.revenueRange;
  const parts = [];
  if (start_date) parts.push(`start_date=${encodeURIComponent(start_date)}`);
  if (end_date) parts.push(`end_date=${encodeURIComponent(end_date)}`);
  return parts.length ? `/finance/revenue?${parts.join("&")}` : "/finance/revenue";
}

async function loadFinance() {
  const requestId = ++state.financeRequestId;
  if (!state.revenueRange.start_date || !state.revenueRange.end_date) state.revenueRange = defaultRevenueRange();
  state.financeLoading = true;
  state.financeError = "";
  render();
  const [revenue, employees, commissions, settings] = await Promise.allSettled([
    api(revenueQueryPath()),
    api("/finance/employees"),
    api("/finance/commissions"),
    api("/finance/settings")
  ]);
  if (requestId !== state.financeRequestId) return;
  let failure = null;
  if (revenue.status === "fulfilled") state.revenue = revenue.value || { summary: {}, transactions: [], by_product: [] };
  else failure = revenue.reason;
  if (employees.status === "fulfilled") state.employees = employees.value || [];
  else failure = failure || employees.reason;
  if (commissions.status === "fulfilled") state.commissions = commissions.value || [];
  else failure = failure || commissions.reason;
  if (settings.status === "fulfilled") state.financeSettings = settings.value || { net_revenue_percentage: 100 };
  else failure = failure || settings.reason;
  state.financeLoading = false;
  if (failure) state.financeError = failure.message || "Gagal memuat data keuangan.";
  if (state.page === "finance") render();
}

function financeDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : escapeHtml(String(value || "—"));
}

function financeStateHtml({ icon = "▦", tone = "", title, message = "", action = "" }) {
  return `<div class="menu-state"><span class="menu-state-icon${tone ? ` ${tone}` : ""}" aria-hidden="true">${icon}</span><strong>${escapeHtml(title)}</strong>${message ? `<p>${escapeHtml(message)}</p>` : ""}${action}</div>`;
}

function financeErrorHtml() {
  return `<section class="panel menu-panel">${financeStateHtml({ icon: "⚠", tone: "error", title: "Gagal memuat data keuangan", message: "Periksa koneksi lalu coba lagi.", action: '<button class="button-primary" type="button" data-reload-finance>↻ Coba Lagi</button>' })}</section>`;
}

function formModalHtml({ id, title, subtitle, body, submitId, submitLabel, closeAttr }) {
  return `<div class="modal-backdrop" ${closeAttr}></div>
    <section class="stock-modal" role="dialog" aria-modal="true" aria-labelledby="${id}-title">
      <header><div><h2 id="${id}-title">${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p></div><button class="modal-close" type="button" ${closeAttr} aria-label="Tutup">×</button></header>
      <div class="stock-modal-body" id="${id}-body">
        <p id="${id}-error" class="drawer-banner-error hidden" role="alert"></p>
        ${body}
      </div>
      <footer><button class="button-outline" type="button" ${closeAttr}>Batal</button><button id="${submitId}" class="button-primary" type="button">${escapeHtml(submitLabel)}</button></footer>
    </section>`;
}

function applyModalFieldErrors(scopeSelector, errors) {
  const scope = $(scopeSelector);
  if (!scope) return;
  $$(".menu-field", scope).forEach((field) => {
    field.classList.remove("invalid");
    $(".field-error", field)?.remove();
  });
  Object.entries(errors).forEach(([id, message]) => {
    const field = $(`#${id}`)?.closest(".menu-field");
    if (!field) return;
    field.classList.add("invalid");
    field.insertAdjacentHTML("beforeend", `<span class="field-error">${escapeHtml(message)}</span>`);
  });
}

function financeTabsHtml() {
  return `<div class="finance-tabs"><div class="menu-tabs" role="tablist">
    ${FINANCE_TABS.map((tab) => `<button class="menu-tab${state.financeTab === tab.id ? " active" : ""}" type="button" role="tab" aria-selected="${state.financeTab === tab.id}" data-finance-tab="${tab.id}">${tab.label}</button>`).join("")}
  </div></div>`;
}

function revenueFilterHtml() {
  return `<div class="finance-filter">
    <label class="menu-field">Tanggal mulai<input id="revenue-start" type="date" value="${escapeHtml(state.revenueRange.start_date)}"></label>
    <label class="menu-field">Tanggal akhir<input id="revenue-end" type="date" value="${escapeHtml(state.revenueRange.end_date)}"></label>
    <button id="revenue-apply" class="button-primary" type="button" data-apply-revenue>Terapkan</button>
  </div>
  <p id="revenue-range-error" class="finance-range-error hidden" role="alert"></p>`;
}

function financeCardHtml(label, value, foot, extra = "") {
  return `<article class="metric-card"><div class="metric-head"><span>${escapeHtml(label)}</span>${extra}</div><div class="metric-value">${value}</div><div class="metric-foot">${foot}</div></article>`;
}

function financeSkeletonCards() {
  return `<div class="finance-cards">${'<article class="metric-card"><span class="skeleton"></span></article>'.repeat(4)}</div>`;
}

function revenueSkeletonHtml() {
  const rows = `<tr>${'<td><span class="skeleton"></span></td>'.repeat(3)}</tr>`.repeat(5);
  return `${financeSkeletonCards()}
    <div class="finance-grid">
      <section class="panel"><div class="table-wrap"><table><tbody>${rows}</tbody></table></div></section>
      <section class="panel"><div class="table-wrap"><table><tbody>${rows}</tbody></table></div></section>
    </div>`;
}

function revenueResultsHtml() {
  const summary = state.revenue.summary || {};
  const transactions = state.revenue.transactions || [];
  const products = state.revenue.by_product || [];
  const gross = Number(summary.gross_total ?? summary.total ?? 0);
  const percentage = Number(summary.net_revenue_percentage ?? state.financeSettings.net_revenue_percentage ?? 100);
  const net = Number(summary.net_total ?? gross);
  const count = Number(summary.transaction_count || 0);
  const cards = `<div class="finance-cards">
    ${financeCardHtml("Omzet Kotor", currency(gross), "Total penjualan terkonfirmasi pada periode ini.")}
    ${financeCardHtml("Omzet Bersih", currency(net), "Estimasi: persentase tetap dari omzet kotor.")}
    ${financeCardHtml("Persentase Omzet Bersih", `${escapeHtml(Number(percentage).toLocaleString("id-ID"))}%`, "Dipakai untuk menghitung estimasi omzet bersih.", '<button class="metric-edit" type="button" data-open-settings-modal aria-label="Ubah persentase omzet bersih">✎</button>')}
    ${financeCardHtml("Jumlah Transaksi", escapeHtml(count), "Transaksi tercatat pada periode ini.")}
  </div>`;
  if (!transactions.length) {
    return `${cards}<section class="panel menu-panel">${financeStateHtml({ icon: "▦", title: "Tidak ada transaksi pada periode ini" })}</section>`;
  }
  const productRows = products.length ? products.map((product) => `<tr>
    <td data-label="Produk"><strong>${escapeHtml(product.name)}</strong></td>
    <td data-label="Terjual">${escapeHtml(product.quantity)}</td>
    <td data-label="Omzet">${currency(product.revenue)}</td></tr>`).join("")
    : '<tr><td colspan="3" class="empty-row">Belum ada data penjualan.</td></tr>';
  const transactionRows = transactions.map((transaction) => `<tr>
    <td data-label="Tanggal">${financeDate(transaction.sale_date)}</td>
    <td data-label="Pelanggan">${escapeHtml(transaction.customer_name)}</td>
    <td data-label="Omzet"><strong>${currency(transaction.total_revenue)}</strong></td></tr>`).join("");
  return `${cards}
    <div class="finance-grid">
      <section class="panel"><div class="panel-header"><div><h2>Penjualan per Produk</h2><p>Produk pada transaksi tercatat.</p></div></div>
        <div class="table-wrap"><table class="finance-table"><thead><tr><th>Produk</th><th>Terjual</th><th>Omzet</th></tr></thead><tbody>${productRows}</tbody></table></div>
      </section>
      <section class="panel"><div class="panel-header"><div><h2>Transaksi Terakhir</h2><p>Catatan penjualan terkonfirmasi.</p></div></div>
        <div class="table-wrap"><table class="finance-table"><thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Omzet</th></tr></thead><tbody>${transactionRows}</tbody></table></div>
      </section>
    </div>`;
}

function employeeRateLabel(employee) {
  return employee.commission_method === "FIXED" ? currency(employee.commission_rate) : `${Number(employee.commission_rate).toLocaleString("id-ID")}%`;
}

function employeesPanelHtml() {
  const employees = state.employees || [];
  const rows = employees.length ? employees.map((employee) => `<tr>
    <td data-label="Karyawan"><strong>${escapeHtml(employee.name)}</strong></td>
    <td data-label="Tarif"><span class="rate-chip">${escapeHtml(employeeRateLabel(employee))}</span></td>
    <td data-label="Status">${statusPill(employee.status)}</td>
    <td data-label="Aksi"><button class="row-action" type="button" data-edit-employee="${employee.id}">Ubah</button></td>
  </tr>`).join("") : '<tr><td colspan="4" class="empty-row">Belum ada karyawan.</td></tr>';
  return `<section class="panel"><div class="panel-header"><div><h2>Karyawan &amp; Tarif</h2><p>Atur tarif persentase atau nominal tetap per transaksi.</p></div><button class="button-primary" type="button" data-open-employee-modal>＋ Tambah Karyawan</button></div>
    <div class="table-wrap"><table class="finance-table"><thead><tr><th>Karyawan</th><th>Tarif</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>`;
}

function calculatePanelHtml() {
  const active = (state.employees || []).filter((employee) => employee.status === "ACTIVE");
  const options = active.map((employee) => `<option value="${employee.id}">${escapeHtml(employee.name)}</option>`).join("");
  const disabled = active.length ? "" : " disabled";
  return `<section class="panel"><div class="panel-header"><div><h2>Hitung Komisi</h2><p>Hitung dari penjualan terkonfirmasi pada periode terpilih, lalu simpan.</p></div></div>
    <div class="finance-calculate">
      <label class="menu-field">Karyawan<select id="commission-employee"${disabled}>${options || '<option value="">Tambahkan karyawan aktif terlebih dahulu</option>'}</select></label>
      <label class="menu-field">Periode<input id="commission-period" type="month" value="${today().slice(0, 7)}"></label>
      <label class="menu-field">Tanggal mulai<input id="commission-start" type="date" value="${monthStartValue()}"></label>
      <label class="menu-field">Tanggal akhir<input id="commission-end" type="date" value="${today()}"></label>
      <div class="finance-calculate-actions"><button id="commission-submit" class="button-primary" type="button"${disabled}>Hitung &amp; Simpan</button></div>
    </div>
    <p id="commission-result" class="finance-result hidden" role="status"></p>
  </section>`;
}

function commissionHistoryHtml() {
  const commissions = state.commissions || [];
  const isOwner = state.user?.role === "OWNER";
  const header = `<div class="panel-header"><div><h2>Riwayat Komisi</h2><p>Komisi yang sudah dihitung per karyawan.</p></div></div>`;
  if (!commissions.length) {
    return `<section class="panel">${header}${financeStateHtml({ icon: "▤", title: "Belum ada riwayat komisi" })}</section>`;
  }
  const rows = commissions.map((commission) => `<tr>
    <td data-label="Karyawan"><strong>${escapeHtml(commission.employee_name)}</strong></td>
    <td data-label="Periode">${escapeHtml(commission.period || "—")}</td>
    <td data-label="Komisi"><strong>${currency(commission.commission_value)}</strong></td>
    <td data-label="Pembayaran">${commission.payment_status === "PAID" ? '<span class="status status-active">Dibayar</span>' : '<span class="status status-pending">Belum Dibayar</span>'}</td>
    <td data-label="Aksi">${isOwner && commission.payment_status !== "PAID" ? `<button class="row-action" type="button" data-mark-paid="${commission.id}">Tandai Dibayar</button>` : '<span class="muted">—</span>'}</td>
  </tr>`).join("");
  return `<section class="panel">${header}
    <div class="table-wrap"><table class="finance-table"><thead><tr><th>Karyawan</th><th>Periode</th><th>Komisi</th><th>Pembayaran</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>`;
}

function commissionSkeletonHtml() {
  const rows = `<tr>${'<td><span class="skeleton"></span></td>'.repeat(4)}</tr>`.repeat(4);
  return `<section class="panel"><div class="table-wrap"><table><tbody>${rows}</tbody></table></div></section>
    <section class="panel"><div class="table-wrap"><table><tbody>${rows}</tbody></table></div></section>`;
}

function financeSettingsModalHtml() {
  if (!state.settingsModalOpen) return "";
  const current = Number(state.financeSettings.net_revenue_percentage ?? 100);
  return formModalHtml({
    id: "settings-modal",
    title: "Ubah Persentase Omzet Bersih",
    subtitle: "Omzet bersih dihitung sebagai persentase tetap dari omzet kotor.",
    submitId: "settings-submit",
    submitLabel: "Simpan",
    closeAttr: "data-close-settings-modal",
    body: `<label class="menu-field">Persentase omzet bersih (%)<input id="net-percentage-input" type="number" min="0" max="100" step="0.1" value="${escapeHtml(current)}"><span class="field-error"></span></label>
      <div class="finance-preview"><span>Pratinjau omzet bersih (periode terpilih)</span><strong id="net-percentage-preview">${currency(Number(state.revenue.summary?.net_total ?? 0))}</strong></div>`
  });
}

function employeeModalHtml() {
  const modal = state.employeeModal;
  if (!modal) return "";
  const method = modal.commission_method || "PERCENTAGE";
  return formModalHtml({
    id: "employee-modal",
    title: modal.id ? "Ubah Karyawan" : "Tambah Karyawan",
    subtitle: "Tentukan tipe dan tarif komisi untuk karyawan ini.",
    submitId: "employee-submit",
    submitLabel: "Simpan",
    closeAttr: "data-close-employee-modal",
    body: `<label class="menu-field">Nama karyawan<input id="employee-name" maxlength="120" value="${escapeHtml(modal.name || "")}"><span class="field-error"></span></label>
      <div class="menu-field-row">
        <label class="menu-field">Tipe komisi<select id="employee-method"><option value="PERCENTAGE"${method === "PERCENTAGE" ? " selected" : ""}>Persentase</option><option value="FIXED"${method === "FIXED" ? " selected" : ""}>Nominal Tetap</option></select></label>
        <label class="menu-field">Tarif<input id="employee-rate" type="number" min="0" step="0.01" value="${escapeHtml(modal.commission_rate ?? "")}"><span class="field-error"></span></label>
      </div>
      <label class="menu-field">Status<select id="employee-status"><option value="ACTIVE"${modal.status === "ACTIVE" ? " selected" : ""}>Aktif</option><option value="INACTIVE"${modal.status === "INACTIVE" ? " selected" : ""}>Nonaktif</option></select></label>`
  });
}

function revenueBodyHtml() {
  if (state.financeError) return financeErrorHtml();
  return `${revenueFilterHtml()}<div class="finance-results">${state.financeLoading ? revenueSkeletonHtml() : revenueResultsHtml()}</div>`;
}

function commissionBodyHtml() {
  if (state.financeError) return financeErrorHtml();
  if (state.financeLoading) return `<div class="finance-results">${commissionSkeletonHtml()}</div>`;
  return `<div class="finance-results">${employeesPanelHtml()}${calculatePanelHtml()}${commissionHistoryHtml()}</div>`;
}

function renderFinance() {
  return `${pageHeading("KEUANGAN", "Keuangan", "Pantau omzet, transaksi, dan komisi karyawan.")}
    ${financeTabsHtml()}
    <div id="finance-body">${state.financeTab === "commission" ? commissionBodyHtml() : revenueBodyHtml()}</div>
    ${financeSettingsModalHtml()}${employeeModalHtml()}${menuConfirmHtml()}`;
}

function validateRevenueRange() {
  const start = $("#revenue-start")?.value || "";
  const end = $("#revenue-end")?.value || "";
  const errorEl = $("#revenue-range-error");
  const button = $("#revenue-apply");
  const invalid = Boolean(start && end && end < start);
  if (errorEl) {
    errorEl.textContent = invalid ? "⚠ Tanggal akhir tidak boleh sebelum tanggal mulai" : "";
    errorEl.classList.toggle("hidden", !invalid);
  }
  if (button) button.disabled = invalid || !start || !end;
  return !invalid;
}

function applyRevenueRange() {
  const start = $("#revenue-start")?.value || "";
  const end = $("#revenue-end")?.value || "";
  if (!start || !end) return;
  if (!validateRevenueRange()) return;
  state.revenueRange = { start_date: start, end_date: end };
  loadFinance();
}

function updateNetPercentagePreview() {
  const input = $("#net-percentage-input");
  const preview = $("#net-percentage-preview");
  if (!input || !preview) return;
  const value = Number(input.value);
  const gross = Number(state.revenue.summary?.gross_total ?? state.revenue.summary?.total ?? 0);
  preview.textContent = input.value !== "" && Number.isFinite(value) && value >= 0 && value <= 100
    ? currency(Math.round(gross * value / 100))
    : "—";
}

async function submitFinanceSettings() {
  const input = $("#net-percentage-input");
  const button = $("#settings-submit");
  const raw = input?.value ?? "";
  const value = Number(raw);
  const errors = {};
  if (raw === "" || Number.isNaN(value)) errors["net-percentage-input"] = "Persentase wajib diisi.";
  else if (value < 0 || value > 100) errors["net-percentage-input"] = "Persentase harus antara 0 sampai 100.";
  applyModalFieldErrors("#settings-modal-body", errors);
  if (Object.keys(errors).length) {
    setBannerError("#settings-modal-error", "Periksa kembali persentase omzet bersih.");
    return;
  }
  setBannerError("#settings-modal-error", "");
  SystemStatus.setButtonBusy(button, true, { label: "Menyimpan..." });
  try {
    const result = await api("/finance/settings", {
      method: "PATCH",
      body: JSON.stringify({ net_revenue_percentage: value })
    });
    state.financeSettings = result || { net_revenue_percentage: value };
    state.settingsModalOpen = false;
    showToast("Persentase omzet bersih diperbarui");
    await loadFinance();
  } catch (error) {
    SystemStatus.setButtonBusy(button, false);
    showToast("Gagal menyimpan pengaturan. Coba lagi.", true);
  }
}

async function submitEmployeeForm() {
  const modal = state.employeeModal;
  if (!modal) return;
  const name = ($("#employee-name")?.value || "").trim();
  const method = $("#employee-method")?.value || "PERCENTAGE";
  const rateRaw = $("#employee-rate")?.value ?? "";
  const rate = Number(rateRaw);
  const status = $("#employee-status")?.value || "ACTIVE";
  const errors = {};
  if (!name) errors["employee-name"] = "Nama karyawan wajib diisi.";
  if (rateRaw === "" || Number.isNaN(rate)) errors["employee-rate"] = "Tarif wajib diisi.";
  else if (rate <= 0) errors["employee-rate"] = "Tarif harus lebih dari 0.";
  else if (method === "PERCENTAGE" && rate > 100) errors["employee-rate"] = "Persentase maksimal 100.";
  applyModalFieldErrors("#employee-modal-body", errors);
  if (Object.keys(errors).length) {
    setBannerError("#employee-modal-error", "Lengkapi data karyawan dengan benar.");
    return;
  }
  setBannerError("#employee-modal-error", "");
  const button = $("#employee-submit");
  SystemStatus.setButtonBusy(button, true, { label: "Menyimpan..." });
  try {
    await api(modal.id ? `/finance/employees/${modal.id}` : "/finance/employees", {
      method: modal.id ? "PUT" : "POST",
      body: JSON.stringify({ name, commission_method: method, commission_rate: rate, status })
    });
    state.employeeModal = null;
    showToast(modal.id ? "Data karyawan diperbarui." : "Karyawan ditambahkan.");
    await loadFinance();
  } catch (error) {
    SystemStatus.setButtonBusy(button, false);
    showToast(error.message || "Gagal menyimpan karyawan. Coba lagi.", true);
  }
}

async function submitCommissionCalculation() {
  if (state.commissionBusy) return;
  const resultEl = $("#commission-result");
  const button = $("#commission-submit");
  const employeeId = Number($("#commission-employee")?.value);
  const period = $("#commission-period")?.value || "";
  const start = $("#commission-start")?.value || "";
  const end = $("#commission-end")?.value || "";
  const showResult = (message, isError) => {
    if (resultEl) {
      resultEl.textContent = message;
      resultEl.classList.toggle("error", Boolean(isError));
      resultEl.classList.remove("hidden");
    }
  };
  if (!employeeId || !period || !start || !end) {
    showResult("Lengkapi karyawan, periode, dan rentang tanggal terlebih dahulu.", true);
    return;
  }
  state.commissionBusy = true;
  SystemStatus.setButtonBusy(button, true, { label: "Menghitung..." });
  try {
    const result = await api("/finance/commissions/calculate", {
      method: "POST",
      body: JSON.stringify({ employee_id: employeeId, period, start_date: start, end_date: end })
    });
    const count = Number(result?.count || 0);
    state.commissionBusy = false;
    if (count === 0) {
      const alreadyRecorded = (state.commissions || []).some((item) =>
        Number(item.employee_id) === employeeId && (item.period || "") === period);
      showResult(alreadyRecorded ? "Komisi untuk pesanan ini sudah pernah dihitung" : "Tidak ada pesanan selesai pada periode ini", true);
      SystemStatus.setButtonBusy(button, false);
      return;
    }
    showResult(`${count} komisi tersimpan · ${currency(result?.total)}`, false);
    showToast("Komisi tersimpan");
    await loadFinance();
  } catch (error) {
    state.commissionBusy = false;
    showResult(error.message || "Gagal menghitung komisi.", true);
    showToast(error.message || "Gagal menghitung komisi.", true);
    SystemStatus.setButtonBusy(button, false);
  }
}

const pageTitles = { dashboard: "Ringkasan", orders: "Pesanan", products: "Menu", inventory: "Bahan Baku", finance: "Keuangan" };
const pageDescriptions = {
  dashboard: "Pantau performa penjualan, pesanan terbaru, dan kesiapan stok dapur.",
  orders: "Kelola konfirmasi pembayaran, status produksi, dan jadwal kirim.",
  products: "Kelola menu, harga, kuota, dan tampilan etalase.",
  inventory: "Pantau stok bahan baku, catat pergerakan, dan hitung kebutuhan resep batch.",
  finance: "Pantau omzet, transaksi, dan komisi."
};

function accessRestrictedPage() {
  return `<div class="access-restricted" role="alert">
    <span class="access-lock" aria-hidden="true">🔒</span>
    <h2>Akses Dibatasi</h2>
    <p>Halaman ini hanya dapat diakses oleh Owner.</p>
    <button class="button-primary" type="button" data-go="dashboard">Kembali ke Ringkasan</button>
  </div>`;
}

function notFoundPage() {
  return `<div class="status-card" role="alert">
    <span class="status-icon" aria-hidden="true">◎</span>
    <h1>Halaman tidak ditemukan</h1>
    <p>Halaman yang Anda tuju tidak tersedia atau sudah dipindahkan.</p>
    <div class="status-actions">
      <button class="button-primary" type="button" data-notfound-home>Kembali ke Beranda</button>
      <button class="button-outline" type="button" data-notfound-login>Masuk Operasional</button>
    </div>
  </div>`;
}

function serverErrorPage() {
  return `<div class="status-card error" role="alert">
    <span class="status-icon" aria-hidden="true">!</span>
    <h1>Terjadi kesalahan pada server</h1>
    <p>Kami tidak dapat memuat data saat ini. Silakan muat ulang halaman.</p>
    <div class="status-actions">
      <button class="button-primary" type="button" data-reload>Muat Ulang</button>
    </div>
  </div>`;
}

/* Layar status penuh untuk 404/500 (di luar app-shell). */
function showSystemPage(markup) {
  let screen = document.getElementById("system-screen");
  if (!screen) {
    screen = document.createElement("main");
    screen.id = "system-screen";
    document.body.appendChild(screen);
  }
  screen.className = "status-view";
  screen.innerHTML = markup;
  $("#storefront").classList.add("hidden");
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.add("hidden");
  window.scrollTo(0, 0);
}

function hideSystemPage() {
  document.getElementById("system-screen")?.remove();
}

/* Perubahan belum disimpan pada form pesanan, resep, atau menu. */
function hasUnsavedChanges() {
  if (state.page === "orders" && state.orderView === "form" && state.orderDirty) return true;
  if (state.page === "products" && state.menuDrawerOpen && state.menuDirty) return true;
  if (state.page === "inventory" && state.inventoryTab === "recipes" && state.recipeDirty) return true;
  return false;
}

function clearUnsavedState() {
  state.orderDirty = false;
  state.menuDirty = false;
  state.recipeDirty = false;
}

/* Tampilkan dialog "Tinggalkan halaman?" sebelum membuang perubahan. */
function guardUnsavedChanges(onProceed) {
  if (!hasUnsavedChanges()) {
    onProceed();
    return;
  }
  SystemStatus.confirmLeave({
    onConfirm: () => {
      clearUnsavedState();
      onProceed();
    }
  });
}

function render() {
  const renderers = { dashboard: renderDashboard, orders: renderOrders, products: renderProducts, inventory: renderInventory, finance: renderFinance };
  const isOrderSubpage = state.page === "orders" && state.orderView !== "list";
  const accessDenied = state.page === "finance" && !isOwner();
  $("#page-label").textContent = accessDenied
    ? "Akses Dibatasi"
    : state.page === "orders" && state.orderView === "form"
    ? state.editingOrderId
      ? `Ubah Pesanan ${orderNumber(state.editingOrderId)}`
      : "Tambah Pesanan"
    : state.page === "orders" && state.orderView === "detail"
      ? state.selectedOrder
        ? `Detail Pesanan ${orderNumber(state.selectedOrder.id)}`
        : "Detail Pesanan"
      : pageTitles[state.page];
  $("#page-description").textContent = accessDenied
    ? "Halaman ini hanya dapat diakses oleh Owner."
    : isOrderSubpage
    ? state.orderView === "form"
      ? "Catat pesanan manual dari WhatsApp atau pelanggan tetap."
      : state.selectedOrder
        ? `Dipesan pada ${orderDateTimeLabel(state.selectedOrder.created_at)}`
        : "Lihat detail dan status pesanan."
    : pageDescriptions[state.page];
  $("#orders-back-button").classList.toggle("hidden", !isOrderSubpage);
  const detailOrder = state.page === "orders" && state.orderView === "detail" ? state.selectedOrder : null;
  const orderStatusBadge = $("#order-page-status");
  orderStatusBadge.innerHTML = detailOrder ? statusPill(detailOrder.status) : "";
  orderStatusBadge.classList.toggle("hidden", !detailOrder);
  $("#order-inventory-badge").classList.toggle("hidden", !detailOrder || detailOrder.inventory_status !== "INSUFFICIENT");
  $("#page-content").innerHTML = accessDenied ? accessRestrictedPage() : renderers[state.page]();
  $$(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.page === state.page));
  const pendingOrderCount = state.orders.filter((order) => order.status === "pending").length;
  const orderBadge = $("#nav-orders-count");
  orderBadge.textContent = pendingOrderCount ? String(pendingOrderCount) : "";
  orderBadge.classList.toggle("hidden", pendingOrderCount === 0);
  bindPageEvents();
}

function setMobileNav(open) {
  const shell = $("#app-shell");
  const toggle = $("#mobile-nav-toggle");
  shell.classList.toggle("sidebar-open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Tutup menu navigasi" : "Buka menu navigasi");
}

function setPage(page) {
  if (!pageTitles[page]) {
    showSystemPage(notFoundPage());
    return;
  }
  guardUnsavedChanges(() => performSetPage(page));
}

function performSetPage(page) {
  hideSystemPage();
  setMobileNav(false);
  state.page = page;
  state.menuDrawerOpen = false;
  state.menuHeroOpen = false;
  state.menuConfirm = null;
  state.stockModal = null;
  state.ingredientModalOpen = false;
  state.recipeConfirm = null;
  state.recipeDirty = false;
  state.settingsModalOpen = false;
  state.employeeModal = null;
  state.commissionBusy = false;
  state.financeError = "";
  if (page === "orders") {
    state.orderView = "list";
    state.activeOrderAction = null;
  }
  render();
  if (page === "dashboard") {
    loadDashboardInsights();
    loadDashboardForecast();
    loadDashboardInsightHistory();
  } else if (page === "orders") {
    loadOrdersList();
  } else if (page === "products") {
    loadProducts();
  } else if (page === "inventory") {
    loadInventory();
  } else if (page === "finance" && isOwner()) {
    loadFinance();
  }
}

async function loadOrdersList() {
  const requestId = ++state.orderRequestId;
  state.orderListLoading = true;
  state.orderListError = "";
  render();
  try {
    state.orders = await api("/orders");
    if (requestId !== state.orderRequestId) return;
    state.orderListLoading = false;
    if (state.page === "orders" && state.orderView === "list") render();
  } catch (error) {
    if (requestId !== state.orderRequestId) return;
    state.orderListLoading = false;
    state.orderListError = error.message || "Daftar pesanan gagal dimuat.";
    if (state.page === "orders" && state.orderView === "list") render();
  }
}

function openOrderForm(orderId = null) {
  state.orderView = "form";
  state.editingOrderId = orderId === null ? null : Number(orderId);
  state.activeOrderAction = null;
  state.orderDirty = false;
  render();
}

function backToOrders() {
  guardUnsavedChanges(() => {
    state.orderView = "list";
    state.editingOrderId = null;
    state.selectedOrder = null;
    state.activeOrderAction = null;
    state.orderListError = "";
    state.orderListLoading = false;
    render();
  });
}

async function openOrderDetail(orderId) {
  const requestId = ++state.orderDetailRequestId;
  state.orderView = "detail";
  state.selectedOrderId = Number(orderId);
  state.selectedOrder = null;
  state.orderDetailLoading = true;
  state.orderDetailError = "";
  state.orderDetailNotFound = false;
  state.activeOrderAction = null;
  render();
  try {
    const order = await api(`/orders/${orderId}`);
    if (requestId !== state.orderDetailRequestId || state.page !== "orders" || state.orderView !== "detail") return;
    state.selectedOrder = order;
    state.orderDetailLoading = false;
    render();
  } catch (error) {
    if (requestId !== state.orderDetailRequestId || state.page !== "orders" || state.orderView !== "detail") return;
    state.orderDetailLoading = false;
    state.orderDetailNotFound = error.status === 404;
    state.orderDetailError = error.status === 404 ? "" : error.message;
    render();
  }
}

function openOrderAction(orderId, status) {
  if (state.activeOrderAction?.loading) return;
  state.activeOrderAction = { orderId: Number(orderId), status, loading: false, error: "" };
  render();
}

async function submitOrderAction() {
  const action = state.activeOrderAction;
  if (!action || action.loading) return;
  const cancellationReason = action.status === "cancelled"
    ? $("#cancel-order-reason")?.value.trim() || ""
    : "";
  action.loading = true;
  action.error = "";
  render();
  let updatedOrder;
  try {
    const body = { status: action.status };
    if (action.status === "cancelled") {
      body.cancellation_reason = cancellationReason;
    }
    await api(`/orders/${action.orderId}/status`, {
      method: "PATCH",
      body: JSON.stringify(body)
    });
    state.activeOrderAction = null;
    await refresh();
  } catch (error) {
    if (state.activeOrderAction && !state.activeOrderAction.loading) {
      state.activeOrderAction.loading = false;
      state.activeOrderAction.error = error.message || "Status pesanan gagal diperbarui.";
      render();
    } else {
      showToast(`Status pesanan diperbarui, tetapi daftar terbaru gagal dimuat: ${error.message}`, true);
    }
    return;
  }
  updatedOrder = state.orders.find((item) => Number(item.id) === action.orderId);
  if (state.orderView === "detail" && updatedOrder) {
    state.selectedOrder = updatedOrder;
    render();
  }
  const messages = {
    confirmed: "Pesanan dikonfirmasi.",
    completed: `Pesanan ${orderNumber(action.orderId)} ditandai selesai.`,
    cancelled: "Pesanan dibatalkan. Kuota dan stok yang telah digunakan dikembalikan."
  };
  showToast(messages[action.status] || "Status pesanan diperbarui.");
  if (action.status === "confirmed" && updatedOrder?.inventory_status === "INSUFFICIENT") {
    showToast("Pesanan terkonfirmasi. Stok bahan kurang dan perlu pengadaan.", true);
  }
}

async function refresh() {
  await loadData();
  render();
}

async function loadProducts() {
  const requestId = ++state.productsRequestId;
  state.productsLoading = true;
  state.productsError = "";
  render();
  try {
    const products = await api("/products");
    if (requestId !== state.productsRequestId) return;
    state.products = products || [];
    state.productsLoading = false;
  } catch (error) {
    if (requestId !== state.productsRequestId) return;
    state.productsLoading = false;
    state.productsError = error.message || "Gagal memuat menu.";
  }
  if (state.page === "products") render();
}

async function loadInventory() {
  const requestId = ++state.inventoryRequestId;
  state.ingredientsLoading = true;
  state.movementsLoading = true;
  state.ingredientsError = "";
  state.movementsError = "";
  render();
  const [ingredientsResult, movementsResult, recipesResult] = await Promise.allSettled([
    api("/inventory/ingredients"),
    api("/inventory/movements"),
    api("/inventory/recipes")
  ]);
  if (requestId !== state.inventoryRequestId) return;
  if (ingredientsResult.status === "fulfilled") {
    state.ingredients = ingredientsResult.value || [];
    state.ingredientsError = "";
  } else {
    state.ingredientsError = ingredientsResult.reason?.message || "Gagal memuat data bahan.";
  }
  state.ingredientsLoading = false;
  if (movementsResult.status === "fulfilled") {
    state.movements = movementsResult.value || [];
    state.movementsError = "";
  } else {
    state.movementsError = movementsResult.reason?.message || "Gagal memuat riwayat.";
  }
  state.movementsLoading = false;
  if (recipesResult.status === "fulfilled") state.recipes = recipesResult.value || [];
  if (state.page === "inventory") render();
}

function editOrder(orderId) {
  if (!state.orders.some((item) => Number(item.id) === Number(orderId))) return;
  openOrderForm(orderId);
}

function openProductDrawer(productId = null) {
  state.menuDrawerOpen = true;
  state.editingProductId = productId;
  state.menuDirty = false;
  render();
}

function closeProductDrawer() {
  guardUnsavedChanges(() => {
    state.menuDrawerOpen = false;
    state.editingProductId = null;
    if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
    productPreviewObjectUrl = null;
    render();
  });
}

function openHeroModal() {
  state.menuHeroOpen = true;
  render();
}

function closeHeroModal() {
  state.menuHeroOpen = false;
  if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
  heroPreviewObjectUrl = null;
  render();
}

function openMenuConfirm(config) {
  state.menuConfirm = { ...config, busy: false };
  render();
}

function closeMenuConfirm() {
  state.menuConfirm = null;
  render();
}

function updateMenuTable() {
  const body = $("#menu-body");
  if (body) body.innerHTML = menuBodyHtml();
}

function setBannerError(selector, message) {
  const banner = $(selector);
  if (!banner) return;
  banner.textContent = message ? `⚠ ${message}` : "";
  banner.classList.toggle("hidden", !message);
}

function applyMenuFieldErrors(errors) {
  const form = $("#product-form");
  if (!form) return;
  $$(".menu-field", form).forEach((field) => {
    field.classList.remove("invalid");
    $(".field-error", field)?.remove();
  });
  Object.entries(errors).forEach(([name, message]) => {
    const field = form.elements.namedItem(name)?.closest(".menu-field");
    if (!field) return;
    field.classList.add("invalid");
    field.insertAdjacentHTML("beforeend", `<span class="field-error">${escapeHtml(message)}</span>`);
  });
}

async function submitProductForm() {
  const form = $("#product-form");
  if (!form) return;
  const data = new FormData(form);
  const text = (key) => String(data.get(key) || "").trim();
  const errors = {};
  if (!text("name")) errors.name = "Nama menu wajib diisi.";
  if (!text("category")) errors.category = "Kategori wajib diisi.";
  if (text("selling_price") === "" || Number(text("selling_price")) < 0) errors.selling_price = "Harga wajib diisi.";
  if (text("quota_limit") === "" || Number(text("quota_limit")) < 0) errors.quota_limit = "Kuota harian wajib diisi.";
  applyMenuFieldErrors(errors);
  if (Object.keys(errors).length) {
    setBannerError("#menu-drawer-error", "Lengkapi data menu dengan benar.");
    return;
  }
  setBannerError("#menu-drawer-error", "");
  const editing = Boolean(state.editingProductId);
  const payload = new FormData();
  ["name", "category", "description", "selling_price", "quota_limit"].forEach((key) => payload.append(key, data.get(key) || ""));
  const image = data.get("image");
  if (image && image.size > 0) payload.append("image", image);
  const submit = $("#product-submit");
  SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
  try {
    await api(editing ? `/products/${state.editingProductId}` : "/products", {
      method: editing ? "PUT" : "POST", body: payload
    });
    state.menuDrawerOpen = false;
    state.editingProductId = null;
    if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
    productPreviewObjectUrl = null;
    showToast(editing ? "Menu berhasil diperbarui." : "Menu berhasil ditambahkan.");
    await refresh();
  } catch (error) {
    SystemStatus.setButtonBusy(submit, false);
    setBannerError("#menu-drawer-error", error.message || "Menu gagal disimpan.");
    showToast(error.message || "Menu gagal disimpan.", true);
  }
}

async function submitHeroImage() {
  const input = $("#hero-image");
  const file = input?.files?.[0];
  if (!file) {
    showToast("Pilih foto utama terlebih dahulu.", true);
    return;
  }
  const payload = new FormData();
  payload.append("image", file);
  const submit = $("#hero-submit");
  SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
  try {
    await api("/storefront/hero-image", { method: "PUT", body: payload });
    state.menuHeroOpen = false;
    if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
    heroPreviewObjectUrl = null;
    showToast("Foto utama beranda berhasil diperbarui.");
    await refresh();
  } catch (error) {
    SystemStatus.setButtonBusy(submit, false);
    setBannerError("#menu-hero-error", error.message || "Foto utama gagal disimpan.");
    showToast(error.message || "Foto utama gagal disimpan.", true);
  }
}

async function runMenuConfirm() {
  const confirm = state.menuConfirm;
  if (!confirm || confirm.busy) return;
  confirm.busy = true;
  const button = $("[data-confirm-menu]");
  SystemStatus.setButtonBusy(button, true, { label: "Memproses..." });
  try {
    await confirm.run();
    state.menuConfirm = null;
    if (state.page === "finance") await loadFinance();
    else await refresh();
  } catch (error) {
    confirm.busy = false;
    SystemStatus.setButtonBusy(button, false);
    showToast(error.message, true);
  }
}

function recipeEditorRows() {
  const container = $("#recipe-lines");
  if (!container) return [];
  return $$(".recipe-line", container).map((row) => {
    const ingredientId = Number($(".recipe-ingredient", row).value);
    const ingredient = state.ingredients.find((item) => Number(item.id) === ingredientId);
    const unitEl = $(".recipe-unit", row);
    if (unitEl) unitEl.textContent = ingredient?.unit || "";
    const quantity = Number($(".recipe-quantity", row).value);
    return { ingredient, quantity: Number.isFinite(quantity) ? quantity : 0 };
  }).filter((row) => row.ingredient);
}

function updateRecipeRequirements() {
  const container = $("#recipe-requirements");
  if (!container) return;
  const batch = Math.max(1, Number($("#recipe-batch")?.value) || 14);
  const target = Math.max(0, Number($("#recipe-target")?.value) || 0);
  const rows = recipeEditorRows();
  if (!rows.length) {
    container.innerHTML = '<p class="recipe-empty">Kalkulator aktif setelah resep memiliki minimal 1 bahan.</p>';
    return;
  }
  if (!(target > 0)) {
    container.innerHTML = '<p class="recipe-empty">Masukkan target produksi untuk melihat kebutuhan bahan.</p>';
    return;
  }
  let shortages = 0;
  const amount = (value) => Number(value).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  const items = rows.map((row) => {
    const required = (target / batch) * row.quantity;
    const available = Number(row.ingredient.stock);
    const enough = available >= required;
    if (!enough) shortages += 1;
    const unit = escapeHtml(row.ingredient.unit);
    return `<li class="recipe-need-row">
      <div><strong>${escapeHtml(row.ingredient.name)}</strong><small>${amount(required)} ${unit} · stok ${amount(available)} ${unit}</small></div>
      ${enough
        ? '<span class="status status-active">Cukup</span>'
        : `<span class="status status-shortage">Stok Kurang ${amount(required - available)} ${unit}</span>`}
    </li>`;
  }).join("");
  container.innerHTML = `<ul class="recipe-need-list">${items}</ul>
    ${shortages
      ? `<p class="recipe-alert">${shortages} bahan tidak mencukupi</p>`
      : '<p class="recipe-alert ok">Semua bahan mencukupi</p>'}
    <p class="recipe-hint">Perhitungan: kebutuhan = target produksi ÷ jumlah per batch × takaran bahan.</p>`;
}

function addRecipeLine() {
  const container = $("#recipe-lines");
  if (!container) return;
  $(".recipe-empty", container)?.remove();
  container.insertAdjacentHTML("beforeend", recipeLineHtml());
  state.recipeDirty = true;
  updateRecipeRequirements();
}

function setStockFieldError(message) {
  const field = $("#stock-quantity-field");
  const error = field ? $(".field-error", field) : null;
  if (field) field.classList.toggle("invalid", Boolean(message));
  if (error) {
    error.textContent = message || "";
    error.classList.toggle("hidden", !message);
  }
}

async function submitStockUpdate() {
  const modal = state.stockModal;
  if (!modal || modal.busy) return;
  const ingredient = state.ingredients.find((item) => Number(item.id) === Number(modal.ingredientId));
  const quantityInput = $("#stock-quantity");
  if (!ingredient || !quantityInput) return;
  const raw = quantityInput.value.trim();
  const quantity = Number(raw);
  setStockFieldError("");
  setBannerError("#stock-modal-error", "");
  if (raw === "" || !Number.isFinite(quantity) || quantity <= 0) {
    setStockFieldError("Wajib diisi · Jumlah harus lebih dari 0.");
    return;
  }
  if (modal.type === "OUT" && quantity > Number(ingredient.stock)) {
    setStockFieldError(`Jumlah melebihi stok awal (${Number(ingredient.stock).toLocaleString("id-ID")} ${ingredient.unit}).`);
    return;
  }
  const submit = $("#stock-submit");
  modal.busy = true;
  SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
  try {
    await api(`/inventory/ingredients/${ingredient.id}/stock`, {
      method: "PATCH",
      body: JSON.stringify({ type: modal.type, quantity, reason: $("#stock-reason")?.value.trim() || "" })
    });
    state.stockModal = null;
    showToast(`Stok ${ingredient.name} diperbarui.`);
    await refresh();
  } catch (error) {
    modal.busy = false;
    SystemStatus.setButtonBusy(submit, false);
    setBannerError("#stock-modal-error", error.message || "Gagal memperbarui stok, Coba lagi.");
    showToast(error.message || "Gagal memperbarui stok, Coba lagi.", true);
  }
}

function applyIngredientErrors(errors) {
  const scope = $("#ingredient-modal-body");
  if (!scope) return;
  $$(".menu-field", scope).forEach((field) => {
    field.classList.remove("invalid");
    $(".field-error", field)?.remove();
  });
  Object.entries(errors).forEach(([id, message]) => {
    const field = $(`#${id}`)?.closest(".menu-field");
    if (!field) return;
    field.classList.add("invalid");
    field.insertAdjacentHTML("beforeend", `<span class="field-error">${escapeHtml(message)}</span>`);
  });
}

async function submitIngredient() {
  if (!state.ingredientModalOpen) return;
  const nameInput = $("#ingredient-name");
  if (!nameInput) return;
  const name = nameInput.value.trim();
  const stock = Number($("#ingredient-stock")?.value || 0);
  const minimum = Number($("#ingredient-minimum")?.value || 0);
  const errors = {};
  if (!name) {
    errors["ingredient-name"] = "Wajib diisi";
  } else if (state.ingredients.some((item) => String(item.name).trim().toLowerCase() === name.toLowerCase())) {
    errors["ingredient-name"] = "Bahan dengan nama ini sudah ada";
  }
  if (stock < 0) errors["ingredient-stock"] = "Stok tidak boleh negatif";
  if (minimum < 0) errors["ingredient-minimum"] = "Stok tidak boleh negatif";
  applyIngredientErrors(errors);
  setBannerError("#ingredient-modal-error", "");
  if (Object.keys(errors).length) {
    if (errors["ingredient-name"]) nameInput.focus();
    return;
  }
  const submit = $("#ingredient-submit");
  SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
  try {
    await api("/inventory/ingredients", {
      method: "POST",
      body: JSON.stringify({
        name,
        unit: $("#ingredient-unit")?.value || "kg",
        stock,
        minimum_stock: minimum
      })
    });
    state.ingredientModalOpen = false;
    showToast("Bahan berhasil ditambahkan.");
    await refresh();
  } catch (error) {
    SystemStatus.setButtonBusy(submit, false);
    setBannerError("#ingredient-modal-error", error.message || "Gagal menambahkan bahan. Coba lagi.");
    showToast("Gagal menambahkan bahan. Coba lagi.", true);
  }
}

function setRecipeLineError(line) {
  $(".field-error", line)?.remove();
  const select = $(".recipe-ingredient", line);
  const quantity = $(".recipe-quantity", line);
  select?.classList.remove("invalid");
  quantity?.classList.remove("invalid");
  const messages = [];
  if (!select || !select.value) {
    select?.classList.add("invalid");
    messages.push("Pilih bahan");
  }
  const raw = quantity?.value.trim() ?? "";
  if (!(Number(raw) > 0)) {
    quantity?.classList.add("invalid");
    messages.push("Takaran harus lebih dari 0.");
  }
  if (messages.length) line.insertAdjacentHTML("beforeend", `<span class="field-error">${escapeHtml(messages.join(" · "))}</span>`);
  return messages.length > 0;
}

async function submitRecipe() {
  const productId = selectedRecipeProductId();
  if (!productId) return;
  const batch = Math.max(1, Number($("#recipe-batch")?.value) || 14);
  const container = $("#recipe-lines");
  const lines = container ? $$(".recipe-line", container) : [];
  if (!lines.length) {
    showToast("Tambahkan minimal satu bahan pada resep.", true);
    return;
  }
  if (lines.some((line) => setRecipeLineError(line))) return;
  const recipes = lines.map((line) => {
    const ingredient = state.ingredients.find((item) => Number(item.id) === Number($(".recipe-ingredient", line).value));
    return {
      ingredient_id: Number(ingredient.id),
      batch_quantity: batch,
      ingredient_quantity: Number($(".recipe-quantity", line).value),
      unit: ingredient.unit
    };
  });
  const submit = $("#recipe-submit");
  SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
  try {
    await api(`/inventory/products/${productId}/recipes`, { method: "PUT", body: JSON.stringify({ recipes }) });
    state.recipeDirty = false;
    showToast("Resep berhasil disimpan.");
    await refresh();
  } catch (error) {
    SystemStatus.setButtonBusy(submit, false);
    showToast("Gagal menyimpan resep. Coba lagi.", true);
  }
}

function bindPageEvents() {
  $$("[data-go]").forEach((button) => button.addEventListener("click", () => setPage(button.dataset.go)));

  const menuSearch = $("#menu-search");
  if (menuSearch) menuSearch.addEventListener("input", () => {
    state.menuSearch = menuSearch.value;
    updateMenuTable();
  });
  const menuFilter = $("#menu-category-filter");
  if (menuFilter) menuFilter.addEventListener("change", () => {
    state.menuCategoryFilter = menuFilter.value;
    updateMenuTable();
  });

  const heroImageInput = $("#hero-image");
  if (heroImageInput) heroImageInput.addEventListener("change", () => {
    const file = heroImageInput.files[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      heroImageInput.value = "";
      showToast("Pilih foto JPG, PNG, atau WebP dengan ukuran maksimal 2 MB.", true);
      return;
    }
    if (heroPreviewObjectUrl) URL.revokeObjectURL(heroPreviewObjectUrl);
    heroPreviewObjectUrl = URL.createObjectURL(file);
    const preview = $("#hero-image-preview");
    if (preview) preview.innerHTML = `<img src="${heroPreviewObjectUrl}" alt="Pratinjau foto utama">`;
    setBannerError("#menu-hero-error", "");
  });

  const orderForm = $("#order-form");
  if (orderForm) {
    updateOrderFormPreview();
    orderForm.addEventListener("input", () => { state.orderDirty = true; });
    orderForm.addEventListener("change", () => { state.orderDirty = true; });
    $("#delivery-date-input").addEventListener("change", updateOrderFormPreview);
    $$("[data-schedule-date]").forEach((button) => button.addEventListener("click", () => {
      $("#delivery-date-input").value = button.dataset.scheduleDate;
      updateOrderFormPreview();
    }));
    $("#add-line").addEventListener("click", () => {
      $("#line-items").insertAdjacentHTML("beforeend", lineItemHtml());
      updateOrderFormPreview();
    });
    $("#line-items").addEventListener("click", (event) => {
      if (event.target.closest(".remove-line")) {
        const rows = $$(".line-item", $("#line-items"));
        if (rows.length === 1) return;
        event.target.closest(".line-item").remove();
        updateOrderFormPreview();
      }
    });
    $("#line-items").addEventListener("change", updateOrderFormPreview);
    $("#line-items").addEventListener("input", updateOrderFormPreview);
    orderForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const feedback = $("#order-form-feedback");
      const controls = [...orderForm.querySelectorAll("input, select")];
      controls.forEach((control) => control.removeAttribute("aria-invalid"));
      const form = new FormData(orderForm);
      const itemTotals = new Map();
      const lineRows = $$(".line-item", $("#line-items"));
      lineRows.forEach((row) => {
        const productId = Number($(".line-product", row).value);
        const quantity = Number($(".line-quantity", row).value);
        if (productId > 0 && Number.isInteger(quantity) && quantity > 0) {
          itemTotals.set(productId, (itemTotals.get(productId) || 0) + quantity);
        }
      });
      const items = [...itemTotals].map(([product_id, quantity]) => ({ product_id, quantity }));
      const invalid = controls.find((control) => !control.checkValidity());
      const invalidLine = lineRows.find((row) =>
        !$(".line-product", row).value || !$(".line-quantity", row).checkValidity()
      );
      if (!String(form.get("customer_name") || "").trim() || invalid || invalidLine || !items.length) {
        feedback.textContent = !String(form.get("customer_name") || "").trim()
          ? "Nama pelanggan wajib diisi."
          : !form.get("delivery_date")
            ? "Pilih tanggal pengiriman."
            : invalidLine ? "Pilih menu dan jumlah yang valid pada setiap baris."
              : !items.length ? "Minimal satu menu harus dipilih." : "Periksa kembali data pesanan.";
        feedback.classList.remove("hidden");
        const field = !String(form.get("customer_name") || "").trim()
          ? orderForm.elements.namedItem("customer_name")
          : invalid || (invalidLine && $(".line-product", invalidLine));
        if (field) {
          field.setAttribute("aria-invalid", "true");
          field.focus();
        }
        return;
      }
      const submit = $("#order-submit");
      const wasEdit = state.editingOrderId !== null;
      SystemStatus.setButtonBusy(submit, true, { label: "Menyimpan..." });
      SystemStatus.showLoading("Menyimpan pesanan...");
      feedback.classList.add("hidden");
      try {
        await api(state.editingOrderId ? `/orders/${state.editingOrderId}` : "/orders", {
          method: state.editingOrderId ? "PUT" : "POST",
          body: JSON.stringify({
            customer_name: form.get("customer_name"),
            customer_phone: form.get("customer_phone") || "",
            delivery_address: form.get("delivery_address") || "",
            order_date: form.get("order_date"),
            delivery_date: form.get("delivery_date"),
            delivery_method: form.get("delivery_method"),
            status: form.get("status"),
            notes: form.get("notes") || "",
            items
          })
        });
        state.editingOrderId = null;
        state.orderView = "list";
        await refresh();
        showToast(wasEdit ? "Pesanan berhasil diperbarui." : "Pesanan berhasil disimpan.");
      } catch (error) {
        if (error.status === 409) {
          feedback.innerHTML = `<strong>Kuota tidak mencukupi</strong><span>${escapeHtml(error.message)}</span>
            <button type="button" class="button-primary" data-quota-action="next">Pindah ke ${dateLabel(scheduledDates()[1])}</button>
            <button type="button" class="button-outline" data-quota-action="quantity">Kurangi Jumlah</button>`;
        } else {
          feedback.textContent = error.message || "Gagal menyimpan pesanan. Silakan coba lagi.";
        }
        feedback.classList.remove("hidden");
        showToast(error.message || "Gagal menyimpan pesanan.", true);
      } finally {
        SystemStatus.hideLoading();
        SystemStatus.setButtonBusy($("#order-submit"), false);
      }
    });
  }

  const orderSearch = $("#order-search");
  if (orderSearch) orderSearch.addEventListener("input", () => {
    state.orderSearch = orderSearch.value;
    state.orderPage = 1;
    updateOrderListResult();
  });
  const orderDateFilter = $("#order-date-filter");
  if (orderDateFilter) orderDateFilter.addEventListener("change", () => {
    state.orderDateFilter = orderDateFilter.value;
    state.orderPage = 1;
    updateOrderListResult();
  });

  const productForm = $("#product-form");
  if (productForm) {
    productForm.addEventListener("input", () => { state.menuDirty = true; });
    productForm.addEventListener("change", () => { state.menuDirty = true; });
    productForm.addEventListener("submit", (event) => {
      event.preventDefault();
      submitProductForm();
    });
    const productImage = $("#product-image");
    if (productImage) productImage.addEventListener("change", () => {
      const file = productImage.files[0];
      if (!file) return;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
        productImage.value = "";
        showToast("Pilih foto JPG, PNG, atau WebP dengan ukuran maksimal 2 MB.", true);
        return;
      }
      if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
      productPreviewObjectUrl = URL.createObjectURL(file);
      const preview = $("#product-image-preview");
      if (preview) {
        preview.innerHTML = `<img src="${productPreviewObjectUrl}" alt="Pratinjau foto menu">`;
        preview.classList.remove("hidden");
      }
    });
  }

  const recipeProduct = $("#recipe-product");
  if (recipeProduct) recipeProduct.addEventListener("change", () => {
    state.recipeProductId = Number(recipeProduct.value);
    state.recipeDirty = false;
    render();
  });
  const recipeChanged = () => {
    state.recipeDirty = true;
    updateRecipeRequirements();
  };
  const recipeLines = $("#recipe-lines");
  if (recipeLines) {
    recipeLines.addEventListener("input", recipeChanged);
    recipeLines.addEventListener("change", recipeChanged);
    recipeLines.addEventListener("click", (event) => {
      if (!event.target.closest(".remove-line")) return;
      event.target.closest(".recipe-line")?.remove();
      state.recipeDirty = true;
      updateRecipeRequirements();
    });
  }
  const recipeBatch = $("#recipe-batch");
  if (recipeBatch) recipeBatch.addEventListener("input", recipeChanged);
  const recipeTarget = $("#recipe-target");
  if (recipeTarget) {
    recipeTarget.addEventListener("input", () => {
      state.recipeTarget = Number(recipeTarget.value) || 0;
      updateRecipeRequirements();
    });
    updateRecipeRequirements();
  }

  const revenueStart = $("#revenue-start");
  const revenueEnd = $("#revenue-end");
  if (revenueStart && revenueEnd) {
    const onRangeChange = () => validateRevenueRange();
    revenueStart.addEventListener("input", onRangeChange);
    revenueEnd.addEventListener("input", onRangeChange);
    validateRevenueRange();
  }

  const netPercentageInput = $("#net-percentage-input");
  if (netPercentageInput) {
    netPercentageInput.addEventListener("input", updateNetPercentagePreview);
    updateNetPercentagePreview();
  }

  const insightsButton = $("#generate-insights");
  if (insightsButton) insightsButton.addEventListener("click", loadDashboardInsights);

  const forecastButton = $("#generate-forecast");
  if (forecastButton) forecastButton.addEventListener("click", loadDashboardForecast);

  $("#page-content").onclick = async (event) => {
    if (event.target.closest("[data-load-more-insight-history]")) {
      loadDashboardInsightHistory(true);
      return;
    }
    if (event.target.closest("[data-retry-insight-history]")) {
      loadDashboardInsightHistory();
      return;
    }
    if (event.target.closest("[data-new-order]")) {
      openOrderForm();
      return;
    }
    if (event.target.closest("[data-orders-back]")) {
      backToOrders();
      return;
    }
    if (event.target.closest("[data-retry-orders]")) {
      loadOrdersList();
      return;
    }
    if (event.target.closest("[data-retry-order-detail]")) {
      openOrderDetail(state.selectedOrderId);
      return;
    }
    if (event.target.closest("[data-order-filter]")) {
      state.orderStatusFilter = event.target.closest("[data-order-filter]").dataset.orderFilter;
      state.orderPage = 1;
      render();
      return;
    }
    const pageButton = event.target.closest("[data-order-page]");
    if (pageButton) {
      state.orderPage = Number(pageButton.dataset.orderPage);
      updateOrderListResult();
      return;
    }
    if (event.target.closest("[data-clear-order-filters]")) {
      state.orderSearch = "";
      state.orderStatusFilter = "";
      state.orderDateFilter = "all";
      state.orderPage = 1;
      render();
      return;
    }
    const retryProofButton = event.target.closest("[data-retry-proof]");
    if (retryProofButton) {
      showPaymentProof(retryProofButton.dataset.retryProof);
      return;
    }
    if (event.target.closest("[data-close-order-action]") ||
        (event.target.classList.contains("order-action-backdrop") && state.activeOrderAction)) {
      if (state.activeOrderAction?.loading) return;
      state.activeOrderAction = null;
      render();
      return;
    }
    if (event.target.closest("[data-submit-order-action]")) {
      submitOrderAction();
      return;
    }
    const nextOrderStatus = event.target.closest("[data-order-status]");
    if (nextOrderStatus) {
      openOrderAction(nextOrderStatus.dataset.orderStatus, nextOrderStatus.dataset.nextStatus);
      return;
    }
    const detailButton = event.target.closest("[data-order-detail]");
    if (detailButton) {
      openOrderDetail(detailButton.dataset.orderDetail);
      return;
    }
    const editOrderButton = event.target.closest("[data-edit-order]");
    if (editOrderButton) {
      editOrder(editOrderButton.dataset.editOrder);
      return;
    }
    const proofButton = event.target.closest("[data-payment-proof]");
    if (proofButton) {
      showPaymentProof(proofButton.dataset.paymentProof);
      return;
    }
    const quotaAction = event.target.closest("[data-quota-action]");
    if (quotaAction) {
      if (quotaAction.dataset.quotaAction === "next") {
        $("#delivery-date-input").value = scheduledDates()[1];
        updateOrderFormPreview();
      } else {
        $(".line-quantity")?.focus();
      }
      return;
    }

    if (event.target.closest("[data-reload-products]")) {
      loadProducts();
      return;
    }
    if (event.target.closest("[data-reset-menu-filter]")) {
      state.menuSearch = "";
      state.menuCategoryFilter = "";
      const search = $("#menu-search");
      if (search) search.value = "";
      const filter = $("#menu-category-filter");
      if (filter) filter.value = "";
      updateMenuTable();
      return;
    }
    if (event.target.closest("[data-open-product-drawer]")) {
      openProductDrawer(null);
      return;
    }
    if (event.target.closest("[data-close-drawer]")) {
      closeProductDrawer();
      return;
    }
    if (event.target.closest("#open-product-drawer")) {
      openProductDrawer(null);
      return;
    }
    if (event.target.closest("#open-hero-modal")) {
      openHeroModal();
      return;
    }
    if (event.target.closest("[data-close-hero]")) {
      closeHeroModal();
      return;
    }
    if (event.target.closest("#hero-submit")) {
      submitHeroImage();
      return;
    }
    if (event.target.closest("#product-submit")) {
      submitProductForm();
      return;
    }
    if (event.target.closest("#remove-hero-image")) {
      openMenuConfirm({
        title: "Hapus foto utama?",
        description: "Beranda etalase akan menampilkan “gambar kosong” hingga foto baru diunggah.",
        confirmLabel: "Hapus",
        danger: true,
        run: async () => {
          await api("/storefront/hero-image", { method: "DELETE" });
          state.menuHeroOpen = false;
          showToast("Foto utama dihapus.");
        }
      });
      return;
    }
    if (event.target.closest("[data-cancel-confirm]")) {
      closeMenuConfirm();
      return;
    }
    if (event.target.closest("[data-confirm-menu]")) {
      runMenuConfirm();
      return;
    }
    const editProductButton = event.target.closest("[data-edit-product]");
    if (editProductButton) {
      openProductDrawer(editProductButton.dataset.editProduct);
      return;
    }
    const toggleProductButton = event.target.closest("[data-toggle-product]");
    if (toggleProductButton) {
      const product = state.products.find((item) => Number(item.id) === Number(toggleProductButton.dataset.toggleProduct));
      if (!product) return;
      if (product.status === "ACTIVE") {
        openMenuConfirm({
          title: `Nonaktifkan ${product.name}?`,
          description: "Menu ini tidak akan bisa dipilih pada pesanan baru. Pesanan yang sudah tercatat tetap diproses seperti biasa.",
          confirmLabel: "Nonaktifkan",
          danger: true,
          run: async () => {
            await api(`/products/${product.id}`, { method: "DELETE" });
            showToast(`${product.name} dinonaktifkan.`);
          }
        });
      } else {
        openMenuConfirm({
          title: `Aktifkan kembali ${product.name}?`,
          description: "Menu akan tampil kembali di etalase dan dapat dipilih pelanggan pada pesanan baru.",
          confirmLabel: "Aktifkan kembali",
          danger: false,
          run: async () => {
            await api(`/products/${product.id}`, {
              method: "PUT",
              body: JSON.stringify({
                name: product.name, category: product.category, description: product.description || "",
                selling_price: product.selling_price, quota_limit: product.quota_limit, status: "ACTIVE"
              })
            });
            showToast(`${product.name} diaktifkan kembali.`);
          }
        });
      }
      return;
    }

    const inventoryTabButton = event.target.closest("[data-inventory-tab]");
    if (inventoryTabButton) {
      const tab = inventoryTabButton.dataset.inventoryTab;
      if (state.inventoryTab === "recipes" && tab !== "recipes" && state.recipeDirty) {
        state.recipeConfirm = { tab };
        render();
        return;
      }
      state.inventoryTab = tab;
      if (tab !== "recipes") state.recipeDirty = false;
      render();
      return;
    }
    if (event.target.closest("[data-reload-inventory]")) {
      loadInventory();
      return;
    }
    if (event.target.closest("[data-cancel-recipe-confirm]")) {
      state.recipeConfirm = null;
      render();
      return;
    }
    if (event.target.closest("[data-confirm-recipe]")) {
      state.inventoryTab = state.recipeConfirm?.tab || "stock";
      state.recipeConfirm = null;
      state.recipeDirty = false;
      render();
      return;
    }
    if (event.target.closest("[data-open-ingredient-modal]")) {
      state.ingredientModalOpen = true;
      render();
      return;
    }
    if (event.target.closest("[data-close-ingredient]")) {
      state.ingredientModalOpen = false;
      render();
      return;
    }
    if (event.target.closest("#ingredient-submit")) {
      submitIngredient();
      return;
    }
    const updateStockButton = event.target.closest("[data-update-stock]");
    if (updateStockButton) {
      state.stockModal = { ingredientId: Number(updateStockButton.dataset.updateStock), type: "IN", busy: false };
      render();
      return;
    }
    if (event.target.closest("[data-close-stock]")) {
      if (state.stockModal?.busy) return;
      state.stockModal = null;
      render();
      return;
    }
    const stockTypeButton = event.target.closest("[data-stock-type]");
    if (stockTypeButton && state.stockModal) {
      state.stockModal.type = stockTypeButton.dataset.stockType;
      $$("[data-stock-type]").forEach((button) => button.classList.toggle("active", button === stockTypeButton));
      const label = $("#stock-quantity-label");
      if (label) {
        const unit = label.dataset.unit || "";
        label.textContent = state.stockModal.type === "ADJUSTMENT" ? `Jumlah stok baru (${unit})` : `Jumlah (${unit})`;
      }
      return;
    }
    if (event.target.closest("#stock-submit")) {
      submitStockUpdate();
      return;
    }
    if (event.target.closest("[data-add-recipe-line]")) {
      addRecipeLine();
      return;
    }
    if (event.target.closest("#recipe-submit")) {
      submitRecipe();
      return;
    }

    const financeTabButton = event.target.closest("[data-finance-tab]");
    if (financeTabButton) {
      state.financeTab = financeTabButton.dataset.financeTab;
      state.financeError = "";
      render();
      return;
    }
    if (event.target.closest("[data-reload-finance]")) {
      loadFinance();
      return;
    }
    if (event.target.closest("[data-apply-revenue]")) {
      applyRevenueRange();
      return;
    }
    if (event.target.closest("[data-open-settings-modal]")) {
      state.settingsModalOpen = true;
      render();
      return;
    }
    if (event.target.closest("[data-close-settings-modal]")) {
      state.settingsModalOpen = false;
      render();
      return;
    }
    if (event.target.closest("#settings-submit")) {
      submitFinanceSettings();
      return;
    }
    if (event.target.closest("[data-open-employee-modal]")) {
      state.employeeModal = { id: null, name: "", commission_method: "PERCENTAGE", commission_rate: "", status: "ACTIVE" };
      render();
      return;
    }
    if (event.target.closest("[data-close-employee-modal]")) {
      state.employeeModal = null;
      render();
      return;
    }
    const editEmployeeButton = event.target.closest("[data-edit-employee]");
    if (editEmployeeButton) {
      const employee = state.employees.find((item) => Number(item.id) === Number(editEmployeeButton.dataset.editEmployee));
      if (!employee) return;
      state.employeeModal = {
        id: employee.id,
        name: employee.name,
        commission_method: employee.commission_method || "PERCENTAGE",
        commission_rate: employee.commission_rate,
        status: employee.status || "ACTIVE"
      };
      render();
      return;
    }
    if (event.target.closest("#employee-submit")) {
      submitEmployeeForm();
      return;
    }
    if (event.target.closest("#commission-submit")) {
      submitCommissionCalculation();
      return;
    }
    const markPaidButton = event.target.closest("[data-mark-paid]");
    if (markPaidButton) {
      const commission = state.commissions.find((item) => Number(item.id) === Number(markPaidButton.dataset.markPaid));
      if (!commission) return;
      openMenuConfirm({
        title: "Tandai komisi sebagai dibayar?",
        description: `${commission.employee_name} · periode ${commission.period || "—"} · ${currency(commission.commission_value)}`,
        confirmLabel: "Tandai Dibayar",
        run: async () => {
          await api(`/finance/commissions/${commission.id}/payment`, {
            method: "PATCH",
            body: JSON.stringify({ payment_status: "PAID" })
          });
          showToast("Komisi ditandai dibayar");
        }
      });
      return;
    }
  };
}

function applyRoleUi() {
  const owner = isOwner();
  const shell = $("#app-shell");
  shell.classList.toggle("role-owner", owner);
  shell.classList.toggle("role-admin", !owner);
  const roleTag = $("#sidebar-role-tag");
  if (roleTag) roleTag.textContent = owner ? "Mode Owner" : "Mode Admin";
  const financeNav = $('.nav-link[data-page="finance"]');
  if (financeNav) financeNav.classList.toggle("hidden", !owner);
}

async function openDashboard() {
  hideSystemPage();
  $("#storefront").classList.add("hidden");
  $("#login-screen").classList.add("hidden");
  $("#app-shell").classList.remove("hidden");
  setMobileNav(false);
  $("#user-name").textContent = state.user?.name || "Pengguna";
  $("#user-avatar").textContent = (state.user?.name || "T").trim().charAt(0).toUpperCase();
  $("#user-role").textContent = state.user ? (isOwner() ? "Owner" : "Admin") : "Staf";
  applyRoleUi();
  $("#today-label").textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(new Date());
  $("#page-content").innerHTML = dashboardLoadingMarkup();
  try {
    await refresh();
    loadDashboardInsights();
    loadDashboardForecast();
    loadDashboardInsightHistory();
  } catch (error) {
    if (!state.token) {
      showLogin();
      return;
    }
    if (error.status >= 500) {
      $("#page-content").innerHTML = serverErrorPage();
      return;
    }
    $("#page-content").innerHTML = `<div class="dashboard-load-error" role="alert">
      <span aria-hidden="true">!</span><h2>Data operasional gagal dimuat</h2>
      <p>${escapeHtml(error.message || "Periksa koneksi Anda dan coba lagi.")}</p>
      <button id="retry-dashboard" class="button-primary" type="button">↻ Coba Lagi</button>
    </div>`;
  }
}

function dashboardLoadingMarkup() {
  return `<div class="dashboard-skeleton" aria-label="Memuat data operasional">
    <div class="dashboard-skeleton-metrics">${Array.from({ length: 4 }, () => '<span></span>').join("")}</div>
    <div class="dashboard-skeleton-grid"><span></span><span></span></div>
    <span class="dashboard-skeleton-insights"></span>
  </div>`;
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const button = $('button[type="submit"]', event.currentTarget);
  SystemStatus.setButtonBusy(button, true, { label: "Memeriksa akun…" });
  $("#login-error").textContent = "";
  try {
    const result = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") })
    });
    state.token = result.token;
    state.user = result.user;
    localStorage.setItem(SystemStatus.TOKEN_KEY, state.token);
    localStorage.setItem(SystemStatus.USER_KEY, JSON.stringify(state.user));
    state.page = "dashboard";
    await openDashboard();
  } catch (error) {
    $("#login-error").textContent = error.message;
  } finally {
    SystemStatus.setButtonBusy(button, false);
  }
});

$("#change-password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (passwordChangeBusy) return;

  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const newPassword = form.get("new_password");
  const submitButton = $("#submit-change-password");
  const error = $("#change-password-error");
  error.textContent = "";
  if (newPassword !== form.get("confirm_password")) {
    error.textContent = "Konfirmasi password baru tidak cocok.";
    $('#change-password-form input[name="confirm_password"]').focus();
    return;
  }

  passwordChangeBusy = true;
  SystemStatus.setButtonBusy(submitButton, true, { label: "Menyimpan..." });
  try {
    await api("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password: form.get("current_password"),
        new_password: newPassword
      })
    });
    passwordChangeBusy = false;
    closeChangePasswordModal();
    SystemStatus.clearSession();
    state.token = null;
    state.user = null;
    showLogin();
    showToast("Password berhasil diubah. Silakan masuk kembali.", "success");
  } catch (requestError) {
    if (requestError.status === 401) {
      passwordChangeBusy = false;
      closeChangePasswordModal();
      return;
    }
    error.textContent = requestError.message;
  } finally {
    passwordChangeBusy = false;
    SystemStatus.setButtonBusy(submitButton, false);
  }
});

$("#toggle-password").addEventListener("click", () => {
  const passwordInput = $('#login-form input[name="password"]');
  const toggle = $("#toggle-password");
  const isVisible = passwordInput.type === "password";
  passwordInput.type = isVisible ? "text" : "password";
  toggle.classList.toggle("is-visible", isVisible);
  toggle.setAttribute("aria-pressed", String(isVisible));
  toggle.setAttribute("aria-label", isVisible ? "Sembunyikan password" : "Tampilkan password");
});

$("#show-login-button").addEventListener("click", () => showLogin());
$("#footer-show-login").addEventListener("click", () => showLogin());
$("#back-to-store").addEventListener("click", showStorefront);
$("#store-menu-products").addEventListener("click", (event) => {
  if (event.target.closest("[data-retry-store-menu]")) loadStoreMenu();
});

$("#close-proof-modal").addEventListener("click", closePaymentProof);
$("#payment-proof-modal").addEventListener("click", (event) => {
  if (event.target.id === "payment-proof-modal") closePaymentProof();
  const retryButton = event.target.closest("[data-retry-proof]");
  if (retryButton) showPaymentProof(retryButton.dataset.retryProof);
});

$$(".nav-link, .brand").forEach((button) => button.addEventListener("click", (event) => {
  event.preventDefault();
  setPage(button.dataset.page);
}));
$("#mobile-nav-toggle").addEventListener("click", () => {
  setMobileNav($("#mobile-nav-toggle").getAttribute("aria-expanded") !== "true");
});
$("#sidebar-overlay").addEventListener("click", () => setMobileNav(false));
$("#sidebar-storefront").addEventListener("click", showStorefront);
$("#change-password-button").addEventListener("click", openChangePasswordModal);
$("#close-change-password").addEventListener("click", closeChangePasswordModal);
$("#cancel-change-password").addEventListener("click", closeChangePasswordModal);
$("#change-password-modal").addEventListener("click", (event) => {
  if (event.target.id === "change-password-modal") closeChangePasswordModal();
});
$("#orders-back-button").addEventListener("click", backToOrders);
$("#page-content").addEventListener("click", (event) => {
  if (event.target.closest("#retry-dashboard")) openDashboard();
});
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-notfound-home]")) { hideSystemPage(); showStorefront(); }
  else if (event.target.closest("[data-notfound-login]")) { hideSystemPage(); showLogin(); }
  else if (event.target.closest("[data-reload]")) location.reload();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  setMobileNav(false);
  if (!$("#change-password-modal").classList.contains("hidden")) {
    closeChangePasswordModal();
    return;
  }
  if (state.menuConfirm) { closeMenuConfirm(); return; }
  if (state.menuDrawerOpen) { closeProductDrawer(); return; }
  if (state.menuHeroOpen) { closeHeroModal(); return; }
  if (state.recipeConfirm) { state.recipeConfirm = null; render(); return; }
  if (state.stockModal) {
    if (state.stockModal.busy) return;
    state.stockModal = null;
    render();
    return;
  }
  if (state.ingredientModalOpen) {
    state.ingredientModalOpen = false;
    render();
    return;
  }
  if (state.settingsModalOpen) {
    state.settingsModalOpen = false;
    render();
    return;
  }
  if (state.employeeModal) {
    state.employeeModal = null;
    render();
    return;
  }
  if (state.activeOrderAction) {
    state.activeOrderAction = null;
    render();
  }
  if (!$("#payment-proof-modal").classList.contains("hidden")) closePaymentProof();
});
$("#logout-button").addEventListener("click", requestLogout);
$("#topbar-logout-button").addEventListener("click", requestLogout);

window.addEventListener("beforeunload", (event) => {
  if (!hasUnsavedChanges()) return;
  event.preventDefault();
  event.returnValue = "";
});

if (state.token && state.user) openDashboard();
else showStorefront();

/* Hanya hash dengan awalan "#/" yang diperlakukan sebagai rute aplikasi;
   fragment navigasi etalase seperti #menu dan #cara-pesan bukan rute halaman. */
const hashRoute = () => window.location.hash.startsWith("#/")
  ? window.location.hash.slice(2).trim().toLowerCase()
  : "";
if (hashRoute() && !pageTitles[hashRoute()]) showSystemPage(notFoundPage());
window.addEventListener("hashchange", () => {
  const route = hashRoute();
  if (route && !pageTitles[route]) showSystemPage(notFoundPage());
});
