// API privada del aula virtual: estudiantes, docente, entregas, comentarios y notificaciones.
import { getStore } from '@netlify/blobs';
import { purgeCache } from '@netlify/functions';
import { randomBytes } from 'node:crypto';
import { db, json, error, manejar, leerJson, texto, correoValido, normalizarCorreo, ajustes, olvidarAjustes, ErrorApi, urlSitio, despues } from '../lib/util.mjs';
import { prepararSecreto, exigirSesion, exigirDocente, exigirAdmin, usuarioValido, hashClave, verificarClave, claveTemporal } from '../lib/seguridad.mjs';
import { cargarConfiguracion, olvidarConfiguracion } from '../lib/config.mjs';
import { enviarCorreo, plantilla, correoActivo } from '../lib/correo.mjs';

const MAX_ARCHIVO = 5 * 1024 * 1024; // 5 MB, por debajo del límite de 6 MB de las funciones
const TIPOS_PERMITIDOS = /^(image\/(png|jpeg|gif|webp|svg\+xml)|application\/pdf|video\/mp4|audio\/(mpeg|mp4|ogg))$/;

async function purgar(etiquetas) {
  try {
    await purgeCache({ tags: etiquetas });
  } catch (e) {
    console.error('No se pudo purgar la caché', e);
  }
}

function idNum(v) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n <= 0) throw new ErrorApi(400, 'Identificador no válido.');
  return n;
}

// ---------- Estudiante y docente ----------
async function yo(req) {
  const s = exigirSesion(req);
  const [u] = await db().sql`SELECT id, nombre, email, usuario, rol, grupo, avisos_correo, es_admin, cambiar_clave FROM usuarios WHERE id = ${s.id}`;
  if (!u) throw new ErrorApi(401, 'Tu cuenta ya no existe. Habla con tu docente.');
  const [respuestas, entregas, notificaciones] = await Promise.all([
    db().sql`SELECT publicacion_id, bloque, puntaje::float AS puntaje, total::float AS total, detalle->>'opcion' AS opcion FROM respuestas WHERE usuario_id = ${s.id}`,
    db().sql`SELECT id, publicacion_id, bloque, texto, archivo_nombre, retro, valoracion, creada, revisada
      FROM entregas WHERE usuario_id = ${s.id} ORDER BY creada DESC LIMIT 100`,
    db().sql`SELECT id, texto, enlace, leida, creada FROM notificaciones WHERE usuario_id = ${s.id} ORDER BY creada DESC LIMIT 25`,
  ]);
  return json({ usuario: u, respuestas, entregas, notificaciones });
}

async function marcarLeidas(req) {
  const s = exigirSesion(req);
  await db().sql`UPDATE notificaciones SET leida = TRUE WHERE usuario_id = ${s.id} AND leida = FALSE`;
  return json({ ok: true });
}

async function guardarRespuesta(req) {
  const s = exigirSesion(req);
  const d = await leerJson(req, 20000);
  const pub = idNum(d.publicacion_id);
  const bloque = texto(d.bloque, 40);
  const total = Math.max(0, Math.min(1000, Number(d.total) || 0));
  const puntaje = Math.max(0, Math.min(total, Number(d.puntaje) || 0));
  const detalle = d.detalle ? JSON.stringify(d.detalle).slice(0, 15000) : null;
  if (!bloque) throw new ErrorApi(400, 'Falta el bloque.');
  await db().sql`INSERT INTO respuestas (usuario_id, publicacion_id, bloque, puntaje, total, detalle)
    VALUES (${s.id}, ${pub}, ${bloque}, ${puntaje}, ${total}, ${detalle}::jsonb)
    ON CONFLICT (usuario_id, publicacion_id, bloque)
    DO UPDATE SET puntaje = GREATEST(respuestas.puntaje, EXCLUDED.puntaje), total = EXCLUDED.total,
      detalle = EXCLUDED.detalle, actualizada = NOW()`;
  return json({ ok: true });
}

