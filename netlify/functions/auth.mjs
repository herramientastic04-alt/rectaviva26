// Registro, ingreso con clave o con Google, y recuperación de clave.
import { db, json, manejar, leerJson, texto, correoValido, normalizarCorreo, ajustes, ErrorApi, urlSitio, despues } from '../lib/util.mjs';
import { prepararSecreto, hashClave, verificarClave, crearSesion, esCorreoDocente, verificarGoogle, codigoAleatorio, hashCodigo } from '../lib/seguridad.mjs';
import { cargarConfiguracion, olvidarConfiguracion } from '../lib/config.mjs';
import { enviarCorreo, plantilla } from '../lib/correo.mjs';

function publico(u) {
  return { id: u.id, nombre: u.nombre, email: u.email, usuario: u.usuario, rol: u.rol, grupo: u.grupo, es_admin: Boolean(u.es_admin), cambiar_clave: Boolean(u.cambiar_clave) };
}

function respuestaSesion(u) {
  return json({ token: crearSesion(u), usuario: publico(u) });
}

async function puedeRegistrarse(email, codigo, existente) {
  if (esCorreoDocente(email)) return 'docente';
  if (existente && existente.estado === 'invitado') return existente.rol;
  const a = await ajustes();
  if (a.registro_abierto !== 'si') throw new ErrorApi(403, 'El registro está cerrado. Pide a tu docente que te agregue.');
  if (!codigo || String(codigo).trim().toUpperCase() !== String(a.codigo_clase || '').toUpperCase()) {
    throw new ErrorApi(403, 'El código de la clase no es correcto. Pídelo a tu docente.');
  }
  return 'estudiante';
}

async function ingreso(req) {
  const d = await leerJson(req, 5000);
  // Se puede ingresar con el correo o con el nombre de usuario.
  const email = normalizarCorreo(d.email || d.usuario);
  const clave = String(d.clave || '');
  const conCorreo = email.includes('@');
  if (!email || !clave || (conCorreo && !correoValido(email))) throw new ErrorApi(400, 'Escribe tu correo o usuario y tu clave.');
  const [u] = conCorreo
    ? await db().sql`SELECT * FROM usuarios WHERE email = ${email}`
    : await db().sql`SELECT * FROM usuarios WHERE usuario = ${email}`;
  if (!u || !u.clave_hash) throw new ErrorApi(401, 'Usuario o clave incorrectos. Si te registraste con Google, usa ese botón.');
  if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
    throw new ErrorApi(429, 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.');
  }
  if (!verificarClave(clave, u.clave_hash)) {
    await db().sql`UPDATE usuarios SET intentos = intentos + 1,
      bloqueado_hasta = CASE WHEN intentos + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END WHERE id = ${u.id}`;
    throw new ErrorApi(401, 'Usuario o clave incorrectos.');
  }
  const rol = conCorreo && esCorreoDocente(email) ? 'docente' : u.rol;
  const [act] = await db().sql`UPDATE usuarios SET intentos = 0, bloqueado_hasta = NULL, ultimo_ingreso = NOW(), rol = ${rol}, estado = 'activo'
    WHERE id = ${u.id} RETURNING *`;
  return respuestaSesion(act);
}

async function registro(req) {
  const d = await leerJson(req, 5000);
  const nombre = texto(d.nombre, 80);
  const email = normalizarCorreo(d.email);
  const clave = String(d.clave || '');
  if (nombre.length < 3) throw new ErrorApi(400, 'Escribe tu nombre completo.');
  if (!correoValido(email)) throw new ErrorApi(400, 'El correo no es válido.');
  if (clave.length < 8) throw new ErrorApi(400, 'La clave debe tener al menos 8 caracteres.');
  const [existente] = await db().sql`SELECT * FROM usuarios WHERE email = ${email}`;
  if (existente && existente.estado === 'activo' && existente.clave_hash) {
    throw new ErrorApi(409, 'Ya existe una cuenta con este correo. Ingresa con tu clave.');
  }
  const rol = await puedeRegistrarse(email, d.codigo, existente);
  const hash = hashClave(clave);
  let u;
  if (existente) {
    [u] = await db().sql`UPDATE usuarios SET nombre = ${nombre}, clave_hash = ${hash}, estado = 'activo', rol = ${rol}, ultimo_ingreso = NOW()
      WHERE id = ${existente.id} RETURNING *`;
  } else {
    [u] = await db().sql`INSERT INTO usuarios (nombre, email, rol, estado, clave_hash, ultimo_ingreso)
      VALUES (${nombre}, ${email}, ${rol}, 'activo', ${hash}, NOW()) RETURNING *`;
  }
  return respuestaSesion(u);
}

