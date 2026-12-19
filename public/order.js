const orderForm = document.querySelector("#customer-order-form");
const menuContainer = document.querySelector("#order-menu-list");
const dateSelect = document.querySelector("#delivery-date");
const otherDateSelect = document.querySelector("#delivery-date-other");
const dateChoices = document.querySelector("#delivery-date-choices");
const methodSelect = document.querySelector("#delivery-method");
const addressField = document.querySelector("#delivery-address-field");
const addressInput = orderForm.elements.namedItem("delivery_address");
const proofInput = document.querySelector("#payment-proof");
const greetingCheckbox = orderForm.elements.namedItem("greeting_card");
const greetingMessageField = document.querySelector("#greeting-message-field");
const orderAlert = document.querySelector("#order-alert");
const alertText = orderAlert.querySelector("p");
const alertAction = orderAlert.querySelector(".order-alert-action");
const submitButtons = [...document.querySelectorAll(".order-submit-button")];
let menuProducts = [];
let availabilityRequest = 0;
let submitting = false;
let dirty = false;
let submitted = false;

/* Klien API terpusat untuk penanganan offline, 5xx, dan pesan error yang konsisten. */
const api = SystemStatus.createApiClient({ getToken: () => null });

const whatsappUrl = "https://api.whatsapp.com/send/?phone=628131451393&text&type=phone_number&app_absent=0";
const allowedProofTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const maxProofSize = 10 * 1024 * 1024;

const formatCurrency = (value) => new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
}).format(Number(value) || 0);

/* Pakai escapeHtml dari modul bersama agar tidak ada duplikasi. */
const escapeHtml = SystemStatus.escapeHtml;

function localDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function deliveryDateLabel(value, weekday = "long") {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", {
    weekday,
    day: "numeric",
    month: "short"
  }).format(new Date(`${value}T00:00:00`));
}

function setCurrentDate() {
  document.querySelector("#order-current-date").textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
}

function whatsappLink(message) {
  const url = new URL(whatsappUrl);
  url.searchParams.set("text", message);
  return url.toString();
}

function showOrderSuccess(orderId) {
  const items = selectedItems().map((item) => {
    const product = menuProducts.find((menu) => Number(menu.id) === item.product_id);
    const price = Number(product?.selling_price) || 0;
    return {
      name: product?.name || "Produk",
      quantity: item.quantity,
      subtotal: price * item.quantity
    };
  });
  const orderNumber = `#TW-${String(orderId).padStart(4, "0")}`;
  const customerName = orderForm.elements.namedItem("customer_name").value.trim();
  const deliveryDate = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(`${dateSelect.value}T00:00:00`));
  const deliveryMethod = methodSelect.selectedOptions[0].textContent.trim();
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  const confirmationMessage = `Halo Tewiwi, saya ingin konfirmasi pesanan ${orderNumber} atas nama ${customerName}.`;

  document.querySelector("#success-current-date").textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
  document.querySelector("#success-order-number").textContent = orderNumber;
  document.querySelector("#order-success-message").textContent =
    `Terima kasih, ${customerName}. Pesananmu sedang menunggu konfirmasi dari tim kami.`;
  document.querySelector("#success-delivery-date").textContent = deliveryDate;
  document.querySelector("#success-delivery-method").textContent = deliveryMethod;
  document.querySelector("#success-order-total").textContent = formatCurrency(total);
  document.querySelector("#success-order-items").innerHTML = items.map((item) => `
    <div class="success-order-item">
      <span>${escapeHtml(item.name)} <small>× ${item.quantity}</small></span>
      <strong>${formatCurrency(item.subtotal)}</strong>
    </div>`).join("");
  document.querySelector("#success-confirm-link").href = whatsappLink(confirmationMessage);
  document.querySelector("#success-track-link").href =
    `/lacak.html?order=${encodeURIComponent(orderNumber.slice(1))}`;
  document.querySelector("#success-track-link").target = "_blank";
  document.querySelector("#success-track-link").rel = "noopener noreferrer";

  document.querySelector(".order-header").classList.add("hidden");
  document.querySelector(".order-intro").classList.add("hidden");
  orderForm.classList.add("hidden");
  document.querySelector(".order-footer").classList.add("hidden");
  document.querySelector("#order-success").classList.remove("hidden");
}

