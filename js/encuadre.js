/* =========================================================================
   encuadre.js  —  Encuadre parejo de las fotos de producto
   -------------------------------------------------------------------------
   Cada foto llega con su propio margen: en unas el bote toca los bordes y en
   otras flota pequeño en medio del blanco. En la tienda eso se ve como
   productos de tamaños distintos, aunque el cuadro de la tarjeta sea igual.

   Aquí se recorta el fondo blanco sobrante y el producto se centra en un
   cuadrado blanco de LADO px, ocupando siempre la misma parte (OCUPA). Así
   todas las fotos quedan a la misma "distancia", vengan de donde vengan.

   Si el fondo no es liso (un banner, una foto con ambiente) la foto NO se
   toca: recortarla la estropearía. Lo mismo si el navegador no la puede
   leer (HEIC en Chrome, por ejemplo): se sube tal cual.
   ========================================================================= */

const Encuadre = (() => {
  const LADO = 1000;     // px del cuadrado final
  const OCUPA = 0.8;     // el lado mayor del producto ocupa el 80% del cuadro
  const UMBRAL = 24;     // cuánto puede alejarse del blanco y seguir siendo fondo
  const CALIDAD = 0.88;  // JPEG

  /* Las fotos ya encuadradas llevan este prefijo en el nombre del archivo:
     así el botón del panel sabe cuáles ya pasaron y no las repite. */
  const PREFIJO = "encuadre-";

  const abrirImagen = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("el navegador no pudo abrir la imagen"));
    img.src = src;
  });

  /* Las fotos de la tienda se DESCARGAN con fetch y se abren desde una URL
     local (blob:). Cargarlas directo con <img crossorigin> fallaba en
     algunos navegadores (Safari sobre todo): si la miniatura de la tabla ya
     había cargado esa foto, reusaban esa copia y prohibían leer sus píxeles. */
  const cargarImagen = async (src) => {
    if (/^blob:/.test(src)) return abrirImagen(src);
    let r;
    try { r = await fetch(src, { mode: "cors", cache: "no-store" }); }
    catch (e) { throw new Error("no se pudo descargar la foto (" + e.message + ")"); }
    if (!r.ok) throw new Error(`no se pudo descargar la foto (HTTP ${r.status})`);
    const url = URL.createObjectURL(await r.blob());
    try { return await abrirImagen(url); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
  };

  /* iPhone limita la memoria total de lienzos: se vacían al terminar. */
  const soltar = (...lienzos) => lienzos.forEach(c => { c.width = 0; c.height = 0; });

  /* Dibuja la imagen sobre blanco (los PNG transparentes quedan con fondo
     blanco) y devuelve el lienzo con sus píxeles. */
  const sobreBlanco = (img) => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    return { c, ctx };
  };

  /* Caja que ocupa el producto, o null si el fondo no es blanco liso. */
  const cajaProducto = (ctx, W, H) => {
    const d = ctx.getImageData(0, 0, W, H).data;
    const esFondo = (i) => (255 - Math.min(d[i], d[i + 1], d[i + 2])) <= UMBRAL;

    // Al menos tres esquinas blancas: si no, es un banner o una foto con
    // ambiente, y recortarla la estropearía.
    const esquinas = [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]
      .filter(([x, y]) => esFondo((y * W + x) * 4)).length;
    if (esquinas < 3) return null;

    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (esFondo((y * W + x) * 4)) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null;   // imagen toda blanca
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };

  /* Devuelve un Blob JPEG encuadrado, o null si la foto no se debe tocar. */
  const desdeImagen = async (img) => {
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) return null;
    const { c, ctx } = sobreBlanco(img);
    if (!ctx) throw new Error("el navegador no dio un lienzo (¿sin memoria?)");
    const caja = cajaProducto(ctx, W, H);
    if (!caja) { soltar(c); return null; }

    const esc = (LADO * OCUPA) / Math.max(caja.w, caja.h);
    const nw = Math.round(caja.w * esc), nh = Math.round(caja.h * esc);

    const out = document.createElement("canvas");
    out.width = LADO; out.height = LADO;
    const o = out.getContext("2d");
    o.fillStyle = "#fff";
    o.fillRect(0, 0, LADO, LADO);
    o.imageSmoothingQuality = "high";
    o.drawImage(c, caja.x, caja.y, caja.w, caja.h,
      Math.round((LADO - nw) / 2), Math.round((LADO - nh) / 2), nw, nh);

    const blob = await new Promise((resolve) => out.toBlob(resolve, "image/jpeg", CALIDAD));
    soltar(c, out);
    if (!blob) throw new Error("el navegador no pudo generar el JPEG");
    return blob;
  };

  /* Para un archivo recién elegido en el panel. Devuelve un File listo para
     subir, o el original si no se pudo (o no se debía) encuadrar. */
  const archivo = async (file) => {
    const url = URL.createObjectURL(file);
    try {
      const blob = await desdeImagen(await abrirImagen(url));
      if (!blob) return file;
      const base = file.name.replace(/\.[^.]+$/, "");
      return new File([blob], `${PREFIJO}${base}.jpg`, { type: "image/jpeg" });
    } catch (e) {
      return file;
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  /* Para una foto que ya está en la tienda (URL). null = no se toca. */
  const desdeUrl = async (src) => desdeImagen(await cargarImagen(src));

  const yaEncuadrada = (url) => String(url || "").includes(PREFIJO);

  return { archivo, desdeUrl, yaEncuadrada, PREFIJO };
})();
