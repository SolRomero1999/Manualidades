/**
 * Google Apps Script para conectar la tienda estática con Google Sheets.
 *
 * Cómo instalarlo:
 * 1. Abrí tu Google Sheet → Extensiones → Apps Script.
 * 2. Reemplazá todo el contenido de Code.gs por este archivo y guardá.
 * 3. Hacé clic en "Implementar" → "Nueva implementación" → Tipo: "Aplicación web".
 *    - Ejecutar como: "Yo"
 *    - Quién tiene acceso: "Cualquier persona"
 * 4. Copiá la URL que termina en /exec y pegala en CONFIG.appsScriptUrl dentro de app.js.
 */

var SHEET_INVENTARIO = "Inventario";
var SHEET_PEDIDOS = "Pedidos";

/**
 * GET: Devuelve el inventario actual en JSON en tiempo real (sin caché de CSV).
 * Si la hoja tiene columnas A..F (y opcional G: Imagen), las devuelve listas para el catálogo.
 */
function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INVENTARIO);
  if (!sheet) {
    return jsonResponse({ ok: false, error: "No se encontró la pestaña Inventario" });
  }

  var rows = sheet.getDataRange().getValues();
  if (rows.length < 2) {
    return jsonResponse({ ok: true, products: [] });
  }

  var products = [];
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    var id = String(row[0] || "").trim();
    var name = String(row[1] || "").trim();
    if (!id || !name) continue;

    var stock = Math.max(0, Number(row[4]) || 0);
    products.push({
      id: id,
      name: name,
      description: String(row[2] || "").trim(),
      price: Number(row[3]) || 0,
      stock: stock,
      status: stock > 0 ? String(row[5] || "Disponible").trim() : "Agotado",
      image: row.length > 6 ? String(row[6] || "").trim() : ""
    });
  }

  return jsonResponse({ ok: true, products: products });
}

/**
 * POST: Descuenta stock de "Inventario" y registra el pedido en "Pedidos".
 * Recibe JSON enviado como text/plain para evitar preflight CORS.
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var data = JSON.parse(e.postData.contents);
    var items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) {
      return jsonResponse({ ok: false, error: "Pedido sin productos" });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var invSheet = ss.getSheetByName(SHEET_INVENTARIO);
    var pedSheet = ss.getSheetByName(SHEET_PEDIDOS);

    if (!invSheet || !pedSheet) {
      return jsonResponse({ ok: false, error: "Faltan las pestañas Inventario o Pedidos" });
    }

    var rows = invSheet.getDataRange().getValues();
    var insufficient = [];

    // Primera pasada: verificar stock disponible
    items.forEach(function (item) {
      var qty = Math.max(0, Math.floor(Number(item.qty) || 0));
      if (qty <= 0) return;

      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === String(item.id).trim()) {
          var currentStock = Math.max(0, Number(rows[i][4]) || 0);
          if (currentStock < qty) {
            insufficient.push({
              id: item.id,
              name: rows[i][1],
              available: currentStock,
              requested: qty
            });
          }
          break;
        }
      }
    });

    if (insufficient.length > 0) {
      return jsonResponse({
        ok: false,
        error: "Stock insuficiente para uno o más productos",
        insufficient: insufficient
      });
    }

    // Segunda pasada: descontar stock en columna E (índice 4 -> columna 5)
    items.forEach(function (item) {
      var qty = Math.max(0, Math.floor(Number(item.qty) || 0));
      if (qty <= 0) return;

      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === String(item.id).trim()) {
          var currentStock = Math.max(0, Number(rows[i][4]) || 0);
          var newStock = Math.max(0, currentStock - qty);
          invSheet.getRange(i + 1, 5).setValue(newStock);
          rows[i][4] = newStock;
          break;
        }
      }
    });

    // Armar texto legible de productos para la pestaña Pedidos
    var productosTexto =
      data.resumen ||
      items
        .map(function (it) {
          var label = it.name ? it.name + " (" + it.id + ")" : it.id;
          return it.qty + "x " + label;
        })
        .join(", ");

    if (data.nota) {
      productosTexto += " | Nota: " + data.nota;
    }

    // Columnas de Pedidos: A: Fecha | B: Cliente | C: Productos | D: Cantidad total | E: Total $ | F: Estado
    pedSheet.appendRow([
      new Date(),
      data.cliente || "Sin nombre",
      productosTexto,
      Number(data.totalQty) || 0,
      Number(data.totalPrice) || 0,
      "Pendiente"
    ]);

    SpreadsheetApp.flush();
    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