function populateDeliveryDates() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const dates = [];
  for (let offset = 1; offset <= 28; offset++) {
    const date = new Date(start);
    date.setDate(start.getDate() + offset);
    if (![2, 5].includes(date.getDay())) continue;
    dates.push({ value: localDate(date), label: deliveryDateLabel(localDate(date)) });
  }

  dates.forEach((date) => {
    dateSelect.insertAdjacentHTML("beforeend", `<option value="${date.value}">${escapeHtml(date.label)}</option>`);
  });
  dates.slice(2).forEach((date) => {
    otherDateSelect.insertAdjacentHTML("beforeend", `<option value="${date.value}">${escapeHtml(date.label)}</option>`);
  });
  dateChoices.innerHTML = dates.slice(0, 2).map((date, index) => `
    <button class="delivery-date-choice${index === 0 ? " active" : ""}" type="button" data-delivery-date="${date.value}" aria-pressed="${index === 0}">
      <span class="date-choice-icon" aria-hidden="true">${index === 0 ? "✓" : "▣"}</span>${escapeHtml(date.label)}
    </button>`).join("");
  if (dates.length) dateSelect.value = dates[0].value;
  otherDateSelect.hidden = dates.length <= 2;
  updateDeliveryDateSelection();
}

function updateDeliveryDateSelection() {
  const selectedDate = dateSelect.value;
  dateChoices.querySelectorAll("[data-delivery-date]").forEach((button) => {
    const selected = button.dataset.deliveryDate === selectedDate;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
    button.querySelector(".date-choice-icon").textContent = selected ? "✓" : "▣";
  });
  const isOtherDate = [...otherDateSelect.options].some((option) => option.value === selectedDate);
  otherDateSelect.value = isOtherDate ? selectedDate : "";
  dateChoices.setAttribute("aria-invalid", String(!selectedDate));
}

function orderMenuSkeleton() {
  return `<div class="order-menu-skeleton" aria-label="Memuat menu">${Array.from({ length: 3 }, () => "<span></span>").join("")}</div>`;
}

function menuCard(product) {
  const image = product.image_url
    ? `<img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy">`
    : '<span class="order-menu-placeholder">gambar belum tersedia</span>';
  const hasQuota = Number.isFinite(product.remaining_quota);
  const quota = hasQuota
    ? `<small class="order-menu-quota${product.remaining_quota === 0 ? " sold-out" : ""}">Sisa kuota: ${product.remaining_quota}</small>`
    : '<small class="order-menu-quota">Kuota dicek saat pemesanan</small>';
  const bestSeller = product.is_best_seller ? '<small class="best-seller-badge">Best Seller</small>' : "";
  return `<article class="order-menu-item" data-product-id="${Number(product.id)}">
    ${image}
    <span class="order-menu-copy"><strong>${escapeHtml(product.name)}</strong><span class="order-menu-badges">${bestSeller}${quota}</span><small>${escapeHtml(product.description || product.category || "")}</small><b>${formatCurrency(product.selling_price)}</b></span>
    <span class="order-menu-quantity">
      <button type="button" data-quantity-change="-1" aria-label="Kurangi ${escapeHtml(product.name)}" disabled>−</button>
      <input class="order-quantity" type="number" min="0" max="50" value="0" aria-label="Jumlah ${escapeHtml(product.name)}">
      <button type="button" data-quantity-change="1" aria-label="Tambah ${escapeHtml(product.name)}">+</button>
    </span>
    <strong class="order-menu-subtotal">${formatCurrency(0)}</strong>
  </article>`;
}