async function google(req) {
  const d = await leerJson(req, 6000);
  const g = await verificarGoogle(d.credencial);
  const [existente] = await db().sql`SELECT * FROM usuarios WHERE email = ${g.email}`;
  let u;
  if (existente && existente.estado === 'activo') {
    const rol = esCorreoDocente(g.email) ? 'docente' : existente.rol;
    [u] = await db().sql`UPDATE usuarios SET google_sub = COALESCE(google_sub, ${g.sub}), ultimo_ingreso = NOW(), rol = ${rol}
      WHERE id = ${existente.id} RETURNING *`;
  } else {
    const rol = await puedeRegistrarse(g.email, d.codigo, existente);
    if (existente) {
      [u] = await db().sql`UPDATE usuarios SET google_sub = ${g.sub}, estado = 'activo', rol = ${rol}, ultimo_ingreso = NOW()
        WHERE id = ${existente.id} RETURNING *`;
    } else {
      [u] = await db().sql`INSERT INTO usuarios (nombre, email, rol, estado, google_sub, ultimo_ingreso)
        VALUES (${texto(g.nombre, 80)}, ${g.email}, ${rol}, 'activo', ${g.sub}, NOW()) RETURNING *`;
    }
  }
  return respuestaSesion(u);
}

async function recuperar(req, context) {
  const d = await leerJson(req, 2000);
  const email = normalizarCorreo(d.email);
  if (!correoValido(email)) throw new ErrorApi(400, 'Escribe un correo válido.');
  const [u] = await db().sql`SELECT id, nombre, email FROM usuarios WHERE email = ${email} AND estado = 'activo'`;
  if (u) {
    const codigo = codigoAleatorio(6);
    await db().sql`UPDATE usuarios SET recuperar_hash = ${hashCodigo(codigo)}, recuperar_vence = NOW() + INTERVAL '20 minutes' WHERE id = ${u.id}`;
    const html = plantilla({
      sitio: urlSitio(req),
      titulo: 'Código para crear una nueva clave',
      parrafos: [`Hola, ${u.nombre}.`, `Tu código es ${codigo}. Vence en 20 minutos.`, 'Si no solicitaste este cambio, ignora este mensaje.'],
    });
    despues(context, enviarCorreo({ destinatarios: [{ email: u.email, nombre: u.nombre }], asunto: 'Recta Viva: código de recuperación', html }));
  }
  return json({ ok: true, mensaje: 'Si el correo está registrado, recibirás un código en unos minutos.' });
}

async function restablecer(req) {
  const d = await leerJson(req, 3000);
  const email = normalizarCorreo(d.email);
  const clave = String(d.clave || '');
  if (clave.length < 8) throw new ErrorApi(400, 'La clave debe tener al menos 8 caracteres.');
  const [u] = await db().sql`SELECT * FROM usuarios WHERE email = ${email} AND recuperar_vence > NOW()`;
  if (!u || u.recuperar_hash !== hashCodigo(String(d.codigo || '').trim())) throw new ErrorApi(400, 'El código no es válido o ya venció.');
  const [act] = await db().sql`UPDATE usuarios SET clave_hash = ${hashClave(clave)}, recuperar_hash = NULL, recuperar_vence = NULL, cambiar_clave = FALSE,
    intentos = 0, bloqueado_hasta = NULL, ultimo_ingreso = NOW() WHERE id = ${u.id} RETURNING *`;
  return respuestaSesion(act);
}

export default async (req, context) =>
  manejar(async () => {
    await Promise.all([prepararSecreto(), cargarConfiguracion()]);
    if (req.method !== 'POST') throw new ErrorApi(405, 'Método no permitido.');
    const ruta = new URL(req.url).pathname.replace(/\/$/, '').split('/').pop();
    if (ruta === 'ingreso') return ingreso(req);
    if (ruta === 'registro') return registro(req);
    if (ruta === 'google') return google(req);
    if (ruta === 'recuperar') return recuperar(req, context);
    if (ruta === 'restablecer') return restablecer(req);
    throw new ErrorApi(404, 'Ruta no encontrada.');
  });

// Límite estricto por dirección IP para frenar intentos masivos de ingreso.
export const config = {
  path: '/api/auth/*',
  rateLimit: { windowLimit: 15, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
