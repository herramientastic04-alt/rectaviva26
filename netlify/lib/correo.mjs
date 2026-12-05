// Envío de correos con Brevo o Resend. Si no hay proveedor configurado, el aula funciona sin correos.
import { configActual, cargarConfiguracion } from './config.mjs';

function esc(t) {
  return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function plantilla({ sitio, titulo, parrafos = [], boton = null }) {
  const cuerpo = parrafos.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#1f2a24">${esc(p)}</p>`).join('');
  const btn = boton
    ? `<p style="margin:20px 0"><a href="${boton.url}" style="background:#1d5842;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">${esc(boton.texto)}</a></p>`
    : '';
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f3f7ee;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7ee;padding:20px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #d7e3cf">
<tr><td style="background:#1d5842;padding:16px 20px;color:#ffffff">
<img src="${sitio}/img/escudo.png" width="48" height="48" alt="Escudo" style="vertical-align:middle;margin-right:10px">
<span style="font-size:18px;font-weight:bold;vertical-align:middle">Recta Viva, Institución Educativa Palmasoriana</span></td></tr>
<tr><td style="height:6px;background:#92D050"></td></tr>
<tr><td style="padding:22px 24px"><h1 style="margin:0 0 14px;font-size:20px;color:#1d5842">${esc(titulo)}</h1>${cuerpo}${btn}
<p style="margin:18px 0 0;font-size:12px;color:#5b6b61">Renacimos fortaleciendo un nuevo proceso educativo. Planeta Rica, Córdoba.</p></td></tr>
</table></td></tr></table></body></html>`;
}

function remitente() {
  const c = configActual();
  return { email: c.remitente, nombre: c.nombreRemitente };
}

export function correoActivo() {
  const c = configActual();
  return Boolean((c.brevo || c.resend) && c.remitente);
}

// destinatarios: [{ email, nombre }]. Se envía en lotes para no saturar al proveedor.
export async function enviarCorreo({ destinatarios, asunto, html }) {
  const lista = (destinatarios || []).filter((d) => d && d.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email));
  await cargarConfiguracion();
  if (!lista.length || !correoActivo()) return { enviados: 0, omitido: !correoActivo() };
  const r = remitente();
  let enviados = 0;
  const conf = configActual();
  if (conf.brevo) {
    for (let i = 0; i < lista.length; i += 90) {
      const lote = lista.slice(i, i + 90);
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': conf.brevo, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: r.email, name: r.nombre },
          subject: asunto,
          htmlContent: html,
          messageVersions: lote.map((d) => ({ to: [{ email: d.email, name: d.nombre || d.email }] })),
        }),
      });
      if (!resp.ok) console.error('Brevo respondió', resp.status, await resp.text());
      else enviados += lote.length;
    }
    return { enviados };
  }
  for (let i = 0; i < lista.length; i += 90) {
    const lote = lista.slice(i, i + 90);
    const resp = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { authorization: `Bearer ${conf.resend}`, 'content-type': 'application/json' },
      body: JSON.stringify(lote.map((d) => ({ from: `${r.nombre} <${r.email}>`, to: [d.email], subject: asunto, html }))),
    });
    if (!resp.ok) console.error('Resend respondió', resp.status, await resp.text());
    else enviados += lote.length;
  }
  return { enviados };
}