function renderMenu() {
  menuContainer.innerHTML = menuProducts.length
    ? menuProducts.map(menuCard).join("")
    : `<div class="order-menu-empty"><span aria-hidden="true">♡</span><strong>Belum ada menu yang tersedia</strong><p>Silakan hubungi kami untuk informasi menu berikutnya.</p><a href="${whatsappUrl}" target="_blank" rel="noopener noreferrer">Tanya lewat WhatsApp ↗</a></div>`;
}

async function loadMenu() {
  menuContainer.innerHTML = orderMenuSkeleton();
  try {
    const data = await api("/products/public");
    menuProducts = (data || []).map((product) => ({ ...product, remaining_quota: null }));
    renderMenu();
    updateTotal();
    if (dateSelect.value) loadAvailability(dateSelect.value);
  } catch (error) {
    menuProducts = [];
    menuContainer.innerHTML = `<div class="order-menu-error"><strong>Menu gagal dimuat</strong><p>${escapeHtml(error.message || "Terjadi kendala saat memuat menu.")}</p><button class="menu-retry-button" type="button" data-retry-order-menu>Coba lagi</button></div>`;
  }
}

async function loadAvailability(deliveryDate) {
  const status = document.querySelector("#order-availability-status");
  const requestId = ++availabilityRequest;
  if (!deliveryDate) {
    menuProducts.forEach((product) => { product.remaining_quota = null; });
    status.textContent = "Pilih tanggal pengiriman untuk melihat kuota batch.";
    updateQuotaDisplay();
    return;
  }

  status.textContent = `Memeriksa kuota untuk ${deliveryDateLabel(deliveryDate)}...`;
  try {
    const data = await api(`/products/public/availability?delivery_date=${encodeURIComponent(deliveryDate)}`);
    if (requestId !== availabilityRequest) return;
    const remainingById = new Map((data.products || []).map((product) => [
      Number(product.id),
      Number(product.remaining_quota)
    ]));
    menuProducts.forEach((product) => {
      product.remaining_quota = remainingById.has(Number(product.id))
        ? remainingById.get(Number(product.id))
        : null;
    });
    status.textContent = `Kuota batch · ${deliveryDateLabel(deliveryDate)}`;
    updateQuotaDisplay();
  } catch (_error) {
    if (requestId !== availabilityRequest) return;
    menuProducts.forEach((product) => { product.remaining_quota = null; });
    status.textContent = "Kuota akan diperiksa kembali saat pesanan dikirim.";
    updateQuotaDisplay();
  }
}

function updateQuotaDisplay() {
  menuProducts.forEach((product) => {
    const card = menuContainer.querySelector(`[data-product-id="${Number(product.id)}"]`);
    if (!card) return;
    const hasQuota = Number.isFinite(product.remaining_quota);
    const quota = card.querySelector(".order-menu-quota");
    quota.textContent = hasQuota ? `Sisa kuota: ${product.remaining_quota}` : "Kuota dicek saat pemesanan";
    quota.classList.toggle("sold-out", hasQuota && product.remaining_quota === 0);
    updateQuantityButtons(card);
  });
  updateTotal();
  updateQuotaWarning();
}

function selectedItems() {
  return [...menuContainer.querySelectorAll(".order-quantity")].map((input) => ({
    product_id: Number(input.closest(".order-menu-item").dataset.productId),
    quantity: Number(input.value)
  })).filter((item) => item.quantity > 0);
}