async function guardarEntrega(req, context) {
  const s = exigirSesion(req);
  const d = await leerJson(req, 7 * 1024 * 1024);
  const pub = idNum(d.publicacion_id);
  const bloque = texto(d.bloque, 40);
  const contenido = texto(d.texto, 5000);
  let clave = null;
  let nombre = null;
  let tipo = null;
  if (d.archivo && d.archivo.datos) {
    tipo = String(d.archivo.tipo || '');
    if (!TIPOS_PERMITIDOS.test(tipo)) throw new ErrorApi(400, 'Solo se permiten imágenes, PDF, audio o video corto.');
    const datos = Buffer.from(String(d.archivo.datos), 'base64');
    if (datos.length > MAX_ARCHIVO) throw new ErrorApi(413, 'El archivo supera 5 MB. Reduce su tamaño e intenta de nuevo.');
    nombre = texto(d.archivo.nombre, 100) || 'archivo';
    clave = `e${s.id}_${pub}_${randomBytes(6).toString('hex')}`;
    await getStore({ name: 'entregas', consistency: 'strong' }).set(clave, datos, { metadata: { tipo, nombre } });
  }
  if (!contenido && !clave) throw new ErrorApi(400, 'Escribe una respuesta o adjunta un archivo.');
  const [prev] = await db().sql`SELECT archivo_clave FROM entregas WHERE usuario_id = ${s.id} AND publicacion_id = ${pub} AND bloque = ${bloque}`;
  const [e] = await db().sql`INSERT INTO entregas (usuario_id, publicacion_id, bloque, texto, archivo_clave, archivo_nombre, archivo_tipo)
    VALUES (${s.id}, ${pub}, ${bloque}, ${contenido}, ${clave}, ${nombre}, ${tipo})
    ON CONFLICT (usuario_id, publicacion_id, bloque) DO UPDATE SET texto = EXCLUDED.texto,
      archivo_clave = COALESCE(EXCLUDED.archivo_clave, entregas.archivo_clave),
      archivo_nombre = COALESCE(EXCLUDED.archivo_nombre, entregas.archivo_nombre),
      archivo_tipo = COALESCE(EXCLUDED.archivo_tipo, entregas.archivo_tipo),
      creada = NOW(), revisada = NULL
    RETURNING id`;
  if (clave && prev && prev.archivo_clave) {
    despues(context, getStore({ name: 'entregas', consistency: 'strong' }).delete(prev.archivo_clave));
  }
  // Aviso al docente dentro del aula y por correo.
  const [pubFila] = await db().sql`SELECT titulo FROM publicaciones WHERE id = ${pub}`;
  const docentes = await db().sql`SELECT id, nombre, email, avisos_correo FROM usuarios WHERE rol = 'docente'`;
  const aviso = `${s.nombre} envió una entrega en ${pubFila ? pubFila.titulo : 'una publicación'}.`;
  if (docentes.length) {
    const ids = docentes.map((x) => x.id);
    await db().sql`INSERT INTO notificaciones (usuario_id, texto, enlace)
      SELECT value::int, ${aviso}, ${'#/docente/entregas'} FROM json_array_elements_text(${JSON.stringify(ids)}::json)`;
    const html = plantilla({
      sitio: urlSitio(req),
      titulo: 'Nueva entrega de un estudiante',
      parrafos: [aviso, 'Puedes revisarla y escribir una retroalimentación desde el panel docente.'],
      boton: { texto: 'Revisar entregas', url: `${urlSitio(req)}/#/docente/entregas` },
    });
    despues(context, enviarCorreo({ destinatarios: docentes.filter((x) => x.avisos_correo), asunto: 'Recta Viva: nueva entrega', html }));
  }
  return json({ ok: true, id: e.id });
}

async function archivoEntrega(req, id) {
  const s = exigirSesion(req);
  const [e] = await db().sql`SELECT usuario_id, archivo_clave, archivo_nombre, archivo_tipo FROM entregas WHERE id = ${id}`;
  if (!e || !e.archivo_clave) throw new ErrorApi(404, 'La entrega no tiene archivo.');
  if (s.rol !== 'docente' && s.id !== e.usuario_id) throw new ErrorApi(403, 'No tienes permiso para ver este archivo.');
  const datos = await getStore({ name: 'entregas', consistency: 'strong' }).get(e.archivo_clave, { type: 'arrayBuffer' });
  if (!datos) throw new ErrorApi(404, 'El archivo no existe.');
  return new Response(datos, {
    status: 200,
    headers: {
      'Content-Type': e.archivo_tipo || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${(e.archivo_nombre || 'entrega').replace(/[^\w.]/g, '_')}"`,
      'Cache-Control': 'private, max-age=3600',
    },
  });
}

async function listarComentarios(req) {
  exigirSesion(req);
  const pub = idNum(new URL(req.url).searchParams.get('p'));
  const filas = await db().sql`SELECT c.id, c.texto, c.creado, c.usuario_id, u.nombre, u.rol FROM comentarios c
    JOIN usuarios u ON u.id = c.usuario_id WHERE c.publicacion_id = ${pub} ORDER BY c.creado DESC LIMIT 60`;
  return json({ comentarios: filas });
}

async function crearComentario(req, context) {
  const s = exigirSesion(req);
  const d = await leerJson(req, 4000);
  const pub = idNum(d.publicacion_id);
  const contenido = texto(d.texto, 800);
  if (contenido.length < 2) throw new ErrorApi(400, 'Escribe tu comentario.');
  const [reciente] = await db().sql`SELECT COUNT(*)::int AS n FROM comentarios WHERE usuario_id = ${s.id} AND creado > NOW() - INTERVAL '1 minute'`;
  if (reciente.n >= 4) throw new ErrorApi(429, 'Espera un momento antes de comentar otra vez.');
  const [c] = await db().sql`INSERT INTO comentarios (publicacion_id, usuario_id, texto) VALUES (${pub}, ${s.id}, ${contenido}) RETURNING id, creado`;
  if (s.rol !== 'docente') {
    const docentes = await db().sql`SELECT id FROM usuarios WHERE rol = 'docente'`;
    if (docentes.length) {
      await db().sql`INSERT INTO notificaciones (usuario_id, texto, enlace)
        SELECT value::int, ${`${s.nombre} comentó en una publicación.`}, ${`#/p/${pub}`} FROM json_array_elements_text(${JSON.stringify(docentes.map((x) => x.id))}::json)`;
    }
  }
  return json({ ok: true, id: c.id, creado: c.creado });
}

