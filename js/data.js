/* =========================================================================
   data.js  —  Configuración global + catálogo de RESPALDO
   -------------------------------------------------------------------------
   👉 La fuente de verdad del catálogo es SUPABASE (ver store.js). Los cambios
   hechos en el panel admin se guardan en la base de datos y todos los ven al
   instante, sin publicar ni hacer push.

   Los DEFAULT_* de abajo son solo un RESPALDO: si Supabase no responde
   (sin internet, o al abrir el sitio con file://), store.js muestra estos
   datos para que la tienda nunca se vea vacía. Mantenerlos al día es opcional.
   ========================================================================= */

/* Convierte texto en HTML inofensivo. OBLIGATORIO para todo lo que escribe
   un cliente (nombre, teléfono, dirección, notas…) antes de meterlo en un
   innerHTML: si no, alguien podría poner código en su nombre al comprar y
   se ejecutaría en el panel con tu sesión de admin. */
const escHTML = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* Configuración del negocio: punto único de verdad para datos de contacto. */
const CONFIG = {
  marca: "FITCORE HN",
  // Número de WhatsApp en formato internacional SIN signos ni espacios (wa.me).
  whatsapp: "50433644559",
  whatsappVisible: "+504 3364 4559",
  email: "cristopherval04@gmail.com",
  // Cobertura: se envía a todo el país. Las ciudades de abajo son las que
  // tienen página propia y entrega local destacada (ver *.html de ciudad).
  cobertura: "todo Honduras",
  ciudades: ["Talanga", "Tegucigalpa", "San Pedro Sula"],
  moneda: "L.", // Lempira hondureño
  redes: {
    instagram: "https://www.instagram.com/vale4_c?igsh=MWtja2Y2MWRsZHBzYw%3D%3D&utm_source=qr",
    facebook: "https://www.facebook.com/share/18h41AgsuA/?mibextid=wwXIfr",
    tiktok: "https://tiktok.com/"
  }
};

/* Claves de almacenamiento en el navegador (localStorage).
   El catálogo vive en Supabase; acá solo el carrito y los pedidos propios. */
const STORAGE_KEYS = {
  carrito: "fitcore_carrito",
  // Tokens de los pedidos que hizo ESTE navegador, para poder volver a
  // abrirlos si el cliente cierra la pestaña.
  pedidos: "fitcore_pedidos"
};

/* =========================================================================
   PAGOS — Datos para pago por transferencia
   -------------------------------------------------------------------------
   ⚠️ IMPORTANTE: reemplazá las cuentas de abajo por tus datos REALES.
   Esto es lo que el cliente ve cuando elige pagar por transferencia.

   Nota: estos datos son públicos (cualquiera puede verlos en el sitio), lo
   cual es normal para recibir transferencias. Nunca pongas acá tu clave de
   banca en línea ni el número de tu tarjeta.

   Los COSTOS DE ENVÍO no están acá: viven en la tabla `zonas_envio` de
   Supabase y los cambias desde el panel (pestaña "Envíos").
   ========================================================================= */
const PAGOS = {
  // Pon en false si quieres desactivar temporalmente la transferencia.
  transferenciaActiva: true,

  // Sin pasarela de tarjeta (dic-2026): casi nadie la pide y con márgenes de
  // L100-200 la comisión (~4.5%) se come buena parte de la ganancia. Los
  // casos puntuales se cobran con un link de pago enviado a mano por
  // WhatsApp. Mientras sea false, la opción ni se muestra en el checkout;
  // con true aparece y se habilita sola.
  tarjetaActiva: false,

  // Titular de TODAS las cuentas. En Honduras el banco pide el nombre Y el
  // número de identidad del destinatario para completar una transferencia,
  // así que los dos tienen que estar a la vista del cliente.
  titular:   "Cristopher Daniel Valle",
  identidad: "0824200400961",

  // El cliente elige la que le quede más cómoda. Todas aparecen con un
  // botón para copiar el número y evitar errores de tecleo.
  cuentas: [
    {
      banco:   "Banco Atlántida",
      tipo:    "Cuenta de Ahorros",
      numero:  "2020230168",
      titular: "Cristopher Daniel Valle"
    },
    {
      banco:   "Davivienda",
      tipo:    "Cuenta de Ahorros",
      numero:  "1781009838",
      titular: "Cristopher Daniel Valle"
    },
    {
      banco:   "BAC Credomatic",
      tipo:    "Cuenta de Ahorros",
      numero:  "790732490",
      titular: "Cristopher Daniel Valle"
    },
    {
      banco:   "Ficohsa",
      tipo:    "Cuenta de Ahorros",
      numero:  "200017329161",
      titular: "Cristopher Daniel Valle"
    }
    // Para agregar otra, copiá un bloque completo y cambiá los datos.
  ],

  // Cuánto tiempo le decís al cliente que tardás en verificar.
  tiempoVerificacion: "Verificamos tu pago en un máximo de 24 horas hábiles."
};

/* Página HTML dedicada para cada categoría (mejor SEO y enlaces limpios).
   Las categorías nuevas creadas en el panel usan categoria.html?cat=ID. */
const CATEGORIA_PAGES = {
  creatinas:   "creatinas.html",
  proteinas:   "proteinas.html",
  preentrenos: "preentrenos.html"
};

