// Conexiones opcionales del aula (Google y correo). Se configuran desde el panel del administrador
// y se guardan en la base de datos. Si existen variables de entorno en Netlify, estas tienen prioridad.
import { db, ajustes } from './util.mjs';

let _config = null;
let _hora = 0;

export async function cargarConfiguracion(forzar = false) {
  if (!forzar && _config && Date.now() - _hora < 60000) return _config;
  const a = await ajustes(forzar);
  const filas = await db().sql`SELECT clave, valor FROM secretos WHERE clave IN ('brevo_api_key', 'resend_api_key')`;
  const s = Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
  _config = {
    googleClientId: process.env.GOOGLE_CLIENT_ID || a.google_client_id || '',
    brevo: process.env.BREVO_API_KEY || s.brevo_api_key || '',
    resend: process.env.RESEND_API_KEY || s.resend_api_key || '',
    remitente: process.env.CORREO_REMITENTE || a.correo_remitente || '',
    nombreRemitente: process.env.NOMBRE_REMITENTE || a.nombre_remitente || 'Recta Viva, I.E. Palmasoriana',
    desdeEntorno: {
      google: Boolean(process.env.GOOGLE_CLIENT_ID),
      correo: Boolean(process.env.BREVO_API_KEY || process.env.RESEND_API_KEY || process.env.CORREO_REMITENTE),
    },
  };
  _hora = Date.now();
  return _config;
}

export function configActual() {
  return _config || { googleClientId: '', brevo: '', resend: '', remitente: '', nombreRemitente: 'Recta Viva, I.E. Palmasoriana', desdeEntorno: {} };
}

export function olvidarConfiguracion() {
  _config = null;
}
