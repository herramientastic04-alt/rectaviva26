// Utilidades comunes para las funciones del aula virtual Recta Viva.
import { getDatabase } from '@netlify/database';

let _db = null;
export function db() {
  if (!_db) _db = getDatabase();
  return _db;
}

export class ErrorApi extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

const CABECERAS_PRIVADAS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export function json(datos, estado = 200, extra = {}) {
  return new Response(JSON.stringify(datos), { status: estado, headers: { ...CABECERAS_PRIVADAS, ...extra } });
}

export function error(estado, mensaje) {
  return json({ error: mensaje }, estado);
}

export async function manejar(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ErrorApi) return error(e.estado, e.message);
    console.error('Error interno', e);
    return error(500, 'Ocurrió un error interno. Intenta de nuevo en unos minutos.');
  }
}

// Lee el cuerpo JSON con un límite de tamaño para proteger la función.
export async function leerJson(req, limite = 200000) {
  const texto = await req.text();
  if (texto.length > limite) throw new ErrorApi(413, 'El contenido enviado es demasiado grande.');
  if (!texto) return {};
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErrorApi(400, 'El contenido enviado no es válido.');
  }
}

export function texto(valor, max = 500) {
  return String(valor ?? '').trim().slice(0, max);
}

export function correoValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

export function normalizarCorreo(email) {
  return String(email || '').trim().toLowerCase();
}

// Ajustes con caché en memoria mientras la función permanece activa (60 segundos).
let _ajustes = null;
let _ajustesHora = 0;
export async function ajustes(forzar = false) {
  if (!forzar && _ajustes && Date.now() - _ajustesHora < 60000) return _ajustes;
  const filas = await db().sql`SELECT clave, valor FROM ajustes`;
  _ajustes = Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
  _ajustesHora = Date.now();
  return _ajustes;
}
export function olvidarAjustes() {
  _ajustes = null;
}

export function urlSitio(req) {
  if (process.env.URL_SITIO) return process.env.URL_SITIO.replace(/\/$/, '');
  if (process.env.URL) return process.env.URL.replace(/\/$/, '');
  return new URL(req.url).origin;
}

// Ejecuta una tarea después de responder, si la plataforma lo permite.
export function despues(context, promesa) {
  const segura = promesa.catch((e) => console.error('Tarea en segundo plano', e));
  if (context && typeof context.waitUntil === 'function') context.waitUntil(segura);
  return segura;
}
