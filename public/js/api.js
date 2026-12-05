// Comunicación con el servidor de Netlify.
// Cuida la base de datos: guarda en el navegador lo que ya se descargó, no consulta en ciclos
// y solo refresca al volver a la pestaña cuando han pasado al menos 10 minutos.
// Si el servidor no responde (por ejemplo al abrir el aula sin publicarla), activa el modo demostración.
import semilla from './semilla.js';

const DIEZ_MINUTOS = 10 * 60 * 1000;
const CLAVE_TOKEN = 'rv_token';
const CLAVE_USUARIO = 'rv_usuario';
const CLAVE_PUBS = 'rv_publicaciones';
const CLAVE_DEMO = 'rv_demo_v2';

export const estado = {
  demo: false,
  token: leer(CLAVE_TOKEN, null),
  usuario: leer(CLAVE_USUARIO, null),
  config: { googleClientId: '', curso: 'Matemáticas 9.01, Función lineal', registroAbierto: true, correo: false },
  publicaciones: [],
  version: 0,
  yo: null,
  ultimaCargaPubs: 0,
  ultimaCargaYo: 0,
};

function leer(clave, porDefecto) {
  try {
    const v = localStorage.getItem(clave);
    return v ? JSON.parse(v) : porDefecto;
  } catch {
    return porDefecto;
  }
}
function guardar(clave, valor) {
  try {
    if (valor === null || valor === undefined) localStorage.removeItem(clave);
    else localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    /* almacenamiento lleno o bloqueado: el aula sigue funcionando sin caché */
  }
}

export class ErrorAula extends Error {
  constructor(mensaje, codigo) {
    super(mensaje);
    this.codigo = codigo;
  }
}

// ---------- Arranque ----------
export async function iniciar() {
  const cache = leer(CLAVE_PUBS, null);
  if (cache) {
    estado.publicaciones = cache.publicaciones || [];
    estado.version = cache.version || 0;
  }
  try {
    const control = new AbortController();
    const t = setTimeout(() => control.abort(), 7000);
    const r = await fetch('/api/config', { signal: control.signal, headers: { accept: 'application/json' } });
    clearTimeout(t);
    const tipo = r.headers.get('content-type') || '';
    if (!r.ok || !tipo.includes('application/json')) throw new Error('sin servidor');
    estado.config = await r.json();
  } catch {
    activarDemo();
  }
  if (estado.demo && estado.token && !String(estado.token).startsWith('demo:')) cerrarSesion();
}

function activarDemo() {
  estado.demo = true;
  const d = demoDatos();
  estado.config = { googleClientId: '', curso: d.ajustes.nombre_curso, registroAbierto: d.ajustes.registro_abierto === 'si', correo: false };
}