async function borrarComentario(req, id) {
  const s = exigirSesion(req);
  if (s.rol === 'docente') await db().sql`DELETE FROM comentarios WHERE id = ${id}`;
  else await db().sql`DELETE FROM comentarios WHERE id = ${id} AND usuario_id = ${s.id}`;
  return json({ ok: true });
}

async function cambiarClave(req) {
  const s = exigirSesion(req);
  const d = await leerJson(req, 3000);
  const nueva = String(d.nueva || '');
  if (nueva.length < 8) throw new ErrorApi(400, 'La nueva clave debe tener al menos 8 caracteres.');
  const [u] = await db().sql`SELECT clave_hash FROM usuarios WHERE id = ${s.id}`;
  if (u.clave_hash && !verificarClave(String(d.actual || ''), u.clave_hash)) throw new ErrorApi(400, 'La clave actual no es correcta.');
  await db().sql`UPDATE usuarios SET clave_hash = ${hashClave(nueva)}, cambiar_clave = FALSE WHERE id = ${s.id}`;
  return json({ ok: true });
}

async function actualizarPerfil(req) {
  const s = exigirSesion(req);
  const d = await leerJson(req, 2000);
  const nombre = texto(d.nombre, 80);
  if (nombre.length < 3) throw new ErrorApi(400, 'Escribe tu nombre completo.');
  await db().sql`UPDATE usuarios SET nombre = ${nombre}, avisos_correo = ${Boolean(d.avisos_correo)} WHERE id = ${s.id}`;
  return json({ ok: true });
}

// ---------- Docente ----------
function validarPublicacion(d) {
  const titulo = texto(d.titulo, 140);
  if (titulo.length < 3) throw new ErrorApi(400, 'La publicación necesita un título.');
  const bloques = Array.isArray(d.bloques) ? d.bloques.slice(0, 60) : [];
  const serial = JSON.stringify(bloques);
  if (serial.length > 180000) throw new ErrorApi(413, 'La publicación es demasiado extensa. Divídela en dos.');
  return {
    titulo,
    sesion: texto(d.sesion, 60),
    resumen: texto(d.resumen, 400),
    portada: texto(d.portada, 300),
    color: /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#1d5842',
    publicada: d.publicada !== false,
    bloques: serial,
  };
}

async function avisarPublicacion(req, context, pub) {
  const estudiantes = await db().sql`SELECT id, nombre, email, avisos_correo, estado FROM usuarios WHERE rol = 'estudiante'`;
  if (!estudiantes.length) return 0;
  const mensaje = `Nueva publicación: ${pub.titulo}`;
  await db().sql`INSERT INTO notificaciones (usuario_id, texto, enlace)
    SELECT value::int, ${mensaje}, ${`#/p/${pub.id}`} FROM json_array_elements_text(${JSON.stringify(estudiantes.map((x) => x.id))}::json)`;
  const sitio = urlSitio(req);
  const html = plantilla({
    sitio,
    titulo: pub.titulo,
    parrafos: [
      'Tu docente publicó una nueva actividad en el aula virtual Recta Viva.',
      pub.resumen || 'Ingresa para ver los videos, los ejercicios interactivos y los retos.',
    ],
    boton: { texto: 'Abrir la actividad', url: `${sitio}/#/p/${pub.id}` },
  });
  const destinatarios = estudiantes.filter((x) => x.avisos_correo && x.estado === 'activo');
  despues(context, enviarCorreo({ destinatarios, asunto: `Recta Viva: ${pub.titulo}`, html }));
  return destinatarios.length;
}

