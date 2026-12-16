const orderForm = document.querySelector("#customer-order-form");
const menuContainer = document.querySelector("#order-menu-list");
const dateSelect = document.querySelector("#delivery-date");
const methodSelect = document.querySelector("#delivery-method");
const addressField = document.querySelector("#delivery-address-field");
const addressInput = orderForm.elements.namedItem("delivery_address");
const proofInput = document.querySelector("#payment-proof");
const errorMessage = document.querySelector("#order-form-error");
const submitButton = document.querySelector("#submit-order");
let menuProducts = [];

const formatCurrency = (value) => new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
}).format(Number(value) || 0);

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[char]));

function localDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function populateDeliveryDates() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  for (let offset = 1; offset <= 28; offset++) {
    const date = new Date(start);
    date.setDate(start.getDate() + offset);
    if (![2, 5].includes(date.getDay())) continue;
    const value = localDate(date);
    const label = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(date);
    dateSelect.insertAdjacentHTML("beforeend", `<option value="${value}">${escapeHtml(label)}</option>`);
  }
}

function menuCard(product) {
  const image = product.image_url
    ? `<img src="${escapeHtml(product.image_url)}" alt="" loading="lazy">`
    : '<span class="order-menu-placeholder">gambar kosong</span>';
  return `<label class="order-menu-item">
    <input class="order-menu-checkbox" type="checkbox" value="${product.id}" aria-label="Pilih ${escapeHtml(product.name)}">
    ${image}
    <span class="order-menu-copy"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.description || product.category)}</small><b>${formatCurrency(product.selling_price)}</b></span>
    <span class="order-menu-quantity hidden"><span>Jumlah</span><input class="order-quantity" type="number" min="1" max="50" value="1" aria-label="Jumlah ${escapeHtml(product.name)}"></span>
  </label>`;
}

async function loadMenu() {
  try {
    const response = await fetch("/products/public");
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || "Menu belum dapat dimuat.");
    menuProducts = result.data;
    menuContainer.innerHTML = menuProducts.length
      ? menuProducts.map(menuCard).join("")
      : '<p class="menu-empty">Belum ada menu yang tersedia.</p>';
    menuContainer.addEventListener("change", (event) => {
      if (event.target.matches(".order-menu-checkbox")) {
        event.target.closest(".order-menu-item").querySelector(".order-menu-quantity").classList.toggle("hidden", !event.target.checked);
      }
      if (event.target.matches(".order-menu-checkbox, .order-quantity")) updateTotal();
    });
    menuContainer.addEventListener("input", (event) => {
      if (event.target.matches(".order-quantity")) updateTotal();
    });
  } catch (error) {
    menuContainer.innerHTML = `<p class="menu-empty">${escapeHtml(error.message)} Muat ulang halaman untuk mencoba kembali.</p>`;
    submitButton.disabled = true;
  }
}

function selectedItems() {
  return [...menuContainer.querySelectorAll(".order-menu-checkbox:checked")].map((checkbox) => ({
    product_id: Number(checkbox.value),
    quantity: Number(checkbox.closest(".order-menu-item").querySelector(".order-quantity").value)
  }));
}

function updateTotal() {
  const items = selectedItems();
  const total = items.reduce((sum, item) => {
    const product = menuProducts.find((menu) => Number(menu.id) === item.product_id);
    return sum + (product ? Number(product.selling_price) * item.quantity : 0);
  }, 0);
  document.querySelector("#order-total").textContent = formatCurrency(total);
  const quantity = items.reduce((sum, item) => sum + item.quantity, 0);
  document.querySelector("#selected-item-count").textContent = quantity
    ? `${quantity} produk dipilih`
    : "Belum ada menu dipilih";
}

function updateDeliveryAddress() {
  const requiresAddress = methodSelect.value && !methodSelect.value.startsWith("Self-pickup");
  addressField.classList.toggle("hidden", !requiresAddress);
  addressInput.required = Boolean(requiresAddress);
}

methodSelect.addEventListener("change", updateDeliveryAddress);
proofInput.addEventListener("change", () => {
  const file = proofInput.files[0];
  document.querySelector("#payment-proof-name").textContent = file
    ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB`
    : "Pilih file bukti pembayaran";
});

orderForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorMessage.textContent = "";
  const items = selectedItems();
  if (!items.length) {
    errorMessage.textContent = "Pilih setidaknya satu menu sebelum mengirim pesanan.";
    menuContainer.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const proof = proofInput.files[0];
  if (!proof || proof.size > 10 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(proof.type)) {
    errorMessage.textContent = "Unggah bukti pembayaran JPG, PNG, WebP, atau PDF maksimal 10 MB.";
    proofInput.focus();
    return;
  }

  const payload = new FormData(orderForm);
  payload.set("greeting_card", orderForm.elements.namedItem("greeting_card").checked ? "true" : "false");
  payload.set("items", JSON.stringify(items));

  submitButton.disabled = true;
  submitButton.textContent = "Mengirim pesanan...";
  try {
    const response = await fetch("/orders/public", { method: "POST", body: payload });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || "Pesanan tidak dapat dikirim.");
    orderForm.classList.add("hidden");
    document.querySelector(".order-intro").classList.add("hidden");
    document.querySelector("#order-success-message").textContent =
      `Nomor pesanan #${result.data.order_id}. Kami akan memeriksa bukti pembayaran dan menghubungi Anda melalui WhatsApp.`;
    document.querySelector("#order-success").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    errorMessage.textContent = error.message;
    submitButton.disabled = false;
    submitButton.innerHTML = 'Kirim pesanan <span>→</span>';
  }
});

populateDeliveryDates();
updateDeliveryAddress();
loadMenu();
