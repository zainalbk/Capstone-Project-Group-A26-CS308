const trackingForm = document.querySelector("#tracking-form");
const trackingOrderNumber = document.querySelector("#tracking-order-number");
const trackingPhone = document.querySelector("#tracking-customer-phone");
const trackingSubmit = document.querySelector("#tracking-submit");
const feedbackCards = [
  document.querySelector("#tracking-loading"),
  document.querySelector("#tracking-not-found"),
  document.querySelector("#tracking-error"),
  document.querySelector("#tracking-result")
];
let lastTrackingRequest = null;

/* Klien API terpusat untuk penanganan offline, 5xx, dan pesan error yang konsisten. */
const api = SystemStatus.createApiClient({ getToken: () => null });

const currency = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
});

function showTrackingCard(card) {
  feedbackCards.forEach((item) => item.classList.toggle("hidden", item !== card));
}

function formatDeliveryDate(value) {
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(new Date(`${value}T00:00:00`));
}

function formatUpdatedDate(value) {
  if (!value) return "";
  const timestamp = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(timestamp.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(timestamp);
}

function renderItems(items) {
  const list = document.querySelector("#tracking-items");
  list.replaceChildren();
  items.forEach((item) => {
    const row = document.createElement("div");
    const label = document.createElement("span");
    const subtotal = document.createElement("strong");
    row.className = "tracking-item";
    label.textContent = `${item.quantity}x ${item.product_name}`;
    subtotal.textContent = currency.format(Number(item.subtotal) || 0);
    row.append(label, subtotal);
    list.append(row);
  });
}

function renderOrder(order) {
  const status = String(order.status).toLowerCase();
  const statusLabels = {
    pending: "Pending",
    confirmed: "Dikonfirmasi",
    completed: "Selesai",
    cancelled: "Dibatalkan"
  };
  if (!Object.prototype.hasOwnProperty.call(statusLabels, status)) {
    throw new Error("Status pesanan tidak dapat ditampilkan.");
  }

  const statusBadge = document.querySelector("#tracking-status");
  statusBadge.textContent = statusLabels[status];
  statusBadge.className = `tracking-status ${status}`;
  document.querySelector("#tracking-result-number").textContent =
    `#TW-${String(order.id).padStart(4, "0")}`;
  document.querySelector("#tracking-delivery-date").textContent = formatDeliveryDate(order.delivery_date);
  document.querySelector("#tracking-delivery-method").textContent = order.delivery_method;
  document.querySelector("#tracking-total-price").textContent = currency.format(Number(order.total_price) || 0);
  renderItems(order.items);

  const cancelled = status === "cancelled";
  const cancellationNotice = document.querySelector("#tracking-cancel-notice");
  cancellationNotice.classList.toggle("hidden", !cancelled);
  document.querySelector("#tracking-progress").classList.toggle("hidden", cancelled);
  if (cancelled) {
    const cancelledDate = formatUpdatedDate(order.updated_at);
    document.querySelector("#tracking-cancel-message").textContent =
      `Pesanan dibatalkan${cancelledDate ? ` pada ${cancelledDate}` : ""}. Hubungi WhatsApp Tewiwi jika membutuhkan informasi lebih lanjut.`;
  } else {
    const steps = [...document.querySelectorAll("#tracking-progress li")];
    const currentStep = { pending: 0, confirmed: 1, completed: 2 }[status];
    steps.forEach((step, index) => {
      step.classList.toggle("done", index < currentStep || status === "completed");
      step.classList.toggle("active", index === currentStep);
      step.querySelector("span").textContent = index < currentStep || status === "completed" ? "✓" : String(index + 1);
    });
  }
  showTrackingCard(document.querySelector("#tracking-result"));
}

function validateTrackingForm() {
  const orderNumber = trackingOrderNumber.value.trim();
  const phone = trackingPhone.value.trim();
  const orderNumberValid = /^(?:#?TW-)?\d{1,15}$/i.test(orderNumber);
  const phoneDigits = phone.replace(/\D/g, "");
  const phoneValid = /^\+?[0-9][0-9\s()-]*$/.test(phone) && phoneDigits.length >= 8 && phoneDigits.length <= 15;
  const error = document.querySelector("#tracking-form-error");
  error.textContent = orderNumberValid && phoneValid
    ? ""
    : "Periksa kembali format Nomor Pesanan dan Nomor WhatsApp Anda.";
  error.classList.toggle("hidden", orderNumberValid && phoneValid);
  return orderNumberValid && phoneValid;
}

trackingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!validateTrackingForm()) return;

  lastTrackingRequest = {
    order_number: trackingOrderNumber.value.trim(),
    customer_phone: trackingPhone.value.trim()
  };
  document.querySelector("#tracking-form-error").classList.add("hidden");
  SystemStatus.setButtonBusy(trackingSubmit, true, { label: "Memuat" });
  showTrackingCard(document.querySelector("#tracking-loading"));

  try {
    const data = await api("/orders/public/track", {
      method: "POST",
      body: JSON.stringify(lastTrackingRequest)
    });
    renderOrder(data);
  } catch (error) {
    if (error.status === 404) {
      showTrackingCard(document.querySelector("#tracking-not-found"));
      return;
    }
    document.querySelector("#tracking-error-message").textContent =
      error.message || "Terjadi gangguan koneksi saat mengambil data pesanan. Silakan coba lagi.";
    showTrackingCard(document.querySelector("#tracking-error"));
  } finally {
    SystemStatus.setButtonBusy(trackingSubmit, false);
  }
});

document.querySelector("#tracking-retry").addEventListener("click", () => {
  if (lastTrackingRequest) trackingForm.requestSubmit();
});

const initialOrderNumber = new URLSearchParams(window.location.search).get("order");
if (initialOrderNumber) trackingOrderNumber.value = initialOrderNumber;
document.querySelector("#tracking-date").textContent = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric"
}).format(new Date());