async function resumenDocente(req) {
  exigirDocente(req);
  const [estudiantes, respuestas, entregas, pubs, aj, encuestas] = await Promise.all([
    db().sql`SELECT id, nombre, email, usuario, estado, grupo, ultimo_ingreso, creado FROM usuarios WHERE rol = 'estudiante' ORDER BY nombre`,
    db().sql`SELECT usuario_id, publicacion_id, SUM(puntaje)::float AS puntaje, SUM(total)::float AS total, COUNT(*)::int AS hechos
      FROM respuestas GROUP BY usuario_id, publicacion_id`,
    db().sql`SELECT e.id, e.usuario_id, e.publicacion_id, e.bloque, e.texto, e.archivo_nombre, e.retro, e.valoracion, e.creada, e.revisada,
      u.nombre AS estudiante, p.titulo FROM entregas e JOIN usuarios u ON u.id = e.usuario_id JOIN publicaciones p ON p.id = e.publicacion_id
      ORDER BY (e.revisada IS NULL) DESC, e.creada DESC LIMIT 300`,
    db().sql`SELECT id, titulo, sesion, resumen, portada, color, orden, bloques, publicada, actualizada FROM publicaciones ORDER BY orden, id`,
    ajustes(true),
    db().sql`SELECT publicacion_id, bloque, detalle->>'opcion' AS opcion, COUNT(*)::int AS n FROM respuestas
      WHERE detalle->>'opcion' IS NOT NULL GROUP BY publicacion_id, bloque, detalle->>'opcion'`,
  ]);
  return json({ estudiantes, respuestas, entregas, publicaciones: pubs, ajustes: aj, encuestas, correo: correoActivo() });
}

async function crearPublicacion(req, context) {
  const s = exigirDocente(req);
  const d = await leerJson(req);
  const p = validarPublicacion(d);
  const [{ siguiente }] = await db().sql`SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM publicaciones`;
  const [pub] = await db().sql`INSERT INTO publicaciones (titulo, sesion, resumen, portada, color, orden, bloques, publicada, autor_id)
    VALUES (${p.titulo}, ${p.sesion}, ${p.resumen}, ${p.portada}, ${p.color}, ${siguiente}, ${p.bloques}::jsonb, ${p.publicada}, ${s.id})
    RETURNING id, titulo, resumen`;
  await purgar(['publicaciones']);
  const avisados = p.publicada && d.notificar ? await avisarPublicacion(req, context, pub) : 0;
  return json({ ok: true, id: pub.id, avisados });
}

async function editarPublicacion(req, context, id) {
  exigirDocente(req);
  const d = await leerJson(req);
  const p = validarPublicacion(d);
  const [pub] = await db().sql`UPDATE publicaciones SET titulo = ${p.titulo}, sesion = ${p.sesion}, resumen = ${p.resumen},
    portada = ${p.portada}, color = ${p.color}, bloques = ${p.bloques}::jsonb, publicada = ${p.publicada}, actualizada = NOW()
    WHERE id = ${id} RETURNING id, titulo, resumen`;
  if (!pub) throw new ErrorApi(404, 'La publicación no existe.');
  await purgar(['publicaciones']);
  const avisados = p.publicada && d.notificar ? await avisarPublicacion(req, context, pub) : 0;
  return json({ ok: true, id: pub.id, avisados });
}

async function eliminarPublicacion(req, id) {
  exigirDocente(req);
  await db().sql`DELETE FROM publicaciones WHERE id = ${id}`;
  await purgar(['publicaciones']);
  return json({ ok: true });
}

async function ordenar(req) {
  exigirDocente(req);
  const d = await leerJson(req, 10000);
  const ids = (Array.isArray(d.ids) ? d.ids : []).map(idNum).slice(0, 200);
  const pares = ids.map((id, i) => ({ id, pos: i + 1 }));
  await db().sql`UPDATE publicaciones AS p SET orden = v.pos, actualizada = NOW()
    FROM json_to_recordset(${JSON.stringify(pares)}::json) AS v(id int, pos int) WHERE p.id = v.id`;
  await purgar(['publicaciones']);
  return json({ ok: true });
}

async function subirArchivo(req) {
  exigirDocente(req);
  const tipo = (req.headers.get('content-type') || '').split(';')[0].trim();
  if (!TIPOS_PERMITIDOS.test(tipo)) throw new ErrorApi(400, 'Tipo de archivo no permitido. Usa imágenes, PDF, audio o video MP4.');
  const datos = new Uint8Array(await req.arrayBuffer());
  if (datos.length > MAX_ARCHIVO) throw new ErrorApi(413, 'El archivo supera 5 MB. Para videos largos usa un enlace de YouTube.');
  const nombre = texto(decodeURIComponent(req.headers.get('x-nombre') || 'archivo'), 100);
  const ext = (nombre.match(/\.([a-z0-9]{2,5})$/i) || ['', 'bin'])[1].toLowerCase();
  const clave = `a${Date.now().toString(36)}${randomBytes(5).toString('hex')}.${ext}`;
  await getStore({ name: 'archivos', consistency: 'strong' }).set(clave, datos, { metadata: { tipo, nombre } });
  return json({ ok: true, clave, url: `/api/archivo/${clave}`, nombre, tipo });
}

