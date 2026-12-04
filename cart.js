/**
 * cart.js — Gestión del carrito en el navegador (localStorage).
 * Inspirado en simpleCart.js, con control de stock máximo por producto.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "manualidades_cart_v1";

  function loadFromStorage() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item.id === "string" && Number(item.qty) > 0)
        .map((item) => ({
          id: String(item.id),
          name: String(item.name || ""),
          price: Number(item.price) || 0,
          image: String(item.image || ""),
          qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
          maxStock: Math.max(0, Math.floor(Number(item.maxStock) || 0)),
        }));
    } catch (_err) {
      return [];
    }
  }

  function saveToStorage(items) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (_err) {
      // Silencioso si localStorage está bloqueado o lleno
    }
  }

  let items = loadFromStorage();
  const listeners = new Set();

  function notify() {
    saveToStorage(items);
    const snapshot = getItems();
    const summary = getSummary();
    listeners.forEach((fn) => {
      try {
        fn(snapshot, summary);
      } catch (err) {
        console.error("Error en listener de carrito:", err);
      }
    });
  }

  function getItems() {
    return items.map((item) => ({ ...item }));
  }

  function getItemQty(id) {
    const found = items.find((item) => item.id === id);
    return found ? found.qty : 0;
  }

  function getSummary() {
    let totalQty = 0;
    let totalPrice = 0;
    for (const item of items) {
      totalQty += item.qty;
      totalPrice += item.price * item.qty;
    }
    return { totalQty, totalPrice };
  }

  function addItem(product, amount = 1) {
    if (!product || !product.id) {
      return { ok: false, reason: "invalid", qty: 0 };
    }
    const maxStock = Math.max(0, Math.floor(Number(product.stock) || 0));
    if (maxStock <= 0) {
      return { ok: false, reason: "soldout", qty: 0 };
    }

    const existing = items.find((item) => item.id === product.id);
    if (existing) {
      existing.name = product.name;
      existing.price = Number(product.price) || 0;
      existing.image = product.image || existing.image;
      existing.maxStock = maxStock;

      if (existing.qty >= maxStock) {
        return { ok: false, reason: "max_stock", qty: existing.qty };
      }

      existing.qty = Math.min(maxStock, existing.qty + Math.max(1, amount));
      notify();
      return { ok: true, qty: existing.qty };
    }

    const initialQty = Math.min(maxStock, Math.max(1, amount));
    items.push({
      id: String(product.id),
      name: String(product.name),
      price: Number(product.price) || 0,
      image: String(product.image || ""),
      qty: initialQty,
      maxStock,
    });
    notify();
    return { ok: true, qty: initialQty };
  }

  function updateQty(id, nextQty, maxStockOverride) {
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return;

    const targetQty = Math.floor(Number(nextQty) || 0);
    if (targetQty <= 0) {
      items.splice(index, 1);
      notify();
      return;
    }

    const limit =
      typeof maxStockOverride === "number"
        ? Math.max(0, Math.floor(maxStockOverride))
        : items[index].maxStock;

    if (limit <= 0) {
      items.splice(index, 1);
      notify();
      return;
    }

    items[index].maxStock = limit;
    items[index].qty = Math.min(limit, targetQty);
    notify();
  }

  function removeItem(id) {
    const next = items.filter((item) => item.id !== id);
    if (next.length !== items.length) {
      items = next;
      notify();
    }
  }

  function clear() {
    if (items.length === 0) return;
    items = [];
    notify();
  }

  /**
   * Sincroniza el carrito guardado en localStorage con el stock real del CSV.
   * Devuelve mensajes informativos si algún producto se quedó sin stock o bajó su disponibilidad.
   */
  function syncWithCatalog(products) {
    if (!Array.isArray(products) || items.length === 0) {
      return [];
    }

    const byId = new Map(products.map((p) => [p.id, p]));
    const messages = [];
    const nextItems = [];
    let changed = false;

    for (const item of items) {
      const product = byId.get(item.id);
      if (!product || product.stock <= 0) {
        messages.push(`"${item.name}" se quedó sin stock y se quitó del carrito.`);
        changed = true;
        continue;
      }

      const clampedQty = Math.min(item.qty, product.stock);
      if (clampedQty !== item.qty) {
        messages.push(
          `Ajustamos "${product.name}" a ${clampedQty} u. según el stock disponible.`
        );
        changed = true;
      }

      if (
        item.name !== product.name ||
        item.price !== product.price ||
        item.image !== product.image ||
        item.maxStock !== product.stock
      ) {
        changed = true;
      }

      nextItems.push({
        id: product.id,
        name: product.name,
        price: product.price,
        image: product.image,
        qty: clampedQty,
        maxStock: product.stock,
      });
    }

    if (changed) {
      items = nextItems;
      notify();
    }

    return messages;
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return function () {};
    listeners.add(listener);
    return function unsubscribe() {
      listeners.delete(listener);
    };
  }

  global.CartStore = {
    getItems,
    getItemQty,
    getSummary,
    addItem,
    updateQty,
    removeItem,
    clear,
    syncWithCatalog,
    subscribe,
  };
})(window);