function updateTotal() {
  const items = selectedItems();
  const total = items.reduce((sum, item) => {
    const product = menuProducts.find((menu) => Number(menu.id) === item.product_id);
    return sum + (product ? Number(product.selling_price) * item.quantity : 0);
  }, 0);
  const quantity = items.reduce((sum, item) => sum + item.quantity, 0);
  document.querySelector("#order-total").textContent = formatCurrency(total);
  document.querySelector("#menu-order-total").textContent = formatCurrency(total);
  document.querySelector("#mobile-order-total").textContent = formatCurrency(total);
  document.querySelector("#selected-item-count").textContent = quantity
    ? `${quantity} item dipilih`
    : "Belum ada menu dipilih";

  document.querySelector("#order-summary-items").innerHTML = items.length
    ? items.map((item) => {
      const product = menuProducts.find((menu) => Number(menu.id) === item.product_id);
      return `<div class="order-summary-item"><span>${escapeHtml(product?.name || "Menu")} <small>× ${item.quantity}</small></span><strong>${formatCurrency(Number(product?.selling_price || 0) * item.quantity)}</strong></div>`;
    }).join("")
    : "<p>Belum ada menu dipilih.</p>";

  menuContainer.querySelectorAll(".order-menu-item").forEach((card) => {
    const product = menuProducts.find((menu) => Number(menu.id) === Number(card.dataset.productId));
    const item = items.find((selected) => selected.product_id === Number(card.dataset.productId));
    card.querySelector(".order-menu-subtotal").textContent =
      formatCurrency(Number(product?.selling_price || 0) * Number(item?.quantity || 0));
  });

  const dateLabel = deliveryDateLabel(dateSelect.value);
  const methodLabel = methodSelect.selectedOptions[0]?.value
    ? methodSelect.selectedOptions[0].textContent
    : "Metode pengiriman belum dipilih";
  const summaryLine = [dateLabel || "Jadwal belum dipilih", methodLabel].filter(Boolean).join(" · ");
  document.querySelector("#summary-delivery-line").textContent = summaryLine;
  document.querySelector("#mobile-order-meta").textContent =
    `${quantity || 0} item · ${dateLabel || "Pilih jadwal"}`;
}

function updateQuantityButtons(card) {
  const input = card.querySelector(".order-quantity");
  const quantity = Number(input.value) || 0;
  const product = menuProducts.find((menu) => Number(menu.id) === Number(card.dataset.productId));
  const hasQuota = Number.isFinite(product?.remaining_quota);
  const limit = hasQuota ? Math.min(50, product.remaining_quota) : 50;
  card.querySelector('[data-quantity-change="-1"]').disabled = quantity <= 0;
  card.querySelector('[data-quantity-change="1"]').disabled = quantity >= limit;
}

function updateDeliveryAddress() {
  const requiresAddress = methodSelect.value && !methodSelect.value.startsWith("Self-pickup");
  addressField.classList.toggle("hidden", !requiresAddress);
  addressInput.required = Boolean(requiresAddress);
  if (!requiresAddress) clearFieldError(addressInput, "delivery-address-error");
}

function updateGreetingMessage() {
  greetingMessageField.classList.toggle("hidden", !greetingCheckbox.checked);
}

function clearFieldError(input, errorId) {
  if (input) input.removeAttribute("aria-invalid");
  const error = document.querySelector(`#${errorId}`);
  if (error) error.textContent = "";
}

function setFieldError(input, errorId, message) {
  if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
  document.querySelector(`#${errorId}`).textContent = message;
}

function showOrderAlert(message, type = "error", action = null) {
  orderAlert.dataset.type = type;
  alertText.textContent = message;
  if (action) {
    alertAction.textContent = action.label;
    alertAction.dataset.deliveryDate = action.date;
    alertAction.classList.remove("hidden");
  } else {
    alertAction.classList.add("hidden");
    delete alertAction.dataset.deliveryDate;
  }
  orderAlert.classList.remove("hidden");
}

function hideOrderAlert(type) {
  if (type && orderAlert.dataset.type !== type) return;
  orderAlert.classList.add("hidden");
  alertText.textContent = "";
  alertAction.classList.add("hidden");
  delete alertAction.dataset.deliveryDate;
}

function quotaProblem() {
  return selectedItems().find((item) => {
    const product = menuProducts.find((menu) => Number(menu.id) === item.product_id);
    return Number.isFinite(product?.remaining_quota) && item.quantity > product.remaining_quota;
  });
}