async function agregarEstudiantes(req, context) {
  exigirDocente(req);
  const d = await leerJson(req, 60000);
  const lista = (Array.isArray(d.lista) ? d.lista : []).slice(0, 200);
  const validos = [];
  for (const x of lista) {
    const email = normalizarCorreo(x.email);
    const nombre = texto(x.nombre, 80);
    if (correoValido(email) && nombre.length >= 3) validos.push({ email, nombre });
  }
  if (!validos.length) throw new ErrorApi(400, 'No hay estudiantes válidos. Usa una línea por estudiante con nombre y correo.');
  const nuevos = await db().sql`INSERT INTO usuarios (nombre, email, rol, estado)
    SELECT t.nombre, t.email, 'estudiante', 'invitado' FROM json_to_recordset(${JSON.stringify(validos)}::json) AS t(nombre text, email text)
    ON CONFLICT (email) DO NOTHING RETURNING id, nombre, email`;
  let invitados = 0;
  if (d.invitar && nuevos.length) {
    const a = await ajustes();
    const sitio = urlSitio(req);
    const html = plantilla({
      sitio,
      titulo: 'Te invitamos al aula virtual Recta Viva',
      parrafos: [
        'Tu docente de matemáticas te agregó al aula virtual de la función lineal del grado noveno.',
        'Para entrar usa este mismo correo, con el botón de Google o creando una clave en la opción Crear cuenta.',
        `Si te piden el código de la clase, es ${a.codigo_clase}.`,
      ],
      boton: { texto: 'Entrar al aula', url: `${sitio}/#/ingresar` },
    });
    despues(context, enviarCorreo({ destinatarios: nuevos.map((n) => ({ email: n.email, nombre: n.nombre })), asunto: 'Invitación al aula virtual Recta Viva', html }));
    invitados = nuevos.length;
  }
  return json({ ok: true, agregados: nuevos.length, repetidos: validos.length - nuevos.length, invitados });
}

async function eliminarEstudiante(req, id) {
  exigirDocente(req);
  await db().sql`DELETE FROM usuarios WHERE id = ${id} AND rol = 'estudiante'`;
  return json({ ok: true });
}

async function restablecerEstudiante(req, context, id) {
  exigirDocente(req);
  const temporal = claveTemporal();
  const [u] = await db().sql`UPDATE usuarios SET clave_hash = ${hashClave(temporal)}, estado = 'activo', intentos = 0, bloqueado_hasta = NULL, cambiar_clave = TRUE
    WHERE id = ${id} AND rol = 'estudiante' RETURNING nombre, email`;
  if (!u) throw new ErrorApi(404, 'El estudiante no existe.');
  const html = plantilla({
    sitio: urlSitio(req),
    titulo: 'Tu clave fue restablecida',
    parrafos: [`Hola, ${u.nombre}.`, `Tu clave temporal es ${temporal}.`, 'Cámbiala en la opción Mi perfil después de ingresar.'],
    boton: { texto: 'Ingresar', url: `${urlSitio(req)}/#/ingresar` },
  });
  despues(context, enviarCorreo({ destinatarios: [{ email: u.email, nombre: u.nombre }], asunto: 'Recta Viva: clave temporal', html }));
  return json({ ok: true, temporal });
}

async function retroalimentar(req, context, id) {
  exigirDocente(req);
  const d = await leerJson(req, 6000);
  const retro = texto(d.retro, 2000);
  const valoracion = texto(d.valoracion, 40);
  const [e] = await db().sql`UPDATE entregas SET retro = ${retro}, valoracion = ${valoracion}, revisada = NOW() WHERE id = ${id}
    RETURNING usuario_id, publicacion_id`;
  if (!e) throw new ErrorApi(404, 'La entrega no existe.');
  const [u] = await db().sql`SELECT nombre, email, avisos_correo FROM usuarios WHERE id = ${e.usuario_id}`;
  const [p] = await db().sql`SELECT titulo FROM publicaciones WHERE id = ${e.publicacion_id}`;
  const mensaje = `Tu docente revisó tu entrega en ${p ? p.titulo : 'una actividad'}.`;
  await db().sql`INSERT INTO notificaciones (usuario_id, texto, enlace) VALUES (${e.usuario_id}, ${mensaje}, ${`#/p/${e.publicacion_id}`})`;
  if (u && u.avisos_correo) {
    const html = plantilla({
      sitio: urlSitio(req),
      titulo: 'Tienes una retroalimentación nueva',
      parrafos: [mensaje, valoracion ? `Valoración: ${valoracion}.` : '', retro],
      boton: { texto: 'Ver la actividad', url: `${urlSitio(req)}/#/p/${e.publicacion_id}` },
    });
    despues(context, enviarCorreo({ destinatarios: [{ email: u.email, nombre: u.nombre }], asunto: 'Recta Viva: retroalimentación', html }));
  }
  return json({ ok: true });
}

async function guardarAjustes(req) {
  exigirDocente(req);
  const d = await leerJson(req, 3000);
  const codigo = texto(d.codigo_clase, 30).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (codigo.length < 5) throw new ErrorApi(400, 'El código de la clase debe tener al menos 5 letras o números.');
  const pares = [
    ['codigo_clase', codigo],
    ['registro_abierto', d.registro_abierto ? 'si' : 'no'],
    ['nombre_curso', texto(d.nombre_curso, 80) || 'Matemáticas 9.01'],
  ];
  for (const [k, v] of pares) {
    await db().sql`INSERT INTO ajustes (clave, valor) VALUES (${k}, ${v}) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`;
  }
  olvidarAjustes();
  await purgar(['config']);
  return json({ ok: true });
}

