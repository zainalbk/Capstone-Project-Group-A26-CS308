/* Penanganan status sistem bersama untuk seluruh halaman Tewiwi Bakehouse.
   Menyediakan: toast 4 jenis, banner offline/online, modal sesi berakhir,
   dialog konfirmasi, overlay loading, alert inline, dan pembungkus fetch terpusat.
   Dimuat sebelum app.js/order.js/tracking.js agar bisa dipakai ulang. */
(function (global) {
  "use strict";

  const TOKEN_KEY = "tewiwi_token";
  const USER_KEY = "tewiwi_user";
  const FORBIDDEN_MESSAGE = "Anda tidak memiliki izin untuk aksi ini";
  const TOAST_ICONS = { success: "✓", error: "!", warning: "⚠", info: "ℹ" };
  const TOAST_TITLES = { success: "Berhasil", error: "Gagal", warning: "Perhatian", info: "Informasi" };
  const AUTO_DISMISS = { success: 3600, info: 4200, warning: 5200, error: 6000 };
  const TOAST_LIMIT = 4;

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  function normalizeType(value) {
    if (value === true) return "error";
    if (value === false || value === undefined || value === null || value === "") return "success";
    return ["success", "error", "warning", "info"].includes(value) ? value : "info";
  }

  function root(id, className) {
    let node = document.getElementById(id);
    if (!node) {
      node = document.createElement("div");
      node.id = id;
      document.body.appendChild(node);
    }
    if (className) className.split(" ").filter(Boolean).forEach((name) => node.classList.add(name));
    return node;
  }

  function clearSession() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch (_error) {
      /* localStorage bisa diblokir; abaikan agar UI tetap berjalan. */
    }
  }

  /* Jebakan fokus + tombol ESC untuk modal. Mengembalikan fungsi pembebas. */
  function focusTrap(wrap, options = {}) {
    const selector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const previouslyFocused = document.activeElement;
    const focusables = () => [...wrap.querySelectorAll(selector)].filter((el) => !el.disabled);
    focusables()[0]?.focus();
    const onKeydown = (event) => {
      if (event.key === "Escape" && typeof options.onEscape === "function") {
        event.preventDefault();
        options.onEscape();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length < 2) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    wrap.addEventListener("keydown", onKeydown);
    return () => {
      wrap.removeEventListener("keydown", onKeydown);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
    };
  }

  /* ---------- Toast (sukses/error/peringatan/info) ---------- */
  function dismissToast(item) {
    if (!item || item.dataset.dismissed === "1") return;
    item.dataset.dismissed = "1";
    clearTimeout(Number(item.dataset.timerId));
    item.classList.remove("toast-enter");
    item.classList.add("toast-leave");
    const remove = () => item.remove();
    item.addEventListener("transitionend", remove, { once: true });
    setTimeout(remove, 400);
  }

  function showToast(message, typeOrIsError) {
    const type = normalizeType(typeOrIsError);
    const stack = root("toast", "toast-stack");
    const item = document.createElement("div");
    item.className = `toast-item toast-${type}`;
    item.setAttribute("role", type === "error" ? "alert" : "status");
    item.setAttribute("aria-live", type === "error" ? "assertive" : "polite");

    const icon = document.createElement("span");
    icon.className = "toast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = TOAST_ICONS[type];

    const copy = document.createElement("span");
    copy.className = "toast-copy";
    const title = document.createElement("strong");
    title.textContent = TOAST_TITLES[type];
    const text = document.createElement("span");
    text.className = "toast-message";
    text.textContent = String(message ?? "");
    copy.append(title, text);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Tutup notifikasi");
    close.textContent = "×";
    close.addEventListener("click", () => dismissToast(item));

    item.append(icon, copy, close);
    stack.appendChild(item);
    while (stack.children.length > TOAST_LIMIT) dismissToast(stack.firstElementChild);
    requestAnimationFrame(() => item.classList.add("toast-enter"));
    item.dataset.timerId = String(setTimeout(() => dismissToast(item), AUTO_DISMISS[type]));
    return item;
  }

  /* ---------- Banner offline / online ---------- */
  let offlineRetry = null;
  let reconnectTimer = 0;

  function connBanner() {
    let banner = document.getElementById("conn-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "conn-banner";
      banner.className = "conn-banner hidden";
      banner.setAttribute("role", "status");
      banner.setAttribute("aria-live", "polite");
      document.body.appendChild(banner);
    }
    return banner;
  }

  function renderOfflineBanner() {
    const banner = connBanner();
    banner.className = "conn-banner conn-offline";
    const icon = document.createElement("span");
    icon.className = "conn-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "⚠";
    const text = document.createElement("span");
    text.className = "conn-text";
    text.textContent = "Tidak ada koneksi internet. Perubahan tidak dapat disimpan.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "conn-retry";
    retry.textContent = "Coba Lagi";
    retry.addEventListener("click", () => {
      if (navigator.onLine) {
        hideOfflineBanner();
        showReconnectedBanner();
        if (typeof offlineRetry === "function") {
          const run = offlineRetry;
          offlineRetry = null;
          run();
        }
      } else {
        showToast("Koneksi masih terputus. Periksa jaringan Anda.", "warning");
      }
    });
    banner.replaceChildren(icon, text, retry);
  }

  function showOfflineBanner(retry) {
    if (typeof retry === "function") offlineRetry = retry;
    renderOfflineBanner();
  }

  function hideOfflineBanner() {
    const banner = document.getElementById("conn-banner");
    if (banner) banner.classList.add("hidden");
  }

  function showReconnectedBanner() {
    const banner = connBanner();
    banner.className = "conn-banner conn-online";
    const icon = document.createElement("span");
    icon.className = "conn-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "✓";
    const text = document.createElement("span");
    text.className = "conn-text";
    text.textContent = "Koneksi kembali normal";
    banner.replaceChildren(icon, text);
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => banner.classList.add("hidden"), 3200);
  }

  function setOfflineRetry(fn) {
    offlineRetry = typeof fn === "function" ? fn : null;
  }

  /* ---------- Modal sesi berakhir ---------- */
  function showSessionExpired(onLogin) {
    if (document.getElementById("session-expired-modal")) return;
    const wrap = document.createElement("div");
    wrap.id = "session-expired-modal";
    wrap.className = "system-modal-backdrop";
    wrap.innerHTML = `
      <div class="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="session-expired-title">
        <span class="confirm-icon" aria-hidden="true">◷</span>
        <h2 id="session-expired-title">Sesi Anda berakhir</h2>
        <p>Silakan masuk lagi untuk melanjutkan.</p>
        <footer><button type="button" class="button-primary" data-session-login>Masuk</button></footer>
      </div>`;
    document.body.appendChild(wrap);
    const release = focusTrap(wrap);
    wrap.querySelector("[data-session-login]").addEventListener("click", () => {
      release();
      wrap.remove();
      if (typeof onLogin === "function") onLogin();
    });
  }

  /* ---------- Dialog konfirmasi (mis. tinggalkan halaman / keluar akun) ---------- */
  function confirmLeave(config = {}) {
    const {
      title = "Tinggalkan halaman?",
      message = "Perubahan belum disimpan.",
      confirmLabel = "Tinggalkan",
      cancelLabel = "Tetap di Halaman",
      danger = true,
      onConfirm,
      onCancel
    } = config;
    document.getElementById("leave-confirm")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "leave-confirm";
    wrap.className = "system-modal-backdrop";
    wrap.innerHTML = `
      <div class="confirm-modal${danger ? " danger" : ""}" role="alertdialog" aria-modal="true" aria-labelledby="leave-confirm-title">
        <span class="confirm-icon" aria-hidden="true">${danger ? "⚠" : "✓"}</span>
        <h2 id="leave-confirm-title">${escapeHtml(title)}</h2>
        <p>${escapeHtml(message)}</p>
        <footer>
          <button type="button" class="button-outline" data-leave-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="button" class="button-primary${danger ? " danger" : ""}" data-leave-confirm>${escapeHtml(confirmLabel)}</button>
        </footer>
      </div>`;
    document.body.appendChild(wrap);
    let release = () => {};
    const close = (callback) => {
      release();
      wrap.remove();
      if (typeof callback === "function") callback();
    };
    release = focusTrap(wrap, { onEscape: () => close(onCancel) });
    wrap.querySelector("[data-leave-cancel]").addEventListener("click", () => close(onCancel));
    wrap.querySelector("[data-leave-confirm]").addEventListener("click", () => close(onConfirm));
    wrap.addEventListener("click", (event) => { if (event.target === wrap) close(onCancel); });
    return { close };
  }

  /* ---------- Overlay loading layar penuh ---------- */
  let loadingCount = 0;
  function showLoading(message = "Memproses...") {
    loadingCount += 1;
    const overlay = root("loading-overlay", "loading-overlay hidden");
    overlay.innerHTML = `<div class="loading-card" role="status" aria-live="polite">
      <span class="loading-spinner" aria-hidden="true"></span>
      <strong></strong>
      <small>Mohon tunggu sebentar...</small>
    </div>`;
    overlay.querySelector("strong").textContent = message;
    overlay.classList.remove("hidden");
  }

  function hideLoading() {
    loadingCount = Math.max(0, loadingCount - 1);
    if (loadingCount === 0) document.getElementById("loading-overlay")?.classList.add("hidden");
  }

  /* ---------- Alert inline yang dipakai ulang ---------- */
  function inlineAlert(type, message, options = {}) {
    const kind = normalizeType(type);
    /* CATATAN: options.action dianggap HTML tepercaya (mis. tombol statis dari kode).
       Jangan pernah mengirim teks dinamis/dari API ke sini. */
    const action = typeof options.action === "string" && options.action
      ? `<div class="inline-alert-action">${options.action}</div>`
      : "";
    return `<div class="inline-alert alert-${kind}" role="${kind === "error" ? "alert" : "status"}">
      <span class="inline-alert-icon" aria-hidden="true">${TOAST_ICONS[kind]}</span>
      <div class="inline-alert-body"><strong>${escapeHtml(options.title || TOAST_TITLES[kind])}</strong><span>${escapeHtml(message ?? "")}</span></div>
      ${action}
    </div>`;
  }

  /* ---------- Pengunci tombol kirim (disabled + spinner) ---------- */
  function setButtonBusy(button, busy, options = {}) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.idleHtml) button.dataset.idleHtml = button.innerHTML;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.classList.add("is-busy");
      if (options.label) {
        button.innerHTML = `<span class="button-spinner" aria-hidden="true"></span> ${escapeHtml(options.label)}`;
      }
    } else {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.classList.remove("is-busy");
      if (button.dataset.idleHtml) {
        button.innerHTML = button.dataset.idleHtml;
        delete button.dataset.idleHtml;
      }
    }
  }

  /* ---------- Pesan sesuai status HTTP ---------- */
  function statusMessage(status) {
    if (status === 401) return "Sesi Anda berakhir. Silakan masuk kembali.";
    if (status === 403) return FORBIDDEN_MESSAGE;
    if (status === 404) return "Data yang diminta tidak ditemukan.";
    if (status === 409) return "Permintaan bertentangan dengan data terbaru.";
    if (status === 429) return "Terlalu banyak permintaan. Coba lagi sebentar lagi.";
    if (status >= 500) return "Terjadi kesalahan pada server. Silakan coba lagi.";
    if (status >= 400) return "Permintaan tidak dapat diproses.";
    return `Permintaan gagal (${status}).`;
  }

  /* ---------- Pembungkus fetch terpusat ---------- */
  function createApiClient(config = {}) {
    const getToken = typeof config.getToken === "function" ? config.getToken : () => null;
    return async function api(url, options = {}) {
      const isFormData = options.body instanceof FormData;
      const headers = {
        ...(options.body && !isFormData ? { "Content-Type": "application/json" } : {}),
        ...options.headers
      };
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      let response;
      try {
        response = await fetch(url, { ...options, headers });
      } catch (networkError) {
        const aborted = networkError?.name === "AbortError";
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        if (!aborted && offline) showOfflineBanner();
        const error = new Error(
          offline
            ? "Tidak ada koneksi internet. Perubahan tidak dapat disimpan."
            : "Server tidak dapat dihubungi. Silakan coba lagi."
        );
        error.offline = offline;
        error.aborted = aborted;
        error.cause = networkError;
        throw error;
      }

      let result = null;
      try { result = await response.json(); } catch { result = null; }

      if (response.status === 401 && token) {
        clearSession();
        if (typeof config.onSessionExpired === "function") config.onSessionExpired();
        else showSessionExpired(config.onLogin);
        const error = new Error(result?.message || "Sesi Anda berakhir. Silakan masuk kembali.");
        error.status = 401;
        error.sessionExpired = true;
        throw error;
      }

      if (response.status === 403) {
        showToast(result?.message || FORBIDDEN_MESSAGE, "error");
      }

      if (!response.ok || result?.success === false) {
        const error = new Error(result?.message || statusMessage(response.status));
        error.status = response.status;
        error.data = result?.data;
        throw error;
      }

      return result?.data;
    };
  }

  global.addEventListener("offline", () => showOfflineBanner());
  global.addEventListener("online", () => {
    hideOfflineBanner();
    showReconnectedBanner();
  });

  global.SystemStatus = {
    TOKEN_KEY,
    USER_KEY,
    escapeHtml,
    showToast,
    showOfflineBanner,
    hideOfflineBanner,
    showReconnectedBanner,
    setOfflineRetry,
    showSessionExpired,
    confirmLeave,
    showLoading,
    hideLoading,
    inlineAlert,
    setButtonBusy,
    statusMessage,
    createApiClient,
    normalizeType,
    clearSession
  };
})(window);
