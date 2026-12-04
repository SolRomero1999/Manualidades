/**
 * app.js — Catálogo conectado a Google Sheets (CSV) + descuento de stock en Apps Script + checkout WhatsApp.
 */
(function () {
  "use strict";

  // =========================================================================
  // CONFIGURACIÓN DEL SITIO
  // =========================================================================
  const CONFIG = {
    brandName: "Taller Artesanal",
    brandTagline: "Manualidades hechas a mano",
    whatsappNumber: "543492289002",
    sheetCsvUrl:
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vRwbSVkuHyziI0_vsxvV63o8BFBZNIHBpvKuf5zEFFUsTe-MmmtOEXGeHoi4nR3Ztk9lBm-eqnZ-w9f/pub?gid=0&single=true&output=csv",
    pedidosCsvUrl:
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vRwbSVkuHyziI0_vsxvV63o8BFBZNIHBpvKuf5zEFFUsTe-MmmtOEXGeHoi4nR3Ztk9lBm-eqnZ-w9f/pub?gid=1134505349&single=true&output=csv",
    // URL de implementación de Google Apps Script (Aplicación web)
    appsScriptUrl:
      "https://script.google.com/macros/s/AKfycbw-rxZ6p9FYsGjT3F2Qn1h5IIdxuE5Tv7cS-bGVkSEjTMOnDC1W9WJTiEq4zzJr28fElA/exec",
    currencyLocale: "es-AR",
  };

  // Mapeo local de imágenes por ID de producto (también podés agregar una columna "Imagen" en la Google Sheet)
  const LOCAL_IMAGE_MAP = {
    "MAN-001": "images/MAN-001.jpg",
    "MAN-002": "images/MAN-002.jpg",
    "MAN-003": "images/MAN-003.svg",
    "MAN-004": "images/MAN-004.jpg",
    "MAN-005": "images/MAN-005.svg",
  };

  const FALLBACK_IMAGE = "images/placeholder.svg";

  // =========================================================================
  // ESTADO DE LA APLICACIÓN
  // =========================================================================
  const state = {
    products: [],
    filter: "all", // 'all' | 'available'
    search: "",
    isLoading: true,
    isSubmitting: false,
    drawerView: "cart", // 'cart' | 'success'
    syncNotices: [],
  };

  // =========================================================================
  // REFERENCIAS DOM
  // =========================================================================
  const dom = {
    brandName: document.getElementById("brand-name"),
    brandTagline: document.getElementById("brand-tagline"),
    footerBrandName: document.getElementById("footer-brand-name"),

    catalogGrid: document.getElementById("catalog-grid"),
    catalogStatusText: document.getElementById("catalog-status-text"),
    catalogError: document.getElementById("catalog-error"),
    catalogErrorMsg: document.getElementById("catalog-error-message"),
    catalogEmpty: document.getElementById("catalog-empty"),

    searchInput: document.getElementById("search-input"),
    filterBtns: Array.from(document.querySelectorAll(".filter-btn")),
    refreshStockBtn: document.getElementById("refresh-stock-btn"),
    retryLoadBtn: document.getElementById("retry-load-btn"),
    clearFiltersBtn: document.getElementById("clear-filters-btn"),

    openCartBtn: document.getElementById("open-cart-btn"),
    headerCartCount: document.getElementById("header-cart-count"),
    mobileCartBar: document.getElementById("mobile-cart-bar"),
    mobileOpenCartBtn: document.getElementById("mobile-open-cart-btn"),
    mobileCartCount: document.getElementById("mobile-cart-count"),
    mobileCartTotal: document.getElementById("mobile-cart-total"),

    cartBackdrop: document.getElementById("cart-backdrop"),
    cartDrawer: document.getElementById("cart-drawer"),
    closeCartBtn: document.getElementById("close-cart-btn"),
    cartDrawerSubtitle: document.getElementById("cart-drawer-subtitle"),

    cartEmptyState: document.getElementById("cart-empty-state"),
    cartFilledState: document.getElementById("cart-filled-state"),
    cartSuccessState: document.getElementById("cart-success-state"),
    continueShoppingBtn: document.getElementById("continue-shopping-btn"),

    cartSyncAlert: document.getElementById("cart-sync-alert"),
    cartItemsList: document.getElementById("cart-items-list"),
    cartTotalQty: document.getElementById("cart-total-qty"),
    cartTotalPrice: document.getElementById("cart-total-price"),

    checkoutForm: document.getElementById("checkout-form"),
    customerNameInput: document.getElementById("customer-name"),
    customerNoteInput: document.getElementById("customer-note"),
    checkoutError: document.getElementById("checkout-error"),
    checkoutSubmitBtn: document.getElementById("checkout-submit-btn"),
    checkoutBtnText: document.getElementById("checkout-btn-text"),
    clearCartBtn: document.getElementById("clear-cart-btn"),

    successMessageText: document.getElementById("success-message-text"),
    fallbackWhatsappLink: document.getElementById("fallback-whatsapp-link"),
    afterOrderBtn: document.getElementById("after-order-btn"),

    toastContainer: document.getElementById("toast-container"),
  };

  // =========================================================================
  // UTILIDADES
  // =========================================================================
  function formatCurrency(amount) {
    const value = Number(amount) || 0;
    return (
      "$" +
      value.toLocaleString(CONFIG.currencyLocale, {
        minimumFractionDigits: value % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })
    );
  }

  function normalizeHeader(header) {
    return String(header || "")
      .replace(/^\uFEFF/, "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function parsePrice(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    let cleaned = String(raw || "")
      .replace(/[^0-9.,-]/g, "")
      .trim();
    if (!cleaned) return 0;

    // Caso "3.500,50" -> miles con punto, decimal con coma
    if (cleaned.includes(".") && cleaned.includes(",")) {
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else if (cleaned.includes(",")) {
      // Caso "3500,50" o "3,500"
      const parts = cleaned.split(",");
      if (parts.length === 2 && parts[1].length <= 2) {
        cleaned = cleaned.replace(",", ".");
      } else {
        cleaned = cleaned.replace(/,/g, "");
      }
    } else if (cleaned.includes(".")) {
      // Caso "3.500" (separador de miles) vs "3500.50"
      const parts = cleaned.split(".");
      if (parts.length > 1 && parts[parts.length - 1].length === 3) {
        cleaned = cleaned.replace(/\./g, "");
      }
    }

    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  }

  function parseStock(raw) {
    const num = parseInt(String(raw || "0").replace(/[^0-9-]/g, ""), 10);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  }

  /**
   * Parser CSV RFC 4180: soporta comillas, comas internas, saltos de línea y "" escapadas.
   */
  function parseCSV(text) {
    const rows = [];
    let currentRow = [];
    let currentField = "";
    let inQuotes = false;

    const input = String(text || "").replace(/^\uFEFF/, "");

    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      const nextChar = input[i + 1];

      if (inQuotes) {
        if (char === '"' && nextChar === '"') {
          currentField += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          currentField += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ",") {
          currentRow.push(currentField);
          currentField = "";
        } else if (char === "\r" && nextChar === "\n") {
          currentRow.push(currentField);
          rows.push(currentRow);
          currentRow = [];
          currentField = "";
          i++;
        } else if (char === "\n" || char === "\r") {
          currentRow.push(currentField);
          rows.push(currentRow);
          currentRow = [];
          currentField = "";
        } else {
          currentField += char;
        }
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      rows.push(currentRow);
    }

    return rows.filter((row) => row.some((cell) => String(cell).trim() !== ""));
  }

  function resolveProductImage(id, csvImageUrl) {
    const trimmed = String(csvImageUrl || "").trim();
    if (trimmed) return trimmed;
    if (LOCAL_IMAGE_MAP[id]) return LOCAL_IMAGE_MAP[id];
    if (id) return `images/${encodeURIComponent(id)}.jpg`;
    return FALLBACK_IMAGE;
  }

  function mapCsvRowsToProducts(rows) {
    if (!rows || rows.length < 2) return [];

    const headers = rows[0].map(normalizeHeader);
    const idx = {
      id: headers.indexOf("id"),
      name: headers.indexOf("producto"),
      description: headers.indexOf("descripcion"),
      price: headers.indexOf("precio"),
      stock: headers.indexOf("stock"),
      status: headers.indexOf("estado"),
      image: headers.findIndex((h) => h === "imagen" || h === "foto" || h === "image"),
    };

    // Respaldo por orden de columnas A-F si algún encabezado cambiara
    const colId = idx.id !== -1 ? idx.id : 0;
    const colName = idx.name !== -1 ? idx.name : 1;
    const colDesc = idx.description !== -1 ? idx.description : 2;
    const colPrice = idx.price !== -1 ? idx.price : 3;
    const colStock = idx.stock !== -1 ? idx.stock : 4;
    const colStatus = idx.status !== -1 ? idx.status : 5;

    const products = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const id = String(row[colId] || "").trim();
      const name = String(row[colName] || "").trim();
      if (!id || !name) continue;

      const stock = parseStock(row[colStock]);
      const rawStatus = String(row[colStatus] || "").trim();
      const csvImg = idx.image !== -1 ? row[idx.image] : "";

      products.push({
        id,
        name,
        description: String(row[colDesc] || "").trim(),
        price: parsePrice(row[colPrice]),
        stock,
        status: stock > 0 ? rawStatus || "Disponible" : "Agotado",
        image: resolveProductImage(id, csvImg),
      });
    }

    return products;
  }

  function showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    dom.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2600);
  }

  function applyImageFallback(imgElement) {
    imgElement.addEventListener("error", function handleImgError() {
      if (imgElement.dataset.fallbackApplied === "1") return;
      imgElement.dataset.fallbackApplied = "1";
      imgElement.src = FALLBACK_IMAGE;
    });
  }

  // =========================================================================
  // CARGA DE STOCK DESDE GOOGLE SHEETS (Apps Script en vivo o CSV publicado)
  // =========================================================================
  async function fetchProductsFromAppsScript() {
    const scriptUrl = String(CONFIG.appsScriptUrl || "").trim();
    if (!scriptUrl) return null;

    const separator = scriptUrl.includes("?") ? "&" : "?";
    const response = await fetch(`${scriptUrl}${separator}_t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;

    const data = await response.json();
    if (!data || data.ok !== true || !Array.isArray(data.products)) {
      return null;
    }

    return data.products.map((item) => {
      const id = String(item.id || "").trim();
      const stock = parseStock(item.stock);
      return {
        id,
        name: String(item.name || "").trim(),
        description: String(item.description || "").trim(),
        price: parsePrice(item.price),
        stock,
        status: stock > 0 ? String(item.status || "Disponible").trim() : "Agotado",
        image: resolveProductImage(id, item.image || ""),
      };
    });
  }

  async function fetchProductsFromCsv() {
    const separator = CONFIG.sheetCsvUrl.includes("?") ? "&" : "?";
    const url = `${CONFIG.sheetCsvUrl}${separator}_t=${Date.now()}`;

    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`No se pudo leer el catálogo (HTTP ${response.status})`);
    }

    const csvText = await response.text();
    const rows = parseCSV(csvText);
    return mapCsvRowsToProducts(rows);
  }

  async function loadCatalog() {
    state.isLoading = true;
    dom.catalogError.hidden = true;
    dom.refreshStockBtn.classList.add("is-spinning");
    dom.refreshStockBtn.disabled = true;
    dom.catalogStatusText.textContent = "Actualizando stock desde la tienda...";

    try {
      let products = null;

      // Si Apps Script tiene doGet() implementado, evita el caché de ~5 min del CSV publicado
      if (String(CONFIG.appsScriptUrl || "").trim()) {
        try {
          products = await fetchProductsFromAppsScript();
        } catch (scriptErr) {
          console.warn("No se pudo leer stock vía doGet, usando CSV de respaldo:", scriptErr);
        }
      }

      if (!products || products.length === 0) {
        products = await fetchProductsFromCsv();
      }

      if (products.length === 0) {
        throw new Error("El catálogo no contiene productos válidos.");
      }

      state.products = products;
      state.isLoading = false;

      // Sincroniza el carrito con el stock real recién leído
      const notices = window.CartStore.syncWithCatalog(products);
      if (notices.length > 0) {
        state.syncNotices = notices;
      }

      renderCatalog();
      renderCart();
    } catch (error) {
      console.error("Error cargando inventario de Google Sheets:", error);
      state.isLoading = false;

      if (state.products.length === 0) {
        dom.catalogGrid.innerHTML = "";
        dom.catalogStatusText.textContent = "No pudimos conectar con el inventario.";
      } else {
        dom.catalogStatusText.textContent = "Mostrando última copia cargada.";
      }

      dom.catalogErrorMsg.textContent =
        "No pudimos actualizar el stock desde Google Sheets. Revisá tu conexión y volvé a intentar.";
      dom.catalogError.hidden = false;
    } finally {
      dom.refreshStockBtn.classList.remove("is-spinning");
      dom.refreshStockBtn.disabled = false;
    }
  }

  // =========================================================================
  // RENDER DEL CATÁLOGO
  // =========================================================================
  function getFilteredProducts() {
    const query = state.search.trim().toLowerCase();
    return state.products.filter((product) => {
      if (state.filter === "available" && product.stock <= 0) {
        return false;
      }
      if (!query) return true;
      const haystack = `${product.name} ${product.description} ${product.id}`.toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderCatalog() {
    if (state.isLoading && state.products.length === 0) return;

    const filtered = getFilteredProducts();
    const availableCount = state.products.filter((p) => p.stock > 0).length;
    dom.catalogStatusText.textContent = `${state.products.length} productos · ${availableCount} disponibles`;

    dom.catalogGrid.innerHTML = "";

    if (filtered.length === 0) {
      dom.catalogEmpty.hidden = false;
      return;
    }

    dom.catalogEmpty.hidden = true;
    const fragment = document.createDocumentFragment();

    for (const product of filtered) {
      const inCartQty = window.CartStore.getItemQty(product.id);
      const isSoldOut = product.stock <= 0;
      const reachedMax = !isSoldOut && inCartQty >= product.stock;

      const card = document.createElement("article");
      card.className = `product-card${isSoldOut ? " is-soldout" : ""}`;

      // Imagen + badge de estado
      const media = document.createElement("div");
      media.className = "product-media";

      const img = document.createElement("img");
      img.src = product.image;
      img.alt = product.name;
      img.loading = "lazy";
      applyImageFallback(img);

      const badge = document.createElement("span");
      if (isSoldOut) {
        badge.className = "stock-badge is-soldout";
        badge.textContent = "Agotado";
      } else if (product.stock <= 3) {
        badge.className = "stock-badge is-low";
        badge.textContent = `Disponible · ¡Últimas ${product.stock}!`;
      } else {
        badge.className = "stock-badge is-available";
        badge.textContent = "Disponible";
      }

      media.append(img, badge);

      // Cuerpo de la tarjeta
      const body = document.createElement("div");
      body.className = "product-body";

      const meta = document.createElement("div");
      meta.className = "product-meta";

      const idTag = document.createElement("span");
      idTag.className = "product-id";
      idTag.textContent = product.id;

      const stockQty = document.createElement("span");
      stockQty.className = "product-stock-qty";
      stockQty.textContent = isSoldOut
        ? "Sin stock"
        : `${product.stock} ${product.stock === 1 ? "unidad" : "unidades"}`;

      meta.append(idTag, stockQty);

      const title = document.createElement("h3");
      title.className = "product-title";
      title.textContent = product.name;

      const desc = document.createElement("p");
      desc.className = "product-desc";
      desc.textContent = product.description || "Pieza artesanal hecha a mano.";

      const footer = document.createElement("div");
      footer.className = "product-footer";

      const price = document.createElement("span");
      price.className = "product-price";
      price.textContent = formatCurrency(product.price);

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn btn-primary";

      if (isSoldOut) {
        addBtn.disabled = true;
        addBtn.setAttribute("aria-disabled", "true");
        addBtn.textContent = "Agotado";
      } else if (reachedMax) {
        addBtn.disabled = true;
        addBtn.setAttribute("aria-disabled", "true");
        addBtn.textContent = `Máximo (${inCartQty})`;
      } else {
        addBtn.textContent = inCartQty > 0 ? `Agregar (${inCartQty})` : "Agregar al carrito";
        addBtn.addEventListener("click", () => handleAddToCart(product));
      }

      footer.append(price, addBtn);
      body.append(meta, title, desc, footer);
      card.append(media, body);
      fragment.appendChild(card);
    }

    dom.catalogGrid.appendChild(fragment);
  }

  function handleAddToCart(product) {
    const result = window.CartStore.addItem(product, 1);
    if (!result.ok) {
      if (result.reason === "max_stock") {
        showToast(`Ya tenés el máximo disponible de "${product.name}".`);
      } else {
        showToast(`"${product.name}" está agotado.`);
      }
      return;
    }

    state.drawerView = "cart";
    showToast(`Agregaste "${product.name}" al carrito`);
  }

  // =========================================================================
  // RENDER DEL CARRITO Y DRAWER
  // =========================================================================
  function renderCart() {
    const items = window.CartStore.getItems();
    const summary = window.CartStore.getSummary();

    // Contadores del header y barra móvil
    dom.headerCartCount.textContent = String(summary.totalQty);
    dom.headerCartCount.classList.toggle("is-empty", summary.totalQty === 0);

    dom.mobileCartCount.textContent = String(summary.totalQty);
    dom.mobileCartTotal.textContent = formatCurrency(summary.totalPrice);
    dom.mobileCartBar.hidden = summary.totalQty === 0;

    dom.cartDrawerSubtitle.textContent =
      summary.totalQty === 1 ? "1 producto" : `${summary.totalQty} productos`;

    if (state.drawerView === "success") {
      dom.cartEmptyState.hidden = true;
      dom.cartFilledState.hidden = true;
      dom.cartSuccessState.hidden = false;
      return;
    }

    dom.cartSuccessState.hidden = true;

    if (items.length === 0) {
      dom.cartEmptyState.hidden = false;
      dom.cartFilledState.hidden = true;
      return;
    }

    dom.cartEmptyState.hidden = true;
    dom.cartFilledState.hidden = false;

    if (state.syncNotices.length > 0) {
      dom.cartSyncAlert.textContent = state.syncNotices.join(" ");
      dom.cartSyncAlert.hidden = false;
    } else {
      dom.cartSyncAlert.hidden = true;
    }

    dom.cartItemsList.innerHTML = "";
    const fragment = document.createDocumentFragment();

    for (const item of items) {
      const productInCatalog = state.products.find((p) => p.id === item.id);
      const maxStock = productInCatalog ? productInCatalog.stock : item.maxStock;

      const li = document.createElement("li");
      li.className = "cart-item";

      const img = document.createElement("img");
      img.className = "cart-item-img";
      img.src = item.image || resolveProductImage(item.id, "");
      img.alt = item.name;
      applyImageFallback(img);

      const info = document.createElement("div");
      info.className = "cart-item-info";

      const top = document.createElement("div");
      top.className = "cart-item-top";

      const nameEl = document.createElement("span");
      nameEl.className = "cart-item-name";
      nameEl.textContent = item.name;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "cart-item-remove";
      removeBtn.setAttribute("aria-label", `Quitar ${item.name}`);
      removeBtn.textContent = "✕";
      removeBtn.addEventListener("click", () => {
        window.CartStore.removeItem(item.id);
      });

      top.append(nameEl, removeBtn);

      const bottom = document.createElement("div");
      bottom.className = "cart-item-bottom";

      const stepper = document.createElement("div");
      stepper.className = "qty-stepper";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.setAttribute("aria-label", `Restar una unidad de ${item.name}`);
      minusBtn.textContent = "−";
      minusBtn.addEventListener("click", () => {
        window.CartStore.updateQty(item.id, item.qty - 1, maxStock);
      });

      const qtySpan = document.createElement("span");
      qtySpan.textContent = String(item.qty);

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.setAttribute("aria-label", `Sumar una unidad de ${item.name}`);
      plusBtn.textContent = "+";
      plusBtn.disabled = maxStock > 0 && item.qty >= maxStock;
      plusBtn.addEventListener("click", () => {
        window.CartStore.updateQty(item.id, item.qty + 1, maxStock);
      });

      stepper.append(minusBtn, qtySpan, plusBtn);

      const subtotal = document.createElement("span");
      subtotal.className = "cart-item-subtotal";
      subtotal.textContent = formatCurrency(item.price * item.qty);

      bottom.append(stepper, subtotal);
      info.append(top, bottom);
      li.append(img, info);
      fragment.appendChild(li);
    }

    dom.cartItemsList.appendChild(fragment);
    dom.cartTotalQty.textContent = String(summary.totalQty);
    dom.cartTotalPrice.textContent = formatCurrency(summary.totalPrice);
  }

  function openDrawer() {
    dom.cartBackdrop.hidden = false;
    dom.cartDrawer.hidden = false;
    document.body.classList.add("drawer-open");
    dom.openCartBtn.setAttribute("aria-expanded", "true");
    dom.closeCartBtn.focus();
  }

  function closeDrawer() {
    dom.cartBackdrop.hidden = true;
    dom.cartDrawer.hidden = true;
    document.body.classList.remove("drawer-open");
    dom.openCartBtn.setAttribute("aria-expanded", "false");
    if (state.drawerView === "success") {
      state.drawerView = "cart";
      renderCart();
    }
  }

  // =========================================================================
  // CHECKOUT: DESCUENTO EN APPS SCRIPT + MENSAJE DE WHATSAPP
  // =========================================================================
  function buildWhatsAppUrl(customerName, customerNote, items, summary) {
    const lines = [
      `¡Hola! Quiero hacer un pedido en *${CONFIG.brandName}* ✨`,
      "",
      `*Cliente:* ${customerName}`,
      "",
      "*Detalle del pedido:*",
    ];

    for (const item of items) {
      const subtotal = formatCurrency(item.price * item.qty);
      lines.push(`• ${item.qty}x ${item.name} (${item.id}) — ${subtotal}`);
    }

    lines.push("");
    lines.push(`*Cantidad total:* ${summary.totalQty}`);
    lines.push(`*Total estimado:* ${formatCurrency(summary.totalPrice)}`);

    if (customerNote) {
      lines.push("");
      lines.push(`*Nota:* ${customerNote}`);
    }

    lines.push("");
    lines.push("¡Gracias! Quedo atento/a para coordinar el pago y la entrega.");

    const encodedMessage = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${CONFIG.whatsappNumber}?text=${encodedMessage}`;
  }

  function applyOptimisticStockDeduction(orderedItems) {
    const qtyById = new Map(orderedItems.map((i) => [i.id, i.qty]));
    state.products = state.products.map((product) => {
      const boughtQty = qtyById.get(product.id) || 0;
      if (boughtQty <= 0) return product;
      const nextStock = Math.max(0, product.stock - boughtQty);
      return {
        ...product,
        stock: nextStock,
        status: nextStock > 0 ? "Disponible" : "Agotado",
      };
    });
    renderCatalog();
  }

  async function handleCheckoutSubmit(event) {
    event.preventDefault();
    if (state.isSubmitting) return;

    dom.checkoutError.hidden = true;
    const items = window.CartStore.getItems();
    const summary = window.CartStore.getSummary();

    if (items.length === 0) {
      dom.checkoutError.textContent = "Tu carrito está vacío.";
      dom.checkoutError.hidden = false;
      return;
    }

    const customerName = dom.customerNameInput.value.trim();
    const customerNote = dom.customerNoteInput.value.trim();

    if (!customerName) {
      dom.checkoutError.textContent = "Por favor, escribí tu nombre para identificar el pedido.";
      dom.checkoutError.hidden = false;
      dom.customerNameInput.focus();
      return;
    }

    state.isSubmitting = true;
    dom.checkoutSubmitBtn.disabled = true;
    dom.checkoutBtnText.textContent = "Registrando pedido...";

    const payload = {
      cliente: customerName,
      nota: customerNote,
      resumen: items.map((item) => `${item.qty}x ${item.name} (${item.id})`).join(", "),
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        qty: item.qty,
        price: item.price,
      })),
      totalQty: summary.totalQty,
      totalPrice: summary.totalPrice,
    };

    const whatsappUrl = buildWhatsAppUrl(customerName, customerNote, items, summary);

    try {
      const scriptUrl = String(CONFIG.appsScriptUrl || "").trim();
      const scriptConfigured = Boolean(scriptUrl);

      if (scriptConfigured) {
        const response = await fetch(scriptUrl, {
          method: "POST",
          headers: {
            // text/plain evita el preflight CORS con Google Apps Script
            "Content-Type": "text/plain;charset=utf-8",
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          throw new Error(`Apps Script respondió HTTP ${response.status}`);
        }

        const rawReply = (await response.text()).trim();
        if (rawReply && rawReply !== "OK") {
          let parsedReply = null;
          try {
            parsedReply = JSON.parse(rawReply);
          } catch (_ignore) {
            parsedReply = null;
          }

          if (parsedReply && parsedReply.ok === false) {
            if (Array.isArray(parsedReply.insufficient) && parsedReply.insufficient.length > 0) {
              const details = parsedReply.insufficient
                .map((it) => `${it.name || it.id} (disponible: ${it.available})`)
                .join(", ");
              await loadCatalog();
              throw new Error(`No hay stock suficiente para: ${details}. Actualizamos el carrito.`);
            }
            throw new Error(parsedReply.error || "No se pudo registrar el pedido.");
          }
        }
      } else {
        console.warn(
          "[Manualidades] CONFIG.appsScriptUrl no está configurada aún. El pedido se enviará por WhatsApp sin descontar stock ni guardar en Pedidos."
        );
      }

      // Descuento inmediato en la vista actual (además del descuento en Google Sheets)
      applyOptimisticStockDeduction(items);

      state.syncNotices = [];
      state.drawerView = "success";
      dom.fallbackWhatsappLink.href = whatsappUrl;
      dom.successMessageText.textContent = scriptConfigured
        ? "Descontamos el stock de tu pedido, lo registramos en Pedidos y preparamos WhatsApp para enviárselo al vendedor."
        : "Preparamos tu pedido para enviarlo por WhatsApp. (Falta pegar la URL del Google Apps Script en CONFIG.appsScriptUrl dentro de app.js para actualizar Inventario y registrar el pedido en Pedidos).";

      window.CartStore.clear();
      dom.checkoutForm.reset();

      // Abrir WhatsApp (con enlace de respaldo visible en el drawer por si el navegador bloquea el popup)
      window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("Error enviando pedido a Google Apps Script:", error);
      dom.checkoutError.textContent =
        error && error.message && error.message.startsWith("No hay stock suficiente")
          ? error.message
          : "No pudimos registrar el pedido en el sistema de stock. Intentá nuevamente en unos segundos.";
      dom.checkoutError.hidden = false;
    } finally {
      state.isSubmitting = false;
      dom.checkoutSubmitBtn.disabled = false;
      dom.checkoutBtnText.textContent = "Finalizar pedido por WhatsApp";
    }
  }

  // =========================================================================
  // INICIALIZACIÓN Y EVENTOS
  // =========================================================================
  function bindEvents() {
    dom.searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderCatalog();
    });

    for (const btn of dom.filterBtns) {
      btn.addEventListener("click", () => {
        state.filter = btn.dataset.filter || "all";
        for (const other of dom.filterBtns) {
          other.classList.toggle("is-active", other === btn);
        }
        renderCatalog();
      });
    }

    dom.clearFiltersBtn.addEventListener("click", () => {
      state.search = "";
      state.filter = "all";
      dom.searchInput.value = "";
      for (const btn of dom.filterBtns) {
        btn.classList.toggle("is-active", btn.dataset.filter === "all");
      }
      renderCatalog();
    });

    dom.refreshStockBtn.addEventListener("click", loadCatalog);
    dom.retryLoadBtn.addEventListener("click", loadCatalog);

    dom.openCartBtn.addEventListener("click", openDrawer);
    dom.mobileOpenCartBtn.addEventListener("click", openDrawer);
    dom.closeCartBtn.addEventListener("click", closeDrawer);
    dom.cartBackdrop.addEventListener("click", closeDrawer);
    dom.continueShoppingBtn.addEventListener("click", closeDrawer);
    dom.afterOrderBtn.addEventListener("click", closeDrawer);

    dom.clearCartBtn.addEventListener("click", () => {
      state.syncNotices = [];
      window.CartStore.clear();
      showToast("Carrito vaciado");
    });

    dom.checkoutForm.addEventListener("submit", handleCheckoutSubmit);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !dom.cartDrawer.hidden) {
        closeDrawer();
      }
    });

    window.CartStore.subscribe(() => {
      renderCatalog();
      renderCart();
    });
  }

  function applyBrandConfig() {
    if (dom.brandName) dom.brandName.textContent = CONFIG.brandName;
    if (dom.brandTagline) dom.brandTagline.textContent = CONFIG.brandTagline;
    if (dom.footerBrandName) dom.footerBrandName.textContent = CONFIG.brandName;
    document.title = `${CONFIG.brandName} — ${CONFIG.brandTagline}`;
  }

  function init() {
    applyBrandConfig();
    bindEvents();
    renderCart();
    loadCatalog();
  }

  init();
})();
