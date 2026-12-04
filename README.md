# Manualidades — Catálogo estático con Google Sheets y WhatsApp

Tienda catálogo estática (HTML, CSS y JS puro) lista para alojar en **GitHub Pages**, sin servidor ni build step.

## Cómo funciona

1. **Lectura de stock en tiempo real:** Al cargar la página, `app.js` consulta `doGet()` de tu Google Apps Script (sin retraso de caché) o, como respaldo, la pestaña **Inventario** publicada como CSV.
2. **Carrito local:** `cart.js` guarda el carrito en `localStorage` del navegador y valida no superar el stock disponible de cada pieza.
3. **Descuento de stock + registro en Pedidos + WhatsApp:** Al confirmar el pedido, `app.js` envía un `POST` (`Content-Type: text/plain;charset=utf-8`) al Google Apps Script para descontar unidades en **Inventario** y registrar una nueva fila en **Pedidos** (lo que actualiza también ambos CSV publicados). Luego abre WhatsApp (`https://wa.me/543492289002`) con el detalle completo del pedido.

## Configuración de Google Apps Script (obligatorio para actualizar Inventario y Pedidos)

> Los enlaces públicos `.../pub?output=csv` de Google Sheets son **solo lectura**. El que escribe en las pestañas **Inventario** y **Pedidos** es tu Google Apps Script.

1. Abrí tu Google Sheet → **Extensiones → Apps Script**.
2. Copiá el contenido de [`google-apps-script.gs`](google-apps-script.gs) en el editor y guardá.
3. Hacé clic en **Implementar → Nueva implementación**:
   - Tipo: **Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona**
4. Copiá la URL generada (termina en `/exec`) y pegala en `CONFIG.appsScriptUrl` dentro de `app.js`.

## Personalización rápida

- **Nombre del emprendimiento / teléfono:** Editá el objeto `CONFIG` al inicio de `app.js`.
- **Imágenes de productos:**
  - Podés agregar archivos en `images/` con el ID del producto (por ejemplo `images/MAN-006.jpg`).
  - O bien agregar una columna **Imagen** (columna G) en la pestaña **Inventario** de tu Google Sheet con la URL o ruta de cada foto.

## Publicación en GitHub Pages

1. Subí todos los archivos (`index.html`, `styles.css`, `app.js`, `cart.js`, `google-apps-script.gs`, carpeta `images/`).
2. En el repositorio de GitHub, entrá a **Settings → Pages**.
3. En **Source**, elegí `Deploy from a branch`, rama `main` y carpeta `/ (root)`.