// ---------- Peticiones ----------
export async function pedir(metodo, ruta, cuerpo) {
  if (estado.demo) {
    try {
      return structuredClone(demoApi(metodo, ruta, cuerpo === undefined ? {} : structuredClone(cuerpo)));
    } catch (e) {
      if (e instanceof ErrorAula) throw e;
      throw new ErrorAula(e.message || 'Ocurrió un error en el modo demostración.', 500);
    }
  }
  const cabeceras = { accept: 'application/json' };
  if (cuerpo !== undefined) cabeceras['content-type'] = 'application/json';
  if (estado.token) cabeceras.authorization = `Bearer ${estado.token}`;
  let r;
  try {
    r = await fetch(ruta, { method: metodo, headers: cabeceras, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  } catch {
    throw new ErrorAula('No hay conexión con el aula. Revisa tu internet e intenta de nuevo.', 0);
  }
  return procesar(r);
}

async function procesar(r) {
  let datos = null;
  try {
    datos = await r.json();
  } catch {
    datos = null;
  }
  if (!r.ok) {
    if (r.status === 401 && estado.token) {
      cerrarSesion();
      location.hash = '#/ingresar';
    }
    const msj = r.status === 429
      ? 'Hay muchas solicitudes en este momento. Espera un minuto e intenta de nuevo.'
      : (datos && datos.error) || 'No fue posible completar la acción.';
    throw new ErrorAula(msj, r.status);
  }
  return datos;
}

// ---------- Sesión ----------
export function abrirSesion({ token, usuario }) {
  estado.token = token;
  estado.usuario = usuario;
  estado.yo = null;
  estado.ultimaCargaYo = 0;
  guardar(CLAVE_TOKEN, token);
  guardar(CLAVE_USUARIO, usuario);
}

export function cerrarSesion() {
  estado.token = null;
  estado.usuario = null;
  estado.yo = null;
  guardar(CLAVE_TOKEN, null);
  guardar(CLAVE_USUARIO, null);
}

export const esDocente = () => estado.usuario && estado.usuario.rol === 'docente';

// ---------- Datos con caché ----------
export async function cargarPublicaciones(forzar = false) {
  const ahora = Date.now();
  if (!forzar && estado.publicaciones.length && ahora - estado.ultimaCargaPubs < DIEZ_MINUTOS) return estado.publicaciones;
  const d = await pedir('GET', '/api/publicaciones');
  estado.publicaciones = (d.publicaciones || []).map(normalizarPub);
  estado.version = d.version || 0;
  estado.ultimaCargaPubs = ahora;
  guardar(CLAVE_PUBS, { version: estado.version, publicaciones: estado.publicaciones });
  return estado.publicaciones;
}

function normalizarPub(p) {
  return { ...p, bloques: typeof p.bloques === 'string' ? JSON.parse(p.bloques) : p.bloques || [] };
}

export async function cargarYo(forzar = false) {
  if (!estado.token) return null;
  const ahora = Date.now();
  if (!forzar && estado.yo && ahora - estado.ultimaCargaYo < DIEZ_MINUTOS) return estado.yo;
  const d = await pedir('GET', '/api/yo');
  estado.yo = d;
  estado.ultimaCargaYo = ahora;
  estado.usuario = { ...estado.usuario, ...d.usuario };
  guardar(CLAVE_USUARIO, estado.usuario);
  return d;
}

export function necesitaRefresco() {
  return Date.now() - Math.max(estado.ultimaCargaPubs, 0) >= DIEZ_MINUTOS;
}

// Guarda un resultado y actualiza la copia local sin volver a pedir todo al servidor.
export async function guardarRespuesta(publicacion_id, bloque, puntaje, total, detalle) {
  if (!estado.token || esDocente()) return;
  if (estado.yo) {
    const lista = estado.yo.respuestas;
    const previa = lista.find((r) => r.publicacion_id === publicacion_id && r.bloque === bloque);
    const opcion = detalle && detalle.opcion !== undefined ? String(detalle.opcion) : null;
    if (previa) Object.assign(previa, { puntaje: Math.max(previa.puntaje, puntaje), opcion });
    else lista.push({ publicacion_id, bloque, puntaje, total, opcion });
  }
  try {
    await pedir('POST', '/api/respuestas', { publicacion_id, bloque, puntaje, total, detalle });
  } catch (e) {
    console.warn('No se guardó la respuesta', e);
  }
}

export function respuestaDe(publicacion_id, bloque) {
  if (!estado.yo) return null;
  return estado.yo.respuestas.find((r) => r.publicacion_id === publicacion_id && r.bloque === bloque) || null;
}

export function entregaDe(publicacion_id, bloque) {
  if (!estado.yo) return null;
  return estado.yo.entregas.find((r) => r.publicacion_id === publicacion_id && r.bloque === bloque) || null;
}

// Convierte un archivo a base64 y reduce las fotos grandes de celular para ahorrar datos.
export async function prepararArchivo(archivo) {
  let blob = archivo;
  let tipo = archivo.type || 'application/octet-stream';
  let nombre = archivo.name || 'archivo';
  if (/^image\/(jpeg|png|webp)$/.test(tipo) && archivo.size > 900 * 1024) {
    try {
      const img = await createImageBitmap(archivo);
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
      tipo = 'image/jpeg';
      nombre = nombre.replace(/\.[a-z0-9]+$/i, '') + '.jpg';
    } catch {
      /* si el navegador no puede reducirla se envía como está */
    }
  }
  const limite = estado.demo ? 1.5 * 1024 * 1024 : 5 * 1024 * 1024;
  if (blob.size > limite) {
    throw new ErrorAula(estado.demo ? 'En el modo demostración los archivos deben pesar menos de 1,5 MB.' : 'El archivo supera 5 MB. Reduce su tamaño e intenta de nuevo.');
  }
  const datos = await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.onerror = () => rej(new ErrorAula('No se pudo leer el archivo.'));
    fr.readAsDataURL(blob);
  });
  return { nombre, tipo, datos };
}

