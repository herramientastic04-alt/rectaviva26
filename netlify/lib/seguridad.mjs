// Seguridad: claves, sesiones firmadas y verificación de cuentas de Google.
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { ErrorApi, db } from './util.mjs';
import { configActual } from './config.mjs';

const DURACION_SESION = 1000 * 60 * 60 * 24 * 7; // 7 días

// La clave para firmar sesiones sale de la variable SESSION_SECRET si existe.
// Si no existe, el aula crea una clave aleatoria, la guarda en la tabla secretos y la reutiliza.
let _secreto = null;
export async function prepararSecreto() {
  if (_secreto) return _secreto;
  const env = process.env.SESSION_SECRET;
  if (env && env.length >= 24) { _secreto = env; return _secreto; }
  const nuevo = randomBytes(32).toString('hex');
  await db().sql`INSERT INTO secretos (clave, valor) VALUES ('sesion', ${nuevo}) ON CONFLICT (clave) DO NOTHING`;
  const [fila] = await db().sql`SELECT valor FROM secretos WHERE clave = 'sesion'`;
  if (!fila || !fila.valor) throw new ErrorApi(500, 'No fue posible preparar la seguridad del aula.');
  _secreto = fila.valor;
  return _secreto;
}

function secreto() {
  if (!_secreto) throw new ErrorApi(500, 'La seguridad del aula no está lista. Intenta de nuevo.');
  return _secreto;
}

export function hashClave(clave) {
  const sal = randomBytes(16);
  const hash = scryptSync(clave, sal, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sal.toString('base64')}$${hash.toString('base64')}`;
}

export function verificarClave(clave, guardado) {
  if (!guardado || !guardado.startsWith('scrypt$')) return false;
  const [, salB64, hashB64] = guardado.split('$');
  const esperado = Buffer.from(hashB64, 'base64');
  const calculado = scryptSync(clave, Buffer.from(salB64, 'base64'), esperado.length, { N: 16384, r: 8, p: 1 });
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function crearSesion(usuario) {
  const carga = { u: usuario.id, r: usuario.rol, n: usuario.nombre, a: Boolean(usuario.es_admin), x: Date.now() + DURACION_SESION };
  const cuerpo = b64url(JSON.stringify(carga));
  const firma = b64url(createHmac('sha256', secreto()).update(cuerpo).digest());
  return `${cuerpo}.${firma}`;
}

export function leerSesion(req) {
  const cab = req.headers.get('authorization') || '';
  const token = cab.startsWith('Bearer ') ? cab.slice(7) : '';
  if (!token || !token.includes('.')) return null;
  const [cuerpo, firma] = token.split('.');
  const esperada = b64url(createHmac('sha256', secreto()).update(cuerpo).digest());
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const carga = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
    if (!carga.x || carga.x < Date.now()) return null;
    return { id: carga.u, rol: carga.r, nombre: carga.n, admin: Boolean(carga.a) };
  } catch {
    return null;
  }
}

export function exigirSesion(req) {
  const s = leerSesion(req);
  if (!s) throw new ErrorApi(401, 'Tu sesión terminó. Ingresa de nuevo.');
  return s;
}

export function exigirDocente(req) {
  const s = exigirSesion(req);
  if (s.rol !== 'docente') throw new ErrorApi(403, 'Esta acción es solo para docentes.');
  return s;
}

export function exigirAdmin(req) {
  const s = exigirDocente(req);
  if (!s.admin) throw new ErrorApi(403, 'Esta acción es solo para el docente administrador.');
  return s;
}

export function usuarioValido(u) {
  return /^[a-z0-9._]{4,30}$/.test(u);
}

export function esCorreoDocente(email) {
  const lista = (process.env.DOCENTE_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(email) && lista.includes(String(email).toLowerCase());
}

// Verifica el token de Google Identity Services contra el servicio oficial de Google.
export async function verificarGoogle(credencial) {
  const cliente = configActual().googleClientId;
  if (!cliente) throw new ErrorApi(400, 'El ingreso con Google no está configurado.');
  if (!credencial || credencial.length > 4096) throw new ErrorApi(400, 'Credencial de Google no válida.');
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credencial)}`);
  if (!r.ok) throw new ErrorApi(401, 'No fue posible verificar la cuenta de Google.');
  const d = await r.json();
  const emisorValido = d.iss === 'accounts.google.com' || d.iss === 'https://accounts.google.com';
  if (d.aud !== cliente || !emisorValido || String(d.email_verified) !== 'true') {
    throw new ErrorApi(401, 'La cuenta de Google no pudo validarse.');
  }
  return { email: String(d.email).toLowerCase(), nombre: d.name || d.email, sub: d.sub };
}

export function codigoAleatorio(digitos = 6) {
  let c = '';
  const bytes = randomBytes(digitos);
  for (let i = 0; i < digitos; i++) c += String(bytes[i] % 10);
  return c;
}

export function claveTemporal() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const b = randomBytes(10);
  let c = '';
  for (let i = 0; i < 10; i++) c += letras[b[i] % letras.length];
  return c;
}

export function hashCodigo(codigo) {
  return createHmac('sha256', secreto()).update(String(codigo)).digest('hex');
}