async function enviarAviso(req, context) {
  exigirDocente(req);
  const d = await leerJson(req, 6000);
  const asunto = texto(d.asunto, 120);
  const mensaje = texto(d.mensaje, 3000);
  if (asunto.length < 3 || mensaje.length < 3) throw new ErrorApi(400, 'Escribe el asunto y el mensaje del aviso.');
  const estudiantes = await db().sql`SELECT id, nombre, email, avisos_correo, estado FROM usuarios WHERE rol = 'estudiante'`;
  if (estudiantes.length) {
    await db().sql`INSERT INTO notificaciones (usuario_id, texto, enlace)
      SELECT value::int, ${`Aviso: ${asunto}`}, ${'#/inicio'} FROM json_array_elements_text(${JSON.stringify(estudiantes.map((x) => x.id))}::json)`;
  }
  const html = plantilla({ sitio: urlSitio(req), titulo: asunto, parrafos: mensaje.split(/\n+/) });
  const dest = estudiantes.filter((x) => x.avisos_correo && x.estado === 'activo');
  despues(context, enviarCorreo({ destinatarios: dest, asunto: `Recta Viva: ${asunto}`, html }));
  return json({ ok: true, avisados: dest.length });
}


// ---------- Docente administrador ----------
// Se confirma en la base de datos que siga siendo administrador, por si otro administrador le quitó el permiso.
async function confirmarAdmin(req) {
  const s = exigirAdmin(req);
  const [u] = await db().sql`SELECT es_admin FROM usuarios WHERE id = ${s.id}`;
  if (!u || !u.es_admin) throw new ErrorApi(403, 'Esta acción es solo para el docente administrador.');
  return s;
}

async function listarUsuariosAdmin(req) {
  await confirmarAdmin(req);
  const docentes = await db().sql`SELECT id, nombre, email, usuario, es_admin, estado, cambiar_clave, ultimo_ingreso, creado
    FROM usuarios WHERE rol = 'docente' ORDER BY es_admin DESC, nombre`;
  return json({ docentes });
}

async function crearUsuarioAdmin(req, context) {
  await confirmarAdmin(req);
  const d = await leerJson(req, 5000);
  const nombre = texto(d.nombre, 80);
  const rol = d.rol === 'docente' ? 'docente' : 'estudiante';
  const email = normalizarCorreo(d.email) || null;
  const usuario = String(d.usuario || '').trim().toLowerCase() || null;
  if (nombre.length < 3) throw new ErrorApi(400, 'Escribe el nombre completo.');
  if (!email && !usuario) throw new ErrorApi(400, 'Escribe un correo, un nombre de usuario o ambos.');
  if (email && !correoValido(email)) throw new ErrorApi(400, 'El correo no es válido.');
  if (usuario && !usuarioValido(usuario)) throw new ErrorApi(400, 'El usuario debe tener entre 4 y 30 letras minúsculas, números, puntos o guiones bajos, sin espacios.');
  let clave = String(d.clave || '');
  const generada = !clave;
  if (generada) clave = claveTemporal();
  if (clave.length < 8) throw new ErrorApi(400, 'La clave debe tener al menos 8 caracteres.');
  const [repetido] = await db().sql`SELECT id FROM usuarios WHERE (${email}::text IS NOT NULL AND email = ${email}) OR (${usuario}::text IS NOT NULL AND usuario = ${usuario})`;
  if (repetido) throw new ErrorApi(409, 'Ya existe una cuenta con ese correo o ese usuario.');
  const esAdmin = rol === 'docente' && Boolean(d.es_admin);
  const [u] = await db().sql`INSERT INTO usuarios (nombre, email, usuario, rol, estado, es_admin, cambiar_clave, clave_hash)
    VALUES (${nombre}, ${email}, ${usuario}, ${rol}, 'activo', ${esAdmin}, TRUE, ${hashClave(clave)}) RETURNING id`;
  let enviado = false;
  if (d.enviar && email && correoActivo()) {
    const sitio = urlSitio(req);
    const html = plantilla({
      sitio,
      titulo: 'Tu cuenta en el aula virtual Recta Viva',
      parrafos: [
        `Hola, ${nombre}.`,
        `Se creó tu cuenta de ${rol === 'docente' ? 'docente' : 'estudiante'} en el aula virtual de la función lineal.`,
        `Ingresa con ${usuario ? `el usuario ${usuario} o ` : ''}el correo ${email} y la clave ${clave}.`,
        'Por seguridad, cambia la clave en la opción Mi perfil después de ingresar.',
      ],
      boton: { texto: 'Entrar al aula', url: `${sitio}/#/ingresar` },
    });
    despues(context, enviarCorreo({ destinatarios: [{ email, nombre }], asunto: 'Recta Viva: datos de ingreso', html }));
    enviado = true;
  }
  return json({ ok: true, id: u.id, clave, generada, enviado }, 201);
}