function updateQuotaWarning() {
  const problem = quotaProblem();
  if (!problem) {
    hideOrderAlert("quota");
    return;
  }
  const product = menuProducts.find((menu) => Number(menu.id) === problem.product_id);
  const candidates = [...dateSelect.options]
    .map((option) => option.value)
    .filter((value) => value && value > dateSelect.value);
  const nextDate = candidates[0];
  const dateLabel = deliveryDateLabel(dateSelect.value);
  const message = `Kuota ${product.name} untuk ${dateLabel} tidak cukup. Sisa ${product.remaining_quota} box.${nextDate ? ` Coba ${deliveryDateLabel(nextDate)}.` : ""}`;
  showOrderAlert(message, "quota", nextDate ? { date: nextDate, label: `Pilih ${deliveryDateLabel(nextDate)}` } : null);
}

function validateForm() {
  const customerName = orderForm.elements.namedItem("customer_name");
  const customerPhone = orderForm.elements.namedItem("customer_phone");
  const phone = customerPhone.value.trim();
  const digits = phone.replace(/\D/g, "");
  const validPhone = digits.length >= 8 && digits.length <= 15 && /^\+?[0-9][0-9\s()-]*$/.test(phone);
  const items = selectedItems();
  const proof = proofInput.files[0];
  const errors = [];

  const nameError = customerName.value.trim() ? "" : "Wajib diisi";
  const phoneError = !phone ? "Wajib diisi" : validPhone ? "" : "Nomor WhatsApp tidak valid";
  const methodError = methodSelect.value ? "" : "Pilih metode pengiriman";
  const requiresAddress = methodSelect.value && !methodSelect.value.startsWith("Self-pickup");
  const addressError = requiresAddress && !addressInput.value.trim() ? "Alamat wajib diisi untuk pengiriman" : "";
  const proofError = !proof
    ? "Bukti pembayaran wajib diunggah"
    : proof.size > maxProofSize
      ? "File harus berupa gambar atau PDF maksimal 10 MB"
      : !allowedProofTypes.includes(proof.type)
        ? "Format file harus JPG, PNG, WebP, atau PDF"
        : "";

  setFieldError(customerName, "customer-name-error", nameError);
  setFieldError(customerPhone, "customer-phone-error", phoneError);
  setFieldError(methodSelect, "delivery-method-error", methodError);
  setFieldError(addressInput, "delivery-address-error", addressError);
  setFieldError(proofInput, "payment-proof-error", proofError);
  document.querySelector(".payment-proof-field").classList.toggle("invalid", Boolean(proofError) && !proof);
  document.querySelector("#payment-proof-selected").classList.toggle("invalid", Boolean(proofError) && Boolean(proof));
  document.querySelector("#delivery-date-error").textContent = dateSelect.value ? "" : "Pilih tanggal pengiriman";
  dateChoices.setAttribute("aria-invalid", String(!dateSelect.value));
  document.querySelector("#items-error").textContent = items.length ? "" : "Pilih minimal satu menu";

  if (nameError) errors.push(customerName);
  if (phoneError) errors.push(customerPhone);
  if (!dateSelect.value) errors.push(dateChoices.querySelector("button"));
  if (methodError) errors.push(methodSelect);
  if (addressError) errors.push(addressInput);
  if (!items.length) errors.push(menuContainer.querySelector(".order-quantity"));
  if (proofError) errors.push(proofInput);
  return errors;
}

function setSubmitting(isSubmitting) {
  submitting = isSubmitting;
  submitButtons.forEach((button) => {
    button.disabled = isSubmitting;
    button.setAttribute("aria-busy", String(isSubmitting));
    button.querySelector(".submit-button-label").textContent = isSubmitting ? "Mengirim..." : "Kirim Pesanan";
    button.querySelector(".submit-button-arrow").textContent = isSubmitting ? "◌" : "▷";
  });
}

