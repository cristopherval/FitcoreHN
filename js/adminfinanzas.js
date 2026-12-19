/* =========================================================================
   adminfinanzas.js  —  Ventas concretadas
   -------------------------------------------------------------------------
   La sección de Pedidos sirve para despachar: lo que entró hoy y hay que
   entregar. Finanzas mira lo contrario, lo que ya se cobró, y suma.

   Una venta aquí es un pedido en estado "entregada", venga de donde venga:
   de la tienda (el cliente compró y después la marcaste entregada) o de
   mostrador (se la vendiste en persona y la cargas a mano). Las dos cuentan
   igual para el total del mes, y por eso se guardan en la misma tabla.

   Se puede corregir cualquier dato y se puede borrar: las líneas del pedido
   caen solas con él (on delete cascade).
   ========================================================================= */

const Finanzas = (() => {
  const fmt = (n) => `L. ${Number(n || 0).toLocaleString("es-HN")}`;

  let ventas = [];        // pedidos entregados
  let lineas = [];        // líneas de la venta que se está editando
  let catalogo = [];      // productos, para los selectores
  let zonas = [];
  let registro = [];      // clientes ya registrados, para sugerir
  let editando = null;    // el pedido abierto, o null si es nueva
  const vista = { periodo: "mes", origen: "", buscar: "" };

  const toast = (m) => (typeof Admin !== "undefined" && Admin.toast)
    ? Admin.toast(m) : alert(m);

  /* ---------- Fechas ---------- */

  /* Rango del periodo elegido, en hora local. `desde` incluido, `hasta`
     excluido, para no perder ni duplicar la venta del último día. */
  const rango = () => {
    const hoy = new Date();
    const y = hoy.getFullYear(), m = hoy.getMonth(), d = hoy.getDate();
    switch (vista.periodo) {
      case "hoy":        return [new Date(y, m, d), new Date(y, m, d + 1)];
      // La semana empieza el lunes: getDay() da 0 para domingo.
      case "semana": {
        // El fin se cuenta desde el propio lunes: si el lunes cayó en el
        // mes anterior, sumarle 7 a su día dentro del mes actual se pasaba.
        const lunes = new Date(y, m, d - ((hoy.getDay() + 6) % 7));
        return [lunes, new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 7)];
      }
      case "mes":        return [new Date(y, m, 1), new Date(y, m + 1, 1)];
      case "mes-pasado": return [new Date(y, m - 1, 1), new Date(y, m, 1)];
      case "anio":       return [new Date(y, 0, 1), new Date(y + 1, 0, 1)];
      default:           return [null, null];
    }
  };

  const fechaCorta = (iso) => new Date(iso).toLocaleDateString("es-HN",
    { day: "2-digit", month: "short", year: "numeric" });

  /* El <input type="datetime-local"> no entiende zonas horarias: hay que
     darle la hora local ya formateada, no el ISO en UTC. */
  const paraInput = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  /* ---------- Carga ----------
     El catálogo, las zonas y los clientes van aparte de las ventas: el
     formulario también se abre desde Pedidos ("+ Registrar pedido"), sin
     haber pasado nunca por Finanzas. Si estos datos colgaran de la lista de
     ventas, ahí el selector de productos saldría vacío. */
  const cargarApoyo = async () => {
    const [prod, zon, cli, costos] = await Promise.all([
      sb.from("productos").select("id,nombre,precio,imagen_url").order("nombre", { ascending: true }),
      sb.from("zonas_envio").select("*").order("orden", { ascending: true }),
      // Para sugerir clientes al armar una venta. Si todavía no se corrió
      // clientes.sql, simplemente no hay sugerencias.
      sb.from("clientes").select("id,nombre,telefono,direccion,identidad"),
      // Costo y descuento del proveedor: tabla privada, sólo para admins.
      Admin.leerCostos()
    ]);
    catalogo = prod.error ? [] : Admin.unirCostos(prod.data || [], costos);
    zonas = zon.error ? [] : (zon.data || []);
    registro = cli.error ? [] : (cli.data || []);
    if (prod.error) console.error("No se pudo leer el catálogo:", prod.error.message);
  };

  const cargar = async () => {
    const [ped] = await Promise.all([
      sb.from("pedidos").select("*").eq("estado", "entregada").order("creado_at", { ascending: false }),
      cargarApoyo()
    ]);

    if (ped.error) {
      document.getElementById("fin-tabla-body").innerHTML =
        `<tr><td colspan="7" class="muted">No se pudieron cargar las ventas: ${ped.error.message}</td></tr>`;
      return;
    }
    ventas = ped.data || [];
    await cargarCostos();
    pintar();
  };

  /* Por cada venta, cuánto se cobró en producto y cuánto costó. El envío no
     entra: no es mercadería, se cobra para cubrir la entrega. */
  let costoPorVenta = {};

  const cargarCostos = async () => {
    costoPorVenta = {};
    const ids = ventas.map(v => v.id);
    if (!ids.length) return;

    // "*" para no fallar si todavía no existe pedido_items.descuento_costo.
    const { data, error } = await sb.from("pedido_items")
      .select("*").in("pedido_id", ids);

    if (error) { costosListos = false; return; }
    // Si falta la columna costo (no se corrió costos.sql) se sigue sin utilidades.
    costosListos = !(data || []).length || "costo" in data[0];

    (data || []).forEach(i => {
      const r = costoPorVenta[i.pedido_id] || (costoPorVenta[i.pedido_id] = { venta: 0, costo: 0, real: 0 });
      const costo = Number(i.costo || 0) * Number(i.cantidad);
      r.venta += Number(i.precio) * Number(i.cantidad);
      r.costo += costo;
      r.real += costo * (1 - Number(i.descuento_costo || 0) / 100);
    });
  };

  let costosListos = true;

  /* Lo que de verdad costó una venta: el costo de lista de sus productos
     menos el descuento del proveedor de cada uno. Las ventas viejas tenían
     un solo descuento para toda la venta (pedidos.descuento_costo); se sigue
     aplicando para que su utilidad no cambie. */
  const costoLista = (v) => ((costoPorVenta[v.id] || {}).costo || 0);
  const costoReal = (v) => ((costoPorVenta[v.id] || {}).real || 0) * (1 - Number(v.descuento_costo || 0) / 100);

  /* ---------- Lista y resumen ---------- */
  const filtradas = () => {
    const [desde, hasta] = rango();
    const q = vista.buscar.trim().toLowerCase();
    return ventas.filter(v => {
      const f = new Date(v.creado_at);
      if (desde && (f < desde || f >= hasta)) return false;
      if (vista.origen && (v.origen || "tienda") !== vista.origen) return false;
      if (!q) return true;
      return (v.cliente_nombre || "").toLowerCase().includes(q) ||
             String(v.numero).includes(q);
    });
  };

  const pintarResumen = (lista) => {
    const cont = document.getElementById("fin-resumen");
    if (!cont) return;

    const total = lista.reduce((a, v) => a + Number(v.total || 0), 0);
    const envios = lista.reduce((a, v) => a + Number(v.envio || 0), 0);
    const lista_ = lista.reduce((a, v) => a + costoLista(v), 0);
    const costo = lista.reduce((a, v) => a + costoReal(v), 0);
    const ahorro = lista_ - costo;
    const enProducto = lista.reduce((a, v) => a + ((costoPorVenta[v.id] || {}).venta || 0), 0);
    const utilidad = enProducto - costo;
    const margen = enProducto ? Math.round((utilidad / enProducto) * 100) : 0;

    // Sin costos cargados la utilidad sería igual a la venta, que es mentira.
    const hayCostos = costosListos && costo > 0;

    cont.innerHTML = `
      <div class="fin-card fin-card--fuerte">
        <span class="fin-card__label">Utilidad</span>
        <strong class="fin-card__valor">${hayCostos ? fmt(Math.round(utilidad)) : "—"}</strong>
        <span class="fin-card__pie">${hayCostos
          ? `${margen}% de lo vendido · + ${fmt(envios)} de envíos`
          : "Pon el costo de tus productos para verla"}</span>
      </div>
      <div class="fin-card">
        <span class="fin-card__label">Vendido</span>
        <strong class="fin-card__valor">${fmt(total)}</strong>
        <span class="fin-card__pie">${lista.length} venta${lista.length !== 1 ? "s" : ""}</span>
      </div>
      <div class="fin-card">
        <span class="fin-card__label">Te costó</span>
        <strong class="fin-card__valor">${hayCostos ? fmt(Math.round(costo)) : "—"}</strong>
        <span class="fin-card__pie">${hayCostos && ahorro > 0
          ? `ya con ${fmt(Math.round(ahorro))} de descuento`
          : "la mercadería"}</span>
      </div>
      <div class="fin-card">
        <span class="fin-card__label">Promedio por venta</span>
        <strong class="fin-card__valor">${fmt(lista.length ? Math.round(total / lista.length) : 0)}</strong>
        <span class="fin-card__pie">&nbsp;</span>
      </div>`;

    pintarDesglose(lista, hayCostos);
  };

  /* La utilidad repartida en el tiempo: por día cuando el periodo es corto,
     por mes cuando se mira el año entero. */
  const pintarDesglose = (lista, hayCostos) => {
    const cont = document.getElementById("fin-desglose");
    if (!cont) return;

    if (vista.periodo === "hoy" || !lista.length) { cont.innerHTML = ""; return; }

    const porMes = vista.periodo === "anio" || vista.periodo === "todo";
    const grupos = new Map();

    lista.forEach(v => {
      const f = new Date(v.creado_at);
      // Día en hora LOCAL. toISOString() da la fecha UTC, y en Honduras
      // (UTC-6) lo vendido después de las 6 p.m. caía en el día siguiente.
      const dos = (n) => String(n).padStart(2, "0");
      const clave = porMes
        ? `${f.getFullYear()}-${dos(f.getMonth() + 1)}`
        : `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
      const etiqueta = porMes
        ? f.toLocaleDateString("es-HN", { month: "long", year: "numeric" })
        : f.toLocaleDateString("es-HN", { weekday: "short", day: "2-digit", month: "short" });

      const g = grupos.get(clave) || { etiqueta, total: 0, costo: 0, producto: 0, n: 0 };
      g.total += Number(v.total || 0);
      g.costo += costoReal(v);
      g.producto += ((costoPorVenta[v.id] || {}).venta || 0);
      g.n++;
      grupos.set(clave, g);
    });

    const filas = [...grupos.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const tope = Math.max(...filas.map(([, g]) => hayCostos ? (g.producto - g.costo) : g.total), 1);

    cont.innerHTML = `
      <h3 class="fin-desglose__titulo">${hayCostos ? "Utilidad" : "Vendido"} por ${porMes ? "mes" : "día"}</h3>
      <div class="fin-desglose__filas">
        ${filas.map(([, g]) => {
          const valor = Math.round(hayCostos ? (g.producto - g.costo) : g.total);
          const pct = Math.max(2, Math.round((valor / tope) * 100));
          return `
            <div class="fin-barra">
              <span class="fin-barra__dia">${g.etiqueta}</span>
              <span class="fin-barra__pista"><span class="fin-barra__fill" style="width:${pct}%"></span></span>
              <span class="fin-barra__valor">${fmt(valor)}</span>
              <span class="fin-barra__n">${g.n}</span>
            </div>`;
        }).join("")}
      </div>`;
  };

  const PAGOS = {
    efectivo: "Efectivo", transferencia: "Transferencia",
    tarjeta: "Tarjeta", whatsapp: "WhatsApp"
  };

  const pintar = () => {
    const lista = filtradas();
    pintarResumen(lista);

    const body = document.getElementById("fin-tabla-body");
    if (!body) return;

    if (!lista.length) {
      body.innerHTML = `<tr><td colspan="7" class="muted">No hay ventas en este periodo.</td></tr>`;
      return;
    }

    body.innerHTML = lista.map(v => {
      const mostrador = (v.origen || "tienda") === "mostrador";
      return `
        <tr data-id="${v.id}">
          <td data-label="Venta"><strong>#${v.numero}</strong></td>
          <td data-label="Fecha" class="muted">${fechaCorta(v.creado_at)}</td>
          <td data-label="Cliente">
            ${escHTML(v.cliente_nombre)}
            <br><small class="muted">${escHTML(v.cliente_telefono)}</small>
          </td>
          <td data-label="Origen">
            <span class="pd-badge ${mostrador ? "" : "is-ok"}">${mostrador ? "Mostrador" : "Tienda"}</span>
          </td>
          <td data-label="Total"><strong>${fmt(v.total)}</strong></td>
          <td data-label="Pago"><small>${PAGOS[v.metodo_pago] || v.metodo_pago}</small></td>
          <td data-label="" class="acciones">
            <button class="btn btn--ghost btn--sm" data-editar-venta="${v.id}">Editar</button>
          </td>
        </tr>`;
    }).join("");

    body.querySelectorAll("[data-editar-venta]").forEach(b =>
      b.addEventListener("click", () => abrir(b.dataset.editarVenta)));
  };

  /* ---------- Líneas de producto del formulario ---------- */
  const pintarLineas = () => {
    const cont = document.getElementById("v-lineas");
    if (!cont) return;

    if (!lineas.length) {
      cont.innerHTML = `<p class="muted">Sin productos. Pulsa "Elegir productos".</p>`;
      recalcular();
      return;
    }

    // Tres casillas de números seguidas no se distinguen solas.
    const cabecera = `
      <div class="venta-linea venta-linea--cab" aria-hidden="true">
        <span></span><span>Cant.</span><span>Precio</span><span>Costo</span><span>Desc.</span><span></span><span></span>
      </div>`;

    cont.innerHTML = cabecera + lineas.map((l, i) => {
      const p = catalogo.find(x => x.id === l.producto_id);
      const foto = (p && p.imagen_url) || "";
      return `
      <div class="venta-linea" data-i="${i}">
        <span class="venta-linea__prod">
          ${foto ? `<img class="thumb" src="${foto}" alt="">` : `<span class="thumb"></span>`}
          <span class="venta-linea__nombre">${escHTML(l.nombre || "(sin nombre)")}</span>
        </span>
        <input type="number" data-campo="cantidad" min="1" step="1" value="${l.cantidad}" aria-label="Cantidad">
        <input type="number" data-campo="precio" min="0" step="1" value="${l.precio}" aria-label="Precio de venta">
        <input type="number" data-campo="costo" min="0" step="1" value="${l.costo || 0}" aria-label="Costo de compra" class="venta-linea__costo">
        <label class="dto-check venta-linea__dto" title="El proveedor me da descuento en este producto">
          <input type="checkbox" data-dto-linea${l.dto ? " checked" : ""}>
          <span>${l.dto ? `${l.dto}%` : "Desc."}</span>
        </label>
        <span class="venta-linea__sub">${fmt(l.precio * l.cantidad)}</span>
        <button type="button" class="btn-ojo" data-quitar="${i}" title="Quitar" aria-label="Quitar producto">✕</button>
      </div>`;
    }).join("");

    cont.querySelectorAll("[data-campo]").forEach(el => {
      el.addEventListener("change", () => {
        const i = Number(el.closest(".venta-linea").dataset.i);
        const campo = el.dataset.campo;
        if (campo === "cantidad") {
          lineas[i].cantidad = Math.max(1, Number(el.value) || 1);
        } else if (campo === "costo") {
          lineas[i].costo = Math.max(0, Number(el.value) || 0);
        } else {
          lineas[i].precio = Math.max(0, Number(el.value) || 0);
        }
        pintarLineas();
      });
    });

    // La casilla de descuento es la MISMA del producto: cambiarla aquí la
    // cambia en la tabla de Productos y en su menú Editar.
    cont.querySelectorAll("[data-dto-linea]").forEach(c =>
      c.addEventListener("change", async () => {
        const l = lineas[Number(c.closest(".venta-linea").dataset.i)];
        const p = catalogo.find(x => x.id === l.producto_id);
        const pct = !c.checked ? 0
          : (typeof Admin !== "undefined" ? Admin.dtoAlActivar(p) : 5);
        c.disabled = true;
        const ok = typeof Admin !== "undefined" && await Admin.cambiarDtoProducto(l.producto_id, pct);
        if (!ok) { c.checked = !c.checked; c.disabled = false; }
        // Si salió bien, el aviso "admin:dto-producto" vuelve a pintar las líneas.
      }));

    cont.querySelectorAll("[data-quitar]").forEach(b =>
      b.addEventListener("click", () => {
        lineas.splice(Number(b.dataset.quitar), 1);
        pintarLineas();
      }));

    recalcular();
  };

  const completas = () => lineas.filter(l => l.producto_id && l.cantidad > 0);

  const recalcular = () => {
    const l = completas();
    const sub = l.reduce((a, x) => a + x.precio * x.cantidad, 0);
    const lista = l.reduce((a, x) => a + (x.costo || 0) * x.cantidad, 0);
    const envio = Number(document.getElementById("v-envio").value) || 0;

    const costo = l.reduce((a, x) => a + (x.costo || 0) * x.cantidad * (1 - (x.dto || 0) / 100), 0);
    const rebaja = lista - costo;

    document.getElementById("v-subtotal").textContent = fmt(sub);
    document.getElementById("v-envio-txt").textContent = fmt(envio);
    document.getElementById("v-total").textContent = fmt(sub + envio);
    document.getElementById("v-costo").textContent = fmt(lista);
    document.getElementById("v-costo-real").textContent = fmt(Math.round(costo));
    document.getElementById("v-utilidad").textContent = fmt(Math.round(sub - costo));

    document.getElementById("v-dto-fila").hidden = !(rebaja > 0);
    document.getElementById("v-dto-txt").textContent = "− " + fmt(Math.round(rebaja));

    return { sub, envio, total: sub + envio, costo: lista };
  };

  /* ---------- Sugerencias de cliente ----------
     Al escribir el nombre (o el teléfono) aparecen los clientes ya
     registrados. Elegir uno rellena sus datos y enlaza la venta a su ficha,
     para que su historial quede completo. */
  let clienteId = null;

  const cajaSugerencias = () => document.getElementById("v-sugerencias");

  const ocultarSugerencias = () => {
    const c = cajaSugerencias();
    if (c) { c.hidden = true; c.innerHTML = ""; }
  };

  const sugerir = () => {
    const caja = cajaSugerencias();
    if (!caja) return;
    const q = document.getElementById("v-nombre").value.trim().toLowerCase();

    // Con menos de dos letras la lista sería casi el registro entero.
    if (q.length < 2) { ocultarSugerencias(); return; }

    const hits = registro.filter(c =>
      c.nombre.toLowerCase().includes(q) || (c.telefono || "").includes(q)).slice(0, 6);

    if (!hits.length) { ocultarSugerencias(); return; }

    caja.innerHTML = hits.map(c => `
      <button type="button" class="v-sugiere__item" data-cli="${c.id}">
        <span>${escHTML(c.nombre)}</span>
        <small class="muted">${escHTML(c.telefono || "sin teléfono")}</small>
      </button>`).join("");
    caja.hidden = false;

    caja.querySelectorAll("[data-cli]").forEach(b =>
      b.addEventListener("click", () => {
        const c = registro.find(x => x.id === b.dataset.cli);
        if (!c) return;
        clienteId = c.id;
        document.getElementById("v-nombre").value = c.nombre;
        document.getElementById("v-tel").value = c.telefono || "";
        // La dirección solo se propone si el campo está vacío: si ya
        // escribiste otra, manda la que escribiste.
        const dir = document.getElementById("v-dir");
        if (!dir.value.trim()) dir.value = c.direccion || "";
        ocultarSugerencias();
      }));
  };

  /* ---------- Selector de productos ----------
     Una lista con foto, nombre y precio donde se marcan varios de una vez.
     Lo que ya está en la venta aparece marcado: desmarcarlo lo quita. */
  let seleccion = new Set();

  const pickerModal = () => document.getElementById("picker-modal");

  const pintarPicker = () => {
    const q = (document.getElementById("pp-buscar").value || "").trim().toLowerCase();
    const lista = q ? catalogo.filter(p => p.nombre.toLowerCase().includes(q)) : catalogo;
    const cont = document.getElementById("pp-lista");

    cont.innerHTML = lista.length
      ? lista.map(p => `
          <button type="button" class="pp-item${seleccion.has(p.id) ? " is-sel" : ""}" data-pick="${p.id}">
            ${p.imagen_url ? `<img class="thumb" src="${p.imagen_url}" alt="">` : `<span class="thumb"></span>`}
            <span class="pp-item__nombre">${escHTML(p.nombre)}</span>
            <span class="pp-item__precio">${fmt(p.precio)}</span>
            <span class="pp-item__check" aria-hidden="true">✓</span>
          </button>`).join("")
      : `<p class="muted">Ningún producto coincide.</p>`;

    cont.querySelectorAll("[data-pick]").forEach(b =>
      b.addEventListener("click", () => {
        const id = b.dataset.pick;
        if (seleccion.has(id)) seleccion.delete(id); else seleccion.add(id);
        pintarPicker();
      }));

    const n = seleccion.size;
    document.getElementById("pp-conteo").textContent =
      n === 0 ? "Ninguno seleccionado" : (n === 1 ? "1 producto" : `${n} productos`);
  };

  const abrirPicker = () => {
    seleccion = new Set(lineas.filter(l => l.producto_id).map(l => l.producto_id));
    document.getElementById("pp-buscar").value = "";
    pintarPicker();
    pickerModal().classList.add("is-open");
  };

  const cerrarPicker = () => pickerModal().classList.remove("is-open");

  /* Al confirmar: se conservan las líneas que siguen marcadas (con su
     cantidad y su precio ya tocados) y se agregan las nuevas. */
  const aplicarPicker = () => {
    const quedan = lineas.filter(l => l.producto_id && seleccion.has(l.producto_id));
    const yaEstan = new Set(quedan.map(l => l.producto_id));
    const nuevas = [...seleccion].filter(id => !yaEstan.has(id)).map(id => {
      const p = catalogo.find(x => x.id === id);
      // La línea copia el costo de lista y el descuento del proveedor que el
      // producto tiene hoy: cambiarlos después no altera lo ya vendido.
      return { producto_id: id, nombre: p.nombre, precio: Number(p.precio),
               costo: Number(p.costo) || 0, dto: Number(p.descuento_costo) || 0, cantidad: 1 };
    });
    lineas = [...quedan, ...nuevas];
    cerrarPicker();
    pintarLineas();
  };

  /* ---------- Abrir / cerrar el formulario ---------- */

  /* Un pedido que todavía no está entregado no vive en `ventas`, así que
     se pide suelto cuando se abre desde la sección de Pedidos. */
  const traer = async (id) => {
    const { data } = await sb.from("pedidos").select("*").eq("id", id).single();
    return data || null;
  };
  const modal = () => document.getElementById("venta-modal");
  const cerrar = () => modal().classList.remove("is-open");

  const pintarZonas = (elegida) => {
    const sel = document.getElementById("v-zona");
    sel.innerHTML = `<option value="">Entrega en persona</option>` +
      zonas.map(z => `<option value="${z.id}">${z.nombre}</option>`).join("");
    if (elegida) sel.value = elegida;
  };

  const abrir = async (id, estadoNuevo = "entregada") => {
    // Siempre fresco: abierto desde Pedidos puede que nadie lo haya pedido,
    // y en Productos pudo cambiar un costo o un descuento del proveedor.
    await cargarApoyo();

    // Al editar, `id` puede venir de Finanzas (ya está en memoria) o de
    // Pedidos, que trabaja con otra lista.
    const v = id ? (ventas.find(x => x.id === id) || await traer(id)) : null;
    editando = v;

    const titulo = v
      ? `${v.estado === "entregada" ? "Venta" : "Pedido"} #${v.numero}`
      : (estadoNuevo === "nueva" ? "Registrar pedido" : "Registrar venta");
    document.getElementById("venta-modal-title").textContent = titulo;
    document.getElementById("v-estado").value = v ? v.estado : estadoNuevo;
    document.getElementById("v-id").value = v ? v.id : "";
    clienteId = v ? (v.cliente_id || null) : null;
    ocultarSugerencias();
    document.getElementById("v-nombre").value = v ? (v.cliente_nombre || "") : "";
    document.getElementById("v-tel").value = v ? (v.cliente_telefono || "") : "";
    document.getElementById("v-fecha").value = paraInput(v ? v.creado_at : null);
    document.getElementById("v-pago").value = v ? v.metodo_pago : "efectivo";
    document.getElementById("v-envio").value = v ? Number(v.envio || 0) : 0;
    document.getElementById("v-dir").value = v ? (v.cliente_direccion || "") : "";
    document.getElementById("v-nota").value = v ? (v.nota_admin || "") : "";

    pintarZonas(v ? v.zona_id : "");

    // Las líneas de una venta ya existente se traen de la base; una nueva
    // empieza con un renglón vacío listo para elegir.
    if (v) {
      const { data } = await sb.from("pedido_items").select("*").eq("pedido_id", v.id);
      // Una venta vieja guardaba un solo descuento para toda la venta: se
      // pasa a cada producto para no perderlo al guardarla de nuevo.
      const dtoVenta = Number(v.descuento_costo || 0);
      lineas = (data || []).map(i => ({
        producto_id: i.producto_id, nombre: i.nombre,
        precio: Number(i.precio), costo: Number(i.costo) || 0,
        dto: Number(i.descuento_costo) || dtoVenta,
        cantidad: Number(i.cantidad)
      }));
    } else {
      lineas = [];
    }
    pintarLineas();

    const del = document.getElementById("btn-del-venta");
    del.hidden = !v;
    del.onclick = v ? () => eliminar(v.id, v.numero) : null;

    modal().classList.add("is-open");
  };

  /* ---------- Guardar ---------- */
  const guardar = async (e) => {
    e.preventDefault();

    const validas = completas();
    if (!validas.length) { toast("Agrega al menos un producto a la venta."); return; }

    const { sub, envio, total } = recalcular();
    const zonaSel = document.getElementById("v-zona");
    const zonaId = zonaSel.value || null;
    const zonaNombre = zonaId
      ? (zonas.find(z => z.id === zonaId) || {}).nombre
      : "Entrega en persona";

    const fecha = new Date(document.getElementById("v-fecha").value);
    const estado = document.getElementById("v-estado").value;

    // Fecha de entrega: solo la lleva lo que está entregado. Si ya la tenía,
    // se conserva la real; un pedido abierto o cancelado no tiene ninguna.
    const entregadaAt = estado !== "entregada" ? null
      : (editando && editando.estado === "entregada" && editando.entregada_at)
        ? editando.entregada_at
        : fecha.toISOString();

    const datos = {
      cliente_nombre: document.getElementById("v-nombre").value.trim(),
      cliente_telefono: document.getElementById("v-tel").value.trim(),
      cliente_direccion: document.getElementById("v-dir").value.trim() || null,
      metodo_pago: document.getElementById("v-pago").value,
      zona_id: zonaId,
      zona_nombre: zonaNombre,
      subtotal: sub, envio, total,
      estado,
      nota_admin: document.getElementById("v-nota").value.trim() || null,
      // El descuento ahora va en cada producto (pedido_items); el de la
      // venta entera queda en 0.
      descuento_costo: 0,
      creado_at: fecha.toISOString(),
      entregada_at: entregadaAt
    };
    // Si se eligió un cliente del registro, la venta queda enlazada a su
    // ficha. Si no, el disparador de la base crea o encuentra la ficha por
    // el teléfono (ver clientes.sql).
    if (clienteId) datos.cliente_id = clienteId;

    const btn = document.getElementById("btn-save-venta");
    btn.disabled = true;

    let pedidoId = editando ? editando.id : null;

    if (editando) {
      const { error } = await sb.from("pedidos").update(datos).eq("id", editando.id);
      if (error) { btn.disabled = false; toast(aviso(error)); return; }
    } else {
      // Una venta cargada a mano nace ya entregada y marcada como mostrador.
      const { data, error } = await sb.from("pedidos")
        .insert({ ...datos, origen: "mostrador" }).select("id").single();
      if (error) { btn.disabled = false; toast(aviso(error)); return; }
      pedidoId = data.id;
    }

    // Las líneas se reemplazan enteras: es más simple y más fiable que
    // averiguar cuál cambió, y son pocas.
    await sb.from("pedido_items").delete().eq("pedido_id", pedidoId);
    const filas = validas.map(l => ({
      pedido_id: pedidoId, producto_id: l.producto_id, nombre: l.nombre,
      precio: l.precio, costo: l.costo || 0, descuento_costo: l.dto || 0,
      cantidad: l.cantidad, subtotal: l.precio * l.cantidad
    }));
    let { error: errItems } = await sb.from("pedido_items").insert(filas);
    // Sin la columna (falta descuento-producto.sql) se guardan igual los
    // productos, sólo sin el descuento: ya se borraron las líneas viejas.
    let sinDto = false;
    if (errItems && /descuento_costo/i.test(errItems.message)) {
      sinDto = true;
      ({ error: errItems } = await sb.from("pedido_items")
        .insert(filas.map(({ descuento_costo, ...f }) => f)));
    }

    btn.disabled = false;
    if (errItems) { toast("La venta se guardó, pero sus productos no: " + errItems.message); return; }
    const esPedido = datos.estado === "nueva";
    toast(sinDto
      ? "Guardada sin el descuento del proveedor: falta correr descuento-producto.sql en Supabase."
      : editando
        ? (esPedido ? "Pedido actualizado." : "Venta actualizada.")
        : (esPedido ? "Pedido registrado." : "Venta registrada."));
    cerrar();
    await refrescar();
  };

  /* Mensaje claro cuando falta correr el SQL de esta sección. */
  const aviso = (error) => {
    const m = error.message || "";
    if (/descuento_costo/i.test(m))
      return "Falta correr el SQL del descuento del proveedor en Supabase (descuento-proveedor.sql).";
    if (/origen/i.test(m) || /metodo_pago/i.test(m))
      return "Falta correr el SQL de Finanzas en Supabase (finanzas.sql).";
    return "No se pudo guardar: " + m;
  };

  const eliminar = async (id, numero) => {
    const ok = await Confirm.show("Eliminar venta",
      `Se borra la venta #${numero} y sus productos. Esto no se puede deshacer.`,
      "Sí, eliminar");
    if (!ok) return;
    const { error } = await sb.from("pedidos").delete().eq("id", id);
    if (error) { toast("No se pudo eliminar: " + error.message); return; }
    toast("Registro eliminado.");
    cerrar();
    await refrescar();
  };

  /* Un registro cambia de lista según su estado, así que se refrescan las
     dos. Pedidos puede no estar cargado todavía: por eso la comprobación. */
  const refrescar = async () => {
    await cargar();
    if (typeof Clientes !== "undefined" && Clientes.cargar) Clientes.cargar();
    if (typeof AdminPedidos !== "undefined" && AdminPedidos.cargar) AdminPedidos.cargar();
  };

  /* ---------- Arranque ---------- */
  const init = () => {
    const form = document.getElementById("venta-form");
    if (!form) return;

    form.addEventListener("submit", guardar);
    document.getElementById("btn-add-venta").addEventListener("click", () => abrir(null));
    document.getElementById("venta-close").addEventListener("click", cerrar);
    document.getElementById("btn-cancel-venta").addEventListener("click", cerrar);
    document.getElementById("v-envio").addEventListener("input", recalcular);
    // El descuento del proveedor se cambió (aquí, en la tabla o en Editar):
    // se pone al día el catálogo y las líneas abiertas de ese producto.
    document.addEventListener("admin:dto-producto", (e) => {
      const { id, pct } = e.detail;
      const p = catalogo.find(x => String(x.id) === String(id));
      if (p) p.descuento_costo = pct;
      let toca = false;
      lineas.forEach(l => { if (String(l.producto_id) === String(id)) { l.dto = pct; toca = true; } });
      if (toca) pintarLineas();
    });

    const nombre = document.getElementById("v-nombre");
    nombre.addEventListener("input", () => { clienteId = null; sugerir(); });
    nombre.addEventListener("focus", sugerir);
    // Al tocar fuera se cierran; el click en una sugerencia alcanza a correr.
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".v-sugiere")) ocultarSugerencias();
    });
    document.getElementById("v-add-linea").addEventListener("click", abrirPicker);
    document.getElementById("pp-close").addEventListener("click", cerrarPicker);
    document.getElementById("pp-cancel").addEventListener("click", cerrarPicker);
    document.getElementById("pp-ok").addEventListener("click", aplicarPicker);
    document.getElementById("pp-buscar").addEventListener("input", pintarPicker);

    const enlazar = (id, evento, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(evento, () => { fn(el.value); pintar(); });
    };
    enlazar("fin-periodo", "change", v => vista.periodo = v);
    enlazar("fin-origen", "change", v => vista.origen = v);
    enlazar("fin-buscar", "input", v => vista.buscar = v);

    // Igual que en Productos: abiertos en escritorio, plegados en celular.
    const filtrador = document.getElementById("fin-filtrador");
    if (filtrador && window.innerWidth > 900) filtrador.open = true;

    // Se carga al entrar a la pestaña, no al abrir el panel: así no se piden
    // estas consultas si nunca miras Finanzas. Y se recarga cada vez que
    // entras, para que lo que acabas de marcar entregado ya aparezca.
    document.addEventListener("admin:tab", (e) => {
      if (e.detail.tab === "finanzas") cargar();
    });
  };

  return { init, cargar, abrir };
})();

document.addEventListener("DOMContentLoaded", Finanzas.init);