async function cuantosAdmin() {
  const [f] = await db().sql`SELECT COUNT(*)::int AS n FROM usuarios WHERE es_admin = TRUE`;
  return f.n;
}

async function editarUsuarioAdmin(req, id) {
  const s = await confirmarAdmin(req);
  const d = await leerJson(req, 2000);
  const esAdmin = Boolean(d.es_admin);
  const [u] = await db().sql`SELECT id, rol, es_admin FROM usuarios WHERE id = ${id}`;
  if (!u) throw new ErrorApi(404, 'El usuario no existe.');
  if (u.rol !== 'docente' && esAdmin) throw new ErrorApi(400, 'Solo un docente puede ser administrador.');
  if (u.es_admin && !esAdmin && (await cuantosAdmin()) <= 1) throw new ErrorApi(400, 'Debe quedar al menos un administrador.');
  if (id === s.id && !esAdmin) throw new ErrorApi(400, 'No puedes quitarte a ti mismo el permiso de administrador.');
  await db().sql`UPDATE usuarios SET es_admin = ${esAdmin} WHERE id = ${id}`;
  return json({ ok: true });
}

async function eliminarUsuarioAdmin(req, id) {
  const s = await confirmarAdmin(req);
  if (id === s.id) throw new ErrorApi(400, 'No puedes eliminar tu propia cuenta.');
  const [u] = await db().sql`SELECT es_admin FROM usuarios WHERE id = ${id}`;
  if (!u) throw new ErrorApi(404, 'El usuario no existe.');
  if (u.es_admin && (await cuantosAdmin()) <= 1) throw new ErrorApi(400, 'Debe quedar al menos un administrador.');
  await db().sql`DELETE FROM usuarios WHERE id = ${id}`;
  return json({ ok: true });
}

async function claveUsuarioAdmin(req, context, id) {
  await confirmarAdmin(req);
  const temporal = claveTemporal();
  const [u] = await db().sql`UPDATE usuarios SET clave_hash = ${hashClave(temporal)}, estado = 'activo', intentos = 0, bloqueado_hasta = NULL, cambiar_clave = TRUE
    WHERE id = ${id} RETURNING nombre, email`;
  if (!u) throw new ErrorApi(404, 'El usuario no existe.');
  if (u.email) {
    const html = plantilla({
      sitio: urlSitio(req),
      titulo: 'Tu clave fue restablecida',
      parrafos: [`Hola, ${u.nombre}.`, `Tu clave temporal es ${temporal}.`, 'Cámbiala en la opción Mi perfil después de ingresar.'],
      boton: { texto: 'Ingresar', url: `${urlSitio(req)}/#/ingresar` },
    });
    despues(context, enviarCorreo({ destinatarios: [{ email: u.email, nombre: u.nombre }], asunto: 'Recta Viva: clave temporal', html }));
  }
  return json({ ok: true, temporal });
}

// Conexiones opcionales: ingreso con Google y correo. Las claves de API nunca se devuelven al navegador.
async function verIntegraciones(req) {
  await confirmarAdmin(req);
  const c = await cargarConfiguracion(true);
  return json({
    google_client_id: c.googleClientId,
    proveedor: c.brevo ? 'brevo' : c.resend ? 'resend' : 'brevo',
    clave_guardada: Boolean(c.brevo || c.resend),
    correo_remitente: c.remitente,
    nombre_remitente: c.nombreRemitente,
    correo_activo: correoActivo(),
    desde_entorno: c.desdeEntorno,
  });
}

async function guardarIntegraciones(req) {
  await confirmarAdmin(req);
  const d = await leerJson(req, 5000);
  const google = texto(d.google_client_id, 200);
  if (google && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(google)) {
    throw new ErrorApi(400, 'El ID de cliente de Google debe terminar en .apps.googleusercontent.com');
  }
  const remitente = normalizarCorreo(d.correo_remitente);
  if (remitente && !correoValido(remitente)) throw new ErrorApi(400, 'El correo remitente no es válido.');
  const pares = [
    ['google_client_id', google],
    ['correo_remitente', remitente],
    ['nombre_remitente', texto(d.nombre_remitente, 80) || 'Recta Viva, I.E. Palmasoriana'],
  ];
  for (const [k, v] of pares) {
    await db().sql`INSERT INTO ajustes (clave, valor) VALUES (${k}, ${v}) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`;
  }
  const claveApi = texto(d.clave_api, 300);
  if (d.quitar_clave) {
    await db().sql`DELETE FROM secretos WHERE clave IN ('brevo_api_key', 'resend_api_key')`;
  } else if (claveApi) {
    const nombre = d.proveedor === 'resend' ? 'resend_api_key' : 'brevo_api_key';
    await db().sql`DELETE FROM secretos WHERE clave IN ('brevo_api_key', 'resend_api_key')`;
    await db().sql`INSERT INTO secretos (clave, valor) VALUES (${nombre}, ${claveApi})`;
  }
  olvidarAjustes();
  olvidarConfiguracion();
  await cargarConfiguracion(true);
  await purgar(['config']);
  return json({ ok: true, correo_activo: correoActivo() });
}