// Archivos del docente (imágenes, PDF, audio) para las publicaciones.
export async function subirArchivoDocente(archivo) {
  if (estado.demo) {
    const p = await prepararArchivo(archivo);
    return { url: `data:${p.tipo};base64,${p.datos}`, nombre: p.nombre, tipo: p.tipo };
  }
  if (archivo.size > 5 * 1024 * 1024) throw new ErrorAula('El archivo supera 5 MB. Para videos largos usa un enlace de YouTube.');
  let r;
  try {
    r = await fetch('/api/docente/archivo', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${estado.token}`,
        'content-type': archivo.type || 'application/octet-stream',
        'x-nombre': encodeURIComponent(archivo.name || 'archivo'),
      },
      body: archivo,
    });
  } catch {
    throw new ErrorAula('No hay conexión con el aula.');
  }
  return procesar(r);
}

// Abre el archivo de una entrega (requiere sesión, por eso se descarga con el token).
export async function abrirArchivoEntrega(id) {
  const ventana = window.open('', '_blank');
  try {
    let url;
    if (estado.demo) {
      const e = demoDatos().entregas.find((x) => x.id === id);
      if (!e || !e.archivo_datos) throw new ErrorAula('La entrega no tiene archivo.');
      const bin = atob(e.archivo_datos);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      url = URL.createObjectURL(new Blob([bytes], { type: e.archivo_tipo }));
    } else {
      const r = await fetch(`/api/entregas/${id}/archivo`, { headers: { authorization: `Bearer ${estado.token}` } });
      if (!r.ok) throw new ErrorAula('No se pudo abrir el archivo.');
      url = URL.createObjectURL(await r.blob());
    }
    if (ventana) ventana.location.href = url;
    else location.href = url;
  } catch (e) {
    if (ventana) ventana.close();
    throw e;
  }
}

// =====================================================================
// Modo demostración: imita la API con datos guardados en este navegador.
// =====================================================================
let demoCache = null;

function demoDatos() {
  if (demoCache) return demoCache;
  demoCache = leer(CLAVE_DEMO, null);
  if (!demoCache) {
    const ahora = new Date().toISOString();
    demoCache = {
      sec: { usuarios: 5, publicaciones: semilla.length, respuestas: 0, entregas: 0, comentarios: 1, notificaciones: 1 },
      ajustes: { codigo_clase: 'RECTAVIVA901', registro_abierto: 'si', nombre_curso: 'Matemáticas 9.01, Función lineal' },
      usuarios: [
        { id: 1, nombre: 'Docente de matemáticas', email: 'docente@demo.edu.co', clave: 'rectaviva', rol: 'docente', estado: 'activo', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: ahora },
        { id: 2, nombre: 'Estudiante de prueba', email: 'estudiante@demo.edu.co', clave: 'rectaviva', rol: 'estudiante', estado: 'activo', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: ahora },
        { id: 3, nombre: 'María José Arrieta', email: 'maria@demo.edu.co', clave: 'rectaviva', rol: 'estudiante', estado: 'activo', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: ahora },
        { id: 4, nombre: 'Andrés Felipe Doria', email: 'andres@demo.edu.co', clave: null, rol: 'estudiante', estado: 'invitado', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: null },
        { id: 5, nombre: 'Docente administrador', email: null, usuario: 'docenteadmin', clave: 'recta12345', rol: 'docente', es_admin: true, cambiar_clave: true, estado: 'activo', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: null },
      ],
      publicaciones: semilla.map((p) => ({ ...p, publicada: true, actualizada: ahora })),
      respuestas: [{ usuario_id: 3, publicacion_id: 1, bloque: 'q1', puntaje: 5, total: 6, detalle: null }],
      entregas: [],
      comentarios: [{ id: 1, publicacion_id: 1, usuario_id: 1, texto: 'Bienvenidos a la sesión 1. Cuéntenme aquí qué cambia y qué se mantiene en el cobro del mototaxi.', creado: ahora }],
      notificaciones: [{ id: 1, usuario_id: 2, texto: 'Bienvenido al aula virtual Recta Viva', enlace: '#/inicio', leida: false, creada: ahora }],
    };
    demoGuardar();
  }
  return demoCache;
}

function demoGuardar() {
  try {
    localStorage.setItem(CLAVE_DEMO, JSON.stringify(demoCache));
  } catch {
    throw new ErrorAula('El almacenamiento del navegador está lleno. Elimina algunos archivos de prueba.');
  }
}

export function reiniciarDemo() {
  demoCache = null;
  try {
    localStorage.removeItem(CLAVE_DEMO);
    localStorage.removeItem(CLAVE_PUBS);
  } catch { /* nada */ }
  cerrarSesion();
}

function demoSesion(cuerpoToken, soloDocente) {
  const t = estado.token || '';
  const id = Number(String(t).replace('demo:', ''));
  const u = demoDatos().usuarios.find((x) => x.id === id);
  if (!u) throw new ErrorAula('Tu sesión terminó. Ingresa de nuevo.', 401);
  if (soloDocente && u.rol !== 'docente') throw new ErrorAula('Esta acción es solo para docentes.', 403);
  return u;
}

function demoPublico(u) {
  return { id: u.id, nombre: u.nombre, email: u.email, usuario: u.usuario || null, rol: u.rol, grupo: u.grupo, avisos_correo: u.avisos_correo, es_admin: Boolean(u.es_admin), cambiar_clave: Boolean(u.cambiar_clave) };
}

function demoNotificar(ids, texto, enlace) {
  const d = demoDatos();
  for (const id of ids) {
    d.notificaciones.push({ id: ++d.sec.notificaciones, usuario_id: id, texto, enlace, leida: false, creada: new Date().toISOString() });
  }
}

function demoApi(metodo, ruta, c) {
  const d = demoDatos();
  const url = new URL(ruta, 'https://demo.local');
  const partes = url.pathname.replace(/^\/api\//, '').split('/').filter(Boolean);
  const [a, b, x, y] = partes;
  const ahora = new Date().toISOString();
  const correo = (v) => String(v || '').trim().toLowerCase();
  const ok = (extra = {}) => {
    demoGuardar();
    return { ok: true, ...extra };
  };

  if (a === 'config') return estado.config;
  if (a === 'publicaciones' && metodo === 'GET') {
    const pubs = d.publicaciones.filter((p) => p.publicada).sort((p, q) => p.orden - q.orden || p.id - q.id);
    return { version: Date.now(), publicaciones: pubs };
  }

  if (a === 'auth') {
    if (b === 'ingreso') {
      const id = correo(c.email);
      const u = d.usuarios.find((z) => (id.includes('@') ? z.email === id : z.usuario === id));
      if (!u || !u.clave || u.clave !== c.clave) throw new ErrorAula('Usuario o clave incorrectos.', 401);
      u.ultimo_ingreso = ahora;
      demoGuardar();
      return { token: `demo:${u.id}`, usuario: demoPublico(u) };
    }
    if (b === 'registro') {
      const email = correo(c.email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ErrorAula('Escribe un correo válido.', 400);
      if (String(c.nombre || '').trim().length < 3) throw new ErrorAula('Escribe tu nombre completo.', 400);
      if (String(c.clave || '').length < 8) throw new ErrorAula('La clave debe tener al menos 8 caracteres.', 400);
      let u = d.usuarios.find((z) => z.email === email);
      if (u && u.estado === 'activo') throw new ErrorAula('Ese correo ya tiene cuenta. Usa la opción Ingresar.', 409);
      if (!u) {
        if (d.ajustes.registro_abierto !== 'si') throw new ErrorAula('El registro está cerrado. Pide a tu docente que te agregue.', 403);
        if (String(c.codigo || '').trim().toUpperCase() !== d.ajustes.codigo_clase) throw new ErrorAula('El código de la clase no es correcto. Pídelo a tu docente.', 403);
        u = { id: ++d.sec.usuarios, email, rol: 'estudiante', grupo: '9.01', avisos_correo: true, creado: ahora };
        d.usuarios.push(u);
      }
      Object.assign(u, { nombre: String(c.nombre).trim(), clave: c.clave, estado: 'activo', ultimo_ingreso: ahora });
      demoGuardar();
      return { token: `demo:${u.id}`, usuario: demoPublico(u) };
    }
    if (b === 'google') throw new ErrorAula('El ingreso con Google se activa al publicar el aula en Netlify.', 400);
    if (b === 'recuperar') return { ok: true, mensaje: 'En el modo demostración el código de recuperación es 123456.' };
    if (b === 'restablecer') {
      const u = d.usuarios.find((z) => z.email === correo(c.email));
      if (!u || String(c.codigo).trim() !== '123456') throw new ErrorAula('El código no es válido o ya venció.', 400);
      if (String(c.clave || '').length < 8) throw new ErrorAula('La clave debe tener al menos 8 caracteres.', 400);
      Object.assign(u, { clave: c.clave, estado: 'activo' });
      demoGuardar();
      return { token: `demo:${u.id}`, usuario: demoPublico(u) };
    }
  }

  const u = demoSesion();
  if (a === 'yo') {
    return {
      usuario: demoPublico(u),
      respuestas: d.respuestas.filter((r) => r.usuario_id === u.id).map((r) => ({ ...r, opcion: r.detalle && r.detalle.opcion !== undefined ? String(r.detalle.opcion) : null })),
      entregas: d.entregas.filter((e) => e.usuario_id === u.id).map(({ archivo_datos, ...resto }) => resto),
      notificaciones: d.notificaciones.filter((n) => n.usuario_id === u.id).sort((p, q) => q.id - p.id).slice(0, 25),
    };
  }
  if (a === 'notificaciones') {
    d.notificaciones.forEach((n) => { if (n.usuario_id === u.id) n.leida = true; });
    return ok();
  }
  if (a === 'respuestas') {
    const previa = d.respuestas.find((r) => r.usuario_id === u.id && r.publicacion_id === c.publicacion_id && r.bloque === c.bloque);
    if (previa) Object.assign(previa, { puntaje: Math.max(previa.puntaje, c.puntaje), total: c.total, detalle: c.detalle || null });
    else d.respuestas.push({ usuario_id: u.id, publicacion_id: c.publicacion_id, bloque: c.bloque, puntaje: c.puntaje, total: c.total, detalle: c.detalle || null });
    return ok();
  }
  if (a === 'entregas' && metodo === 'POST') {
    if (!String(c.texto || '').trim() && !(c.archivo && c.archivo.datos)) throw new ErrorAula('Escribe una respuesta o adjunta un archivo.', 400);
    let e = d.entregas.find((z) => z.usuario_id === u.id && z.publicacion_id === c.publicacion_id && z.bloque === c.bloque);
    if (!e) {
      e = { id: ++d.sec.entregas, usuario_id: u.id, publicacion_id: c.publicacion_id, bloque: c.bloque };
      d.entregas.push(e);
    }
    Object.assign(e, { texto: c.texto || '', creada: ahora, revisada: null });
    if (c.archivo && c.archivo.datos) Object.assign(e, { archivo_nombre: c.archivo.nombre, archivo_tipo: c.archivo.tipo, archivo_datos: c.archivo.datos });
    const pub = d.publicaciones.find((p) => p.id === c.publicacion_id);
    demoNotificar(d.usuarios.filter((z) => z.rol === 'docente').map((z) => z.id), `${u.nombre} envió una entrega en ${pub ? pub.titulo : 'una sesión'}.`, '#/docente/entregas');
    return ok({ id: e.id });
  }
  if (a === 'comentarios') {
    if (metodo === 'GET') {
      const p = Number(url.searchParams.get('p'));
      const lista = d.comentarios.filter((z) => z.publicacion_id === p).sort((p1, q1) => q1.id - p1.id).slice(0, 60).map((z) => {
        const autor = d.usuarios.find((w) => w.id === z.usuario_id) || { nombre: 'Usuario retirado', rol: 'estudiante' };
        return { ...z, nombre: autor.nombre, rol: autor.rol };
      });
      return { comentarios: lista };
    }
    if (metodo === 'POST') {
      const texto = String(c.texto || '').trim();
      if (texto.length < 2) throw new ErrorAula('Escribe tu comentario.', 400);
      const nuevo = { id: ++d.sec.comentarios, publicacion_id: c.publicacion_id, usuario_id: u.id, texto: texto.slice(0, 800), creado: ahora };
      d.comentarios.push(nuevo);
      if (u.rol !== 'docente') demoNotificar(d.usuarios.filter((z) => z.rol === 'docente').map((z) => z.id), `${u.nombre} comentó en una publicación.`, `#/p/${c.publicacion_id}`);
      return ok({ id: nuevo.id, creado: ahora });
    }
    if (metodo === 'DELETE') {
      d.comentarios = d.comentarios.filter((z) => !(z.id === Number(b) && (u.rol === 'docente' || z.usuario_id === u.id)));
      return ok();
    }
  }
  if (a === 'perfil') {
    if (b === 'clave') {
      if (String(c.nueva || '').length < 8) throw new ErrorAula('La nueva clave debe tener al menos 8 caracteres.', 400);
      if (u.clave && u.clave !== c.actual) throw new ErrorAula('La clave actual no es correcta.', 400);
      u.clave = c.nueva;
      u.cambiar_clave = false;
      return ok();
    }
    if (String(c.nombre || '').trim().length < 3) throw new ErrorAula('Escribe tu nombre completo.', 400);
    u.nombre = String(c.nombre).trim();
    u.avisos_correo = Boolean(c.avisos_correo);
    return ok();
  }


  if (a === 'admin' && b === 'integraciones') {
    const yo = demoSesion(null, true);
    if (!yo.es_admin) throw new ErrorAula('Esta acción es solo para el docente administrador.', 403);
    d.integraciones ??= { google_client_id: '', proveedor: 'brevo', clave_guardada: false, correo_remitente: '', nombre_remitente: 'Recta Viva, I.E. Palmasoriana' };
    if (metodo === 'GET') return { ...d.integraciones, correo_activo: false, desde_entorno: {} };
    if (metodo === 'PUT') {
      Object.assign(d.integraciones, { google_client_id: c.google_client_id || '', correo_remitente: c.correo_remitente || '', nombre_remitente: c.nombre_remitente || 'Recta Viva, I.E. Palmasoriana', proveedor: c.proveedor || 'brevo' });
      if (c.quitar_clave) d.integraciones.clave_guardada = false;
      else if (c.clave_api) d.integraciones.clave_guardada = true;
      return ok({ correo_activo: false });
    }
    throw new ErrorAula('En el modo demostración no se envían correos. Funciona al publicar el aula en Netlify.', 400);
  }
  if (a === 'admin' && b === 'usuarios') {
    const yo = demoSesion(null, true);
    if (!yo.es_admin) throw new ErrorAula('Esta acción es solo para el docente administrador.', 403);
    const admins = () => d.usuarios.filter((z) => z.es_admin).length;
    if (metodo === 'GET') {
      return { docentes: d.usuarios.filter((z) => z.rol === 'docente').map(({ clave, ...r }) => ({ ...r, es_admin: Boolean(r.es_admin), cambiar_clave: Boolean(r.cambiar_clave) }))
        .sort((p, q) => Number(q.es_admin) - Number(p.es_admin) || p.nombre.localeCompare(q.nombre)) };
    }
    if (metodo === 'POST' && !x) {
      const nombre = String(c.nombre || '').trim();
      const email = correo(c.email) || null;
      const usuario = String(c.usuario || '').trim().toLowerCase() || null;
      if (nombre.length < 3) throw new ErrorAula('Escribe el nombre completo.', 400);
      if (!email && !usuario) throw new ErrorAula('Escribe un correo, un nombre de usuario o ambos.', 400);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ErrorAula('El correo no es válido.', 400);
      if (usuario && !/^[a-z0-9._]{4,30}$/.test(usuario)) throw new ErrorAula('El usuario debe tener entre 4 y 30 letras minúsculas, números, puntos o guiones bajos, sin espacios.', 400);
      let clave = String(c.clave || '');
      const generada = !clave;
      if (generada) clave = 'Recta' + Math.floor(10000 + Math.random() * 89999);
      if (clave.length < 8) throw new ErrorAula('La clave debe tener al menos 8 caracteres.', 400);
      if (d.usuarios.some((z) => (email && z.email === email) || (usuario && z.usuario === usuario))) throw new ErrorAula('Ya existe una cuenta con ese correo o ese usuario.', 409);
      const rol = c.rol === 'docente' ? 'docente' : 'estudiante';
      const nuevo = { id: ++d.sec.usuarios, nombre, email, usuario, clave, rol, es_admin: rol === 'docente' && Boolean(c.es_admin), cambiar_clave: true, estado: 'activo', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: null };
      d.usuarios.push(nuevo);
      return ok({ id: nuevo.id, clave, generada, enviado: false });
    }
    const obj = d.usuarios.find((z) => z.id === Number(x));
    if (!obj) throw new ErrorAula('El usuario no existe.', 404);
    if (metodo === 'POST' && y === 'clave') {
      const temporal = 'Recta' + Math.floor(10000 + Math.random() * 89999);
      Object.assign(obj, { clave: temporal, estado: 'activo', cambiar_clave: true });
      return ok({ temporal });
    }
    if (metodo === 'PUT') {
      const esAdmin = Boolean(c.es_admin);
      if (obj.rol !== 'docente' && esAdmin) throw new ErrorAula('Solo un docente puede ser administrador.', 400);
      if (obj.id === yo.id && !esAdmin) throw new ErrorAula('No puedes quitarte a ti mismo el permiso de administrador.', 400);
      if (obj.es_admin && !esAdmin && admins() <= 1) throw new ErrorAula('Debe quedar al menos un administrador.', 400);
      obj.es_admin = esAdmin;
      return ok();
    }
    if (metodo === 'DELETE') {
      if (obj.id === yo.id) throw new ErrorAula('No puedes eliminar tu propia cuenta.', 400);
      if (obj.es_admin && admins() <= 1) throw new ErrorAula('Debe quedar al menos un administrador.', 400);
      d.usuarios = d.usuarios.filter((z) => z.id !== obj.id);
      return ok();
    }
  }

  if (a === 'docente') {
    demoSesion(null, true);
    if (b === 'resumen') {
      const agrupadas = {};
      for (const r of d.respuestas) {
        const k = `${r.usuario_id}_${r.publicacion_id}`;
        agrupadas[k] ??= { usuario_id: r.usuario_id, publicacion_id: r.publicacion_id, puntaje: 0, total: 0, hechos: 0 };
        agrupadas[k].puntaje += r.puntaje;
        agrupadas[k].total += r.total;
        agrupadas[k].hechos += 1;
      }
      const encuestas = {};
      for (const r of d.respuestas) {
        if (!r.detalle || r.detalle.opcion === undefined) continue;
        const k = `${r.publicacion_id}_${r.bloque}_${r.detalle.opcion}`;
        encuestas[k] ??= { publicacion_id: r.publicacion_id, bloque: r.bloque, opcion: String(r.detalle.opcion), n: 0 };
        encuestas[k].n += 1;
      }
      return {
        estudiantes: d.usuarios.filter((z) => z.rol === 'estudiante').sort((p, q) => p.nombre.localeCompare(q.nombre))
          .map(({ clave, ...resto }) => resto),
        respuestas: Object.values(agrupadas),
        entregas: d.entregas.map(({ archivo_datos, ...e }) => ({
          ...e,
          estudiante: (d.usuarios.find((z) => z.id === e.usuario_id) || {}).nombre || 'Estudiante retirado',
          titulo: (d.publicaciones.find((p) => p.id === e.publicacion_id) || {}).titulo || 'Sesión eliminada',
        })).sort((p, q) => (p.revisada ? 1 : 0) - (q.revisada ? 1 : 0) || q.id - p.id),
        publicaciones: [...d.publicaciones].sort((p, q) => p.orden - q.orden || p.id - q.id),
        ajustes: d.ajustes,
        encuestas: Object.values(encuestas),
        correo: false,
      };
    }
    if (b === 'publicaciones') {
      if (metodo === 'DELETE') {
        d.publicaciones = d.publicaciones.filter((p) => p.id !== Number(x));
        return ok();
      }
      if (String(c.titulo || '').trim().length < 3) throw new ErrorAula('La publicación necesita un título.', 400);
      const datos = {
        titulo: c.titulo.trim(), sesion: c.sesion || '', resumen: c.resumen || '', portada: c.portada || '',
        color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#1d5842', publicada: c.publicada !== false,
        bloques: Array.isArray(c.bloques) ? c.bloques : [], actualizada: ahora,
      };
      let pub;
      if (metodo === 'POST') {
        pub = { id: ++d.sec.publicaciones, orden: Math.max(0, ...d.publicaciones.map((p) => p.orden)) + 1, ...datos };
        d.publicaciones.push(pub);
      } else {
        pub = d.publicaciones.find((p) => p.id === Number(x));
        if (!pub) throw new ErrorAula('La publicación no existe.', 404);
        Object.assign(pub, datos);
      }
      let avisados = 0;
      if (datos.publicada && c.notificar) {
        const est = d.usuarios.filter((z) => z.rol === 'estudiante');
        demoNotificar(est.map((z) => z.id), `Nueva publicación: ${pub.titulo}`, `#/p/${pub.id}`);
        avisados = est.filter((z) => z.estado === 'activo').length;
      }
      return ok({ id: pub.id, avisados });
    }
    if (b === 'orden') {
      (c.ids || []).forEach((id, i) => {
        const p = d.publicaciones.find((z) => z.id === id);
        if (p) p.orden = i + 1;
      });
      return ok();
    }
    if (b === 'estudiantes') {
      if (metodo === 'DELETE') {
        d.usuarios = d.usuarios.filter((z) => !(z.id === Number(x) && z.rol === 'estudiante'));
        return ok();
      }
      if (y === 'clave') {
        const est = d.usuarios.find((z) => z.id === Number(x));
        if (!est) throw new ErrorAula('El estudiante no existe.', 404);
        const temporal = 'Recta' + Math.floor(10000 + Math.random() * 89999);
        Object.assign(est, { clave: temporal, estado: 'activo', cambiar_clave: true });
        return ok({ temporal });
      }
      let agregados = 0;
      let repetidos = 0;
      for (const e of c.lista || []) {
        const email = correo(e.email);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || String(e.nombre || '').trim().length < 3) continue;
        if (d.usuarios.some((z) => z.email === email)) { repetidos++; continue; }
        d.usuarios.push({ id: ++d.sec.usuarios, nombre: e.nombre.trim(), email, clave: null, rol: 'estudiante', estado: 'invitado', grupo: '9.01', avisos_correo: true, creado: ahora, ultimo_ingreso: null });
        agregados++;
      }
      if (!agregados && !repetidos) throw new ErrorAula('No hay estudiantes válidos. Usa una línea por estudiante con nombre y correo.', 400);
      return ok({ agregados, repetidos, invitados: 0 });
    }
    if (b === 'entregas') {
      const e = d.entregas.find((z) => z.id === Number(x));
      if (!e) throw new ErrorAula('La entrega no existe.', 404);
      Object.assign(e, { retro: c.retro || '', valoracion: c.valoracion || '', revisada: ahora });
      const pub = d.publicaciones.find((p) => p.id === e.publicacion_id);
      demoNotificar([e.usuario_id], `Tu docente revisó tu entrega en ${pub ? pub.titulo : 'una sesión'}.`, `#/p/${e.publicacion_id}`);
      return ok();
    }
    if (b === 'ajustes') {
      const codigo = String(c.codigo_clase || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (codigo.length < 5) throw new ErrorAula('El código de la clase debe tener al menos 5 letras o números.', 400);
      d.ajustes = { codigo_clase: codigo, registro_abierto: c.registro_abierto ? 'si' : 'no', nombre_curso: c.nombre_curso || 'Matemáticas 9.01' };
      estado.config.curso = d.ajustes.nombre_curso;
      estado.config.registroAbierto = Boolean(c.registro_abierto);
      return ok();
    }
    if (b === 'aviso') {
      if (String(c.asunto || '').trim().length < 3 || String(c.mensaje || '').trim().length < 3) throw new ErrorAula('Escribe el asunto y el mensaje del aviso.', 400);
      const est = d.usuarios.filter((z) => z.rol === 'estudiante');
      demoNotificar(est.map((z) => z.id), `Aviso: ${c.asunto}`, '#/inicio');
      return ok({ avisados: 0 });
    }
  }
  throw new ErrorAula('Ruta no disponible en el modo demostración.', 404);
}