/* Categorías base del negocio. El mosaico del inicio las muestra TODAS, así
   que esta lista ya no filtra nada: existe solo para PROTEGERLAS, porque el
   panel no permite borrarlas. */
const CATEGORIAS_PRINCIPALES = ["creatinas", "proteinas", "preentrenos"];

/* Categorías por defecto. `id` es estable; `nombre` es editable. */
const DEFAULT_CATEGORIAS = [
  { id: "creatinas",   nombre: "Creatinas",   descripcion: "Fuerza explosiva y recuperación muscular." },
  { id: "proteinas",   nombre: "Proteínas",   descripcion: "Construye y repara músculo de calidad." },
  { id: "preentrenos", nombre: "Pre-entrenos", descripcion: "Energía y enfoque para cada sesión." }
];

/* Productos por defecto (semilla). Precios en Lempiras (L.). */
const DEFAULT_PRODUCTOS = [
  {
    id: "p1",
    nombre: "Creatine Monohydrate Nutrex",
    precio: 650,
    precioAnterior: 790,
    categoria: "creatinas",
    descripcion: "Creatina monohidratada pura y micronizada. 300 g · 60 servicios. Fuerza y rendimiento.",
    imagen: "assets/creatina-nutrex.jpg",
    destacado: true
  },
  {
    id: "p2",
    nombre: "Micronized Creatine Optimum Nutrition",
    precio: 780,
    precioAnterior: null,
    categoria: "creatinas",
    descripcion: "La creatina #1 de USA. 100% monohidrato, 5 g por servicio. 300 g · 60 servicios.",
    imagen: "assets/creatina-on.jpg",
    destacado: true
  },
  {
    id: "p3",
    nombre: "Gold Standard 100% Whey",
    precio: 1950,
    precioAnterior: 2200,
    categoria: "proteinas",
    descripcion: "Optimum Nutrition. 24 g de proteína por servicio. Double Rich Chocolate · 5 lb · 74 servicios.",
    imagen: "assets/proteina-on.jpg",
    destacado: false
  },
  {
    id: "p4",
    nombre: "100% Whey Protein Nutrex",
    precio: 1150,
    precioAnterior: null,
    categoria: "proteinas",
    descripcion: "Lean Muscle Shake sabor chocolate. Recuperación y crecimiento. 2 lb · 26 servicios.",
    imagen: "assets/proteina-nutrex.jpg",
    destacado: true
  },
  {
    id: "p5",
    nombre: "Outrage Ultra Stim Pre-Workout",
    precio: 850,
    precioAnterior: 990,
    categoria: "preentrenos",
    descripcion: "Nutrex. Energía intensa, bombeo y enfoque. Sabor Fruit Punch · 30 servicios.",
    imagen: "assets/preentreno-outrage.jpg",
    destacado: true
  }
];

/* Imagen de portada (hero) para cada página de categoría.
   Si una categoría nueva no está aquí, usa HERO_DEFAULT. */
const HERO_POR_CATEGORIA = {
  creatinas:   "assets/gym-creatinas.jpg",
  proteinas:   "assets/gym-proteinas.jpg",
  preentrenos: "assets/supp-generic.jpg"
};
const HERO_DEFAULT = "assets/gym-amb2.jpg";

/* Imagen de PORTADA para la tarjeta de categoría en el inicio (mosaico).
   Permite elegir un producto bien encuadrado, distinto al primero del listado.
   Si no está aquí, se usa la imagen del primer producto de la categoría. */
const PORTADA_CATEGORIA = {
  proteinas: "assets/proteina-nutrex.jpg"
};

/* Imágenes de ambiente reutilizables en distintas secciones. */
const GALERIA = [
  "assets/gym-amb1.jpg",
  "assets/gym-amb2.jpg",
  "assets/gym-amb3.jpg",
  "assets/supp-shake.jpg"
];

/* Producto destacado para el "showcase 3D" junto a los testimonios. */
const SHOWCASE = {
  imagen: "assets/creatina-on.jpg",
  titulo: "Calidad que se siente",
  texto: "Cada producto que enviamos es 100% original y sellado de fábrica."
};

/* Reseñas estáticas (vitrina). En el futuro podrían venir de una BD. */
const TESTIMONIOS = [
  {
    nombre: "Carlos M.",
    ciudad: "Tegucigalpa",
    estrellas: 5,
    texto: "Pedí mi creatina un martes y la tuve el mismo día. Producto original y precios justos. Mi nueva tienda fija."
  },
  {
    nombre: "Andrea R.",
    ciudad: "Talanga",
    estrellas: 5,
    texto: "Excelente atención por WhatsApp, me asesoraron con la proteína ideal para mi objetivo. 100% recomendados."
  },
  {
    nombre: "José L.",
    ciudad: "Tegucigalpa",
    estrellas: 5,
    texto: "El pre-entreno Outrage es brutal, energía pura. Entrega rápida y todo sellado de fábrica."
  },
  {
    nombre: "María F.",
    ciudad: "Talanga",
    estrellas: 5,
    texto: "Compré la Gold Standard y llegó perfecta. Buen precio comparado con otras tiendas. Volveré a comprar."
  }
];