async function probarCorreo(req) {
  await confirmarAdmin(req);
  const d = await leerJson(req, 2000);
  const destino = normalizarCorreo(d.email);
  if (!correoValido(destino)) throw new ErrorApi(400, 'Escribe un correo válido para la prueba.');
  await cargarConfiguracion(true);
  if (!correoActivo()) throw new ErrorApi(400, 'Primero guarda el proveedor, la clave de API y el correo remitente.');
  const html = plantilla({
    sitio: urlSitio(req),
    titulo: 'Prueba de correo',
    parrafos: ['Si lees este mensaje, el aula virtual Recta Viva ya puede enviar avisos por correo.'],
  });
  const r = await enviarCorreo({ destinatarios: [{ email: destino, nombre: destino }], asunto: 'Recta Viva: prueba de correo', html });
  if (!r.enviados) throw new ErrorApi(502, 'El proveedor de correo rechazó el envío. Revisa la clave de API y que el correo remitente esté verificado en el proveedor.');
  return json({ ok: true });
}

// ---------- Enrutador ----------
export default async (req, context) =>
  manejar(async () => {
    await Promise.all([prepararSecreto(), cargarConfiguracion()]);
    const url = new URL(req.url);
    const partes = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '').split('/');
    const [a, b, c] = partes;
    const m = req.method;

    if (a === 'yo' && m === 'GET') return yo(req);
    if (a === 'notificaciones' && b === 'leidas' && m === 'POST') return marcarLeidas(req);
    if (a === 'respuestas' && m === 'POST') return guardarRespuesta(req);
    if (a === 'entregas' && !b && m === 'POST') return guardarEntrega(req, context);
    if (a === 'entregas' && b && c === 'archivo' && m === 'GET') return archivoEntrega(req, idNum(b));
    if (a === 'comentarios' && !b && m === 'GET') return listarComentarios(req);
    if (a === 'comentarios' && !b && m === 'POST') return crearComentario(req, context);
    if (a === 'comentarios' && b && m === 'DELETE') return borrarComentario(req, idNum(b));
    if (a === 'perfil' && b === 'clave' && m === 'POST') return cambiarClave(req);
    if (a === 'perfil' && !b && m === 'POST') return actualizarPerfil(req);

    if (a === 'admin' && b === 'integraciones') {
      if (!c && m === 'GET') return verIntegraciones(req);
      if (!c && m === 'PUT') return guardarIntegraciones(req);
      if (c === 'prueba' && m === 'POST') return probarCorreo(req);
    }
    if (a === 'admin' && b === 'usuarios') {
      if (!c && m === 'GET') return listarUsuariosAdmin(req);
      if (!c && m === 'POST') return crearUsuarioAdmin(req, context);
      if (c && partes[3] === 'clave' && m === 'POST') return claveUsuarioAdmin(req, context, idNum(c));
      if (c && !partes[3] && m === 'PUT') return editarUsuarioAdmin(req, idNum(c));
      if (c && !partes[3] && m === 'DELETE') return eliminarUsuarioAdmin(req, idNum(c));
    }

    if (a === 'docente') {
      if (b === 'resumen' && m === 'GET') return resumenDocente(req);
      if (b === 'publicaciones' && !c && m === 'POST') return crearPublicacion(req, context);
      if (b === 'publicaciones' && c && m === 'PUT') return editarPublicacion(req, context, idNum(c));
      if (b === 'publicaciones' && c && m === 'DELETE') return eliminarPublicacion(req, idNum(c));
      if (b === 'orden' && m === 'POST') return ordenar(req);
      if (b === 'archivo' && m === 'POST') return subirArchivo(req);
      if (b === 'estudiantes' && !c && m === 'POST') return agregarEstudiantes(req, context);
      if (b === 'estudiantes' && c && partes[3] === 'clave' && m === 'POST') return restablecerEstudiante(req, context, idNum(c));
      if (b === 'estudiantes' && c && m === 'DELETE') return eliminarEstudiante(req, idNum(c));
      if (b === 'entregas' && c && m === 'PUT') return retroalimentar(req, context, idNum(c));
      if (b === 'ajustes' && m === 'PUT') return guardarAjustes(req);
      if (b === 'aviso' && m === 'POST') return enviarAviso(req, context);
    }
    return error(404, 'Ruta no encontrada.');
  });

export const config = {
  path: '/api/*',
  excludedPath: ['/api/auth/*', '/api/publicaciones', '/api/config', '/api/archivo/*'],
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
