// Contenido público del aula, servido desde la caché de la red de Netlify.
// La base de datos solo se consulta cuando la caché se purga por un cambio del docente.
import { getStore } from '@netlify/blobs';
import { db, manejar, error, ajustes } from '../lib/util.mjs';
import { correoActivo } from '../lib/correo.mjs';
import { cargarConfiguracion } from '../lib/config.mjs';

const CACHE_RED = 'public, durable, max-age=31536000, stale-while-revalidate=120';

function respuestaCacheada(datos, etiqueta) {
  return new Response(JSON.stringify(datos), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': CACHE_RED,
      'Netlify-Cache-Tag': etiqueta,
    },
  });
}

async function publicaciones() {
  const filas = await db().sql`SELECT id, titulo, sesion, resumen, portada, color, orden, bloques, actualizada
    FROM publicaciones WHERE publicada = TRUE ORDER BY orden ASC, id ASC LIMIT 200`;
  const version = filas.reduce((m, f) => Math.max(m, new Date(f.actualizada).getTime()), 0);
  return respuestaCacheada({ version, publicaciones: filas }, 'publicaciones');
}

async function configuracion() {
  const a = await ajustes(true);
  const conf = await cargarConfiguracion(true);
  return respuestaCacheada(
    {
      googleClientId: conf.googleClientId,
      curso: a.nombre_curso || 'Matemáticas 9.01',
      registroAbierto: a.registro_abierto === 'si',
      correo: correoActivo(),
    },
    'config',
  );
}

async function archivo(clave) {
  if (!/^[a-z0-9_.]{6,120}$/i.test(clave)) return error(400, 'Archivo no válido.');
  const store = getStore({ name: 'archivos', consistency: 'strong' });
  const res = await store.getWithMetadata(clave, { type: 'arrayBuffer' });
  if (!res) return error(404, 'El archivo no existe.');
  const tipo = res.metadata?.tipo || 'application/octet-stream';
  const nombre = (res.metadata?.nombre || clave).replace(/[^\w.áéíóúñÁÉÍÓÚÑ ]/g, '_');
  return new Response(res.data, {
    status: 200,
    headers: {
      'Content-Type': tipo,
      'Content-Disposition': `inline; filename="${nombre}"`,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Netlify-CDN-Cache-Control': 'public, durable, max-age=31536000, immutable',
      'Netlify-Cache-Tag': `archivo_${clave}`,
    },
  });
}

export default async (req) =>
  manejar(async () => {
    if (req.method !== 'GET') return error(405, 'Método no permitido.');
    const ruta = new URL(req.url).pathname;
    if (ruta === '/api/publicaciones') return publicaciones();
    if (ruta === '/api/config') return configuracion();
    if (ruta.startsWith('/api/archivo/')) return archivo(decodeURIComponent(ruta.slice('/api/archivo/'.length)));
    return error(404, 'Ruta no encontrada.');
  });

export const config = {
  path: ['/api/publicaciones', '/api/config', '/api/archivo/*'],
  rateLimit: { windowLimit: 300, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