function showProofSelection() {
  const file = proofInput.files[0];
  const selected = document.querySelector("#payment-proof-selected");
  const dropzone = document.querySelector(".payment-proof-field");
  const error = document.querySelector("#payment-proof-error");
  dropzone.classList.remove("invalid");
  selected.classList.toggle("hidden", !file);
  dropzone.classList.toggle("hidden", Boolean(file));
  if (!file) {
    document.querySelector("#payment-proof-name").textContent = "";
    document.querySelector("#payment-proof-status").textContent = "";
    selected.classList.remove("invalid");
    dropzone.classList.remove("invalid");
    clearFieldError(proofInput, "payment-proof-error");
    return;
  }

  document.querySelector("#payment-proof-name").textContent = file.name;
  const isValidType = allowedProofTypes.includes(file.type);
  const isValidSize = file.size <= maxProofSize;
  if (!isValidType || !isValidSize) {
    selected.classList.add("invalid");
    error.textContent = !isValidType
      ? "Format file harus JPG, PNG, WebP, atau PDF"
      : "File harus berukuran maksimal 10 MB";
    proofInput.setAttribute("aria-invalid", "true");
    document.querySelector("#payment-proof-status").textContent = "File tidak valid";
    document.querySelector("#payment-proof-status").classList.add("proof-file-invalid");
  } else {
    selected.classList.remove("invalid");
    error.textContent = "";
    proofInput.removeAttribute("aria-invalid");
    document.querySelector("#payment-proof-status").textContent =
      `Siap dikirim · ${file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / (1024 * 1024)).toFixed(1)} MB`}`;
    document.querySelector("#payment-proof-status").classList.remove("proof-file-invalid");
  }
}

menuContainer.addEventListener("click", (event) => {
  if (event.target.closest("[data-retry-order-menu]")) {
    loadMenu();
    return;
  }
  const button = event.target.closest("[data-quantity-change]");
  if (!button) return;
  const card = button.closest(".order-menu-item");
  const input = card.querySelector(".order-quantity");
  input.value = String(Math.max(0, Number(input.value) + Number(button.dataset.quantityChange)));
  updateQuantityButtons(card);
  updateTotal();
  updateQuotaWarning();
  document.querySelector("#items-error").textContent = "";
});

menuContainer.addEventListener("input", (event) => {
  if (!event.target.matches(".order-quantity")) return;
  const input = event.target;
  const card = input.closest(".order-menu-item");
  const value = Number(input.value);
  input.value = String(Number.isFinite(value) ? Math.min(50, Math.max(0, value)) : 0);
  updateQuantityButtons(card);
  updateTotal();
  updateQuotaWarning();
  document.querySelector("#items-error").textContent = "";
});

dateChoices.addEventListener("click", (event) => {
  const button = event.target.closest("[data-delivery-date]");
  if (button) setDeliveryDate(button.dataset.deliveryDate);
});

function setDeliveryDate(value) {
  dateSelect.value = value;
  updateDeliveryDateSelection();
  document.querySelector("#delivery-date-error").textContent = "";
  updateTotal();
  loadAvailability(value);
}

otherDateSelect.addEventListener("change", () => {
  if (otherDateSelect.value) setDeliveryDate(otherDateSelect.value);
});
methodSelect.addEventListener("change", () => {
  updateDeliveryAddress();
  updateTotal();
});
greetingCheckbox.addEventListener("change", updateGreetingMessage);

["customer_name", "customer_phone"].forEach((name) => {
  const input = orderForm.elements.namedItem(name);
  input.addEventListener("input", () => clearFieldError(input, name === "customer_name" ? "customer-name-error" : "customer-phone-error"));
});
methodSelect.addEventListener("change", () => clearFieldError(methodSelect, "delivery-method-error"));
addressInput.addEventListener("input", () => clearFieldError(addressInput, "delivery-address-error"));
proofInput.addEventListener("change", showProofSelection);
document.querySelector("#remove-payment-proof").addEventListener("click", () => {
  proofInput.value = "";
  showProofSelection();
});

document.querySelector(".payment-proof-field").addEventListener("dragover", (event) => {
  event.preventDefault();
  event.currentTarget.classList.add("drag-over");
});
document.querySelector(".payment-proof-field").addEventListener("dragleave", (event) => {
  event.currentTarget.classList.remove("drag-over");
});
document.querySelector(".payment-proof-field").addEventListener("drop", (event) => {
  event.preventDefault();
  event.currentTarget.classList.remove("drag-over");
  if (!event.dataTransfer.files.length) return;
  proofInput.files = event.dataTransfer.files;
  showProofSelection();
});

alertAction.addEventListener("click", () => {
  if (alertAction.dataset.deliveryDate) setDeliveryDate(alertAction.dataset.deliveryDate);
});

orderForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  hideOrderAlert();
  const errors = validateForm();
  if (errors.length) {
    errors[0].focus();
    errors[0].scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (quotaProblem()) {
    updateQuotaWarning();
    orderAlert.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  const notes = orderForm.elements.namedItem("notes").value.trim();
  const greetingMessage = greetingCheckbox.checked
    ? orderForm.elements.namedItem("greeting_message").value.trim()
    : "";
  const combinedNotes = [
    notes,
    greetingMessage ? `Pesan kartu ucapan: ${greetingMessage}` : ""
  ].filter(Boolean).join("\n");
  if (combinedNotes.length > 1000) {
    showOrderAlert("Gabungan catatan dan pesan kartu tidak boleh melebihi 1.000 karakter.");
    orderForm.elements.namedItem("notes").focus();
    return;
  }

  setSubmitting(true);

  try {
    const proof = proofInput.files[0];
    const health = await api("/health");
    let data;
    if (health.payment_proof_mode === "signed-upload") {
      const upload = await api("/orders/payment-proof/upload-url", {
        method: "POST",
        body: { content_type: proof.type, size: proof.size }
      });
      if (upload.mode !== "signed-upload" || !upload.upload_url || !upload.object_path) {
        throw new Error("Server belum siap menerima unggahan bukti pembayaran.");
      }
      const uploadResponse = await fetch(upload.upload_url, {
        method: "PUT",
        headers: { "Content-Type": proof.type },
        body: proof
      });
      if (!uploadResponse.ok) {
        throw new Error("Bukti pembayaran gagal diunggah ke penyimpanan. Silakan coba lagi.");
      }
      data = await api("/orders/public", {
        method: "POST",
        body: {
          customer_name: orderForm.elements.namedItem("customer_name").value.trim(),
          customer_phone: orderForm.elements.namedItem("customer_phone").value.trim(),
          delivery_address: addressInput.value.trim(),
          delivery_date: dateSelect.value,
          delivery_method: methodSelect.value,
          notes: combinedNotes,
          greeting_card: greetingCheckbox.checked,
          items: selectedItems(),
          payment_proof_key: upload.object_path
        }
      });
    } else {
      const payload = new FormData(orderForm);
      payload.set("greeting_card", greetingCheckbox.checked ? "true" : "false");
      payload.set("notes", combinedNotes);
      payload.delete("greeting_message");
      payload.set("items", JSON.stringify(selectedItems()));
      data = await api("/orders/public", { method: "POST", body: payload });
    }
    submitted = true;
    dirty = false;
    showOrderSuccess(data.order_id);
    SystemStatus.showToast("Pesanan berhasil dikirim.", "success");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    showOrderAlert(`Gagal mengirim pesanan. Coba lagi. ${error.message || "Terjadi kendala."}`);
    SystemStatus.showToast(error.message || "Gagal mengirim pesanan.", "error");
    setSubmitting(false);
    orderAlert.scrollIntoView({ behavior: "smooth", block: "center" });
  }
});

setCurrentDate();
populateDeliveryDates();
updateDeliveryAddress();
updateGreetingMessage();
updateTotal();
loadMenu();

/* Peringatan perubahan belum disimpan sebelum meninggalkan formulir pemesanan. */
orderForm.addEventListener("input", () => { dirty = true; });
orderForm.addEventListener("change", () => { dirty = true; });

window.addEventListener("beforeunload", (event) => {
  if (!dirty || submitted) return;
  event.preventDefault();
  event.returnValue = "";
});

document.querySelectorAll('a[href="/"]').forEach((link) => {
  link.addEventListener("click", (event) => {
    if (!dirty || submitted) return;
    event.preventDefault();
    SystemStatus.confirmLeave({
      onConfirm: () => { dirty = false; window.location.href = link.href; }
    });
  });
});
