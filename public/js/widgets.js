// Bloques de contenido de cada sesión: textos, videos, PDF, GeoGebra y ejercicios interactivos.
import { estado, esDocente, pedir, guardarRespuesta, respuestaDe, entregaDe, prepararArchivo, abrirArchivoEntrega } from './api.js';

// ---------- Utilidades ----------
export function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function h(etiqueta, atributos = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return el;
}

// Texto con formato sencillo: **negrilla**, listas con líneas que empiezan por asterisco y enlaces.
export function md(texto) {
  const linea = (l) => esc(l)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return String(texto || '').split(/\n{2,}/).map((bloque) => {
    let html = '';
    let parrafo = [];
    let lista = [];
    const cerrarP = () => { if (parrafo.length) html += `<p>${parrafo.join('<br>')}</p>`; parrafo = []; };
    const cerrarL = () => { if (lista.length) html += `<ul>${lista.map((x) => `<li>${x}</li>`).join('')}</ul>`; lista = []; };
    for (const l of bloque.split('\n')) {
      if (/^\s*\*\s+/.test(l)) { cerrarP(); lista.push(linea(l.replace(/^\s*\*\s+/, ''))); } else if (l.trim()) { cerrarL(); parrafo.push(linea(l)); }
    }
    cerrarP();
    cerrarL();
    return html;
  }).join('');
}

// Números con formato colombiano y signo menos matemático.
export function num(n, decimales = 2) {
  if (!Number.isFinite(n)) return '';
  const t = Math.abs(n).toLocaleString('es-CO', { maximumFractionDigits: decimales });
  return (n < 0 ? '−' : '') + t;
}
export const pesos = (n) => '$' + num(Math.round(n), 0);
export function leerNumero(v) {
  const t = String(v ?? '').trim().replace(/[−–]/g, '-').replace(/\s/g, '');
  if (!t) return NaN;
  let limpio = t;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) limpio = t.replace(/\./g, '').replace(',', '.');
  else if (t.includes(',') && !t.includes('.')) limpio = t.replace(',', '.');
  else limpio = t.replace(/,/g, '');
  return Number(limpio);
}

export function formulaRecta(m, b, x = 'x', y = 'y') {
  const nm = Math.abs(m) === 1 ? '' : num(Math.abs(m));
  let t = m === 0 ? '' : `${m < 0 ? '−' : ''}${nm}${x}`;
  if (b !== 0 || m === 0) t += t ? ` ${b < 0 ? '−' : '+'} ${num(Math.abs(b))}` : num(b);
  return `${y} = ${t}`;
}

function fraccion(v) {
  for (let d = 1; d <= 12; d++) {
    const n = Math.round(v * d);
    if (Math.abs(n / d - v) < 1e-9) return { n, d };
  }
  return { n: v, d: 1 };
}
function mcd(a, b) { return b ? mcd(b, a % b) : Math.abs(a); }

const ICONOS = {
  objetivo: '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>',
  grafica: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 20V4M4 20h16" stroke="currentColor" stroke-width="2" fill="none"/><path d="M6 17 18 6" stroke="currentColor" stroke-width="2.4" fill="none"/></svg>',
  tabla: '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M3 15h18M10 4v16" stroke="currentColor" stroke-width="2"/></svg>',
  pregunta: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/></svg>',
  trofeo: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M7 4h10v4a5 5 0 0 1-10 0V4ZM5 5H3v2a3 3 0 0 0 3 3M19 5h2v2a3 3 0 0 1-3 3M12 13v4M8 21h8M9 17h6v4H9z" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
  subir: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M8 5v14l11-7z" fill="#123a2b"/></svg>',
  encuesta: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 20V10M12 20V4M19 20v-7" stroke="currentColor" stroke-width="3" fill="none"/></svg>',
};

function cabeza(icono, titulo, estadoEl) {
  return h('div', { class: 'widget__cabeza' },
    h('span', { class: 'widget__icono', html: ICONOS[icono] || ICONOS.grafica }),
    h('h3', {}, titulo),
    estadoEl ? h('span', { class: 'widget__estado' }, estadoEl) : null);
}

function insignia(ctx, bloqueId, texto) {
  const r = respuestaDe(ctx.pub.id, bloqueId);
  if (!r) return null;
  return h('span', { class: 'etiqueta etiqueta--ok' }, texto ? texto(r) : 'Completado');
}

// ---------- Plano cartesiano en canvas ----------
class Plano {
  constructor(canvas, rango, opciones = {}) {
    this.c = canvas;
    this.r = rango;
    this.o = { ancho: 640, alto: 420, margen: 46, etiquetaX: '', etiquetaY: '', formatoX: (v) => num(v), formatoY: (v) => num(v), ...opciones };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = this.o.ancho * dpr;
    canvas.height = this.o.alto * dpr;
    this.g = canvas.getContext('2d');
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cuadrante = rango.xmin >= 0 && rango.ymin >= 0;
  }
  get area() {
    const m = this.cuadrante ? this.o.margen + 16 : 14;
    return { x0: m, y0: 14, x1: this.o.ancho - 18, y1: this.o.alto - (this.cuadrante ? this.o.margen : 14) };
  }
  px(x) { const a = this.area; return a.x0 + ((x - this.r.xmin) / (this.r.xmax - this.r.xmin)) * (a.x1 - a.x0); }
  py(y) { const a = this.area; return a.y1 - ((y - this.r.ymin) / (this.r.ymax - this.r.ymin)) * (a.y1 - a.y0); }
  desdePx(ev) {
    const caja = this.c.getBoundingClientRect();
    const px = ((ev.clientX - caja.left) / caja.width) * this.o.ancho;
    const py = ((ev.clientY - caja.top) / caja.height) * this.o.alto;
    const a = this.area;
    return {
      x: this.r.xmin + ((px - a.x0) / (a.x1 - a.x0)) * (this.r.xmax - this.r.xmin),
      y: this.r.ymin + ((a.y1 - py) / (a.y1 - a.y0)) * (this.r.ymax - this.r.ymin),
    };
  }
  static paso(rango) {
    const bruto = rango / 8;
    const p = 10 ** Math.floor(Math.log10(bruto));
    const n = bruto / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }
  dibujarBase() {
    const g = this.g;
    const a = this.area;
    g.clearRect(0, 0, this.o.ancho, this.o.alto);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, this.o.ancho, this.o.alto);
    const px = this.o.pasoX || Plano.paso(this.r.xmax - this.r.xmin);
    const py = this.o.pasoY || Plano.paso(this.r.ymax - this.r.ymin);
    g.lineWidth = 1;
    g.strokeStyle = '#e6eee1';
    g.font = '12px system-ui, sans-serif';
    g.fillStyle = '#55665c';
    for (let x = Math.ceil(this.r.xmin / px) * px; x <= this.r.xmax + 1e-9; x += px) {
      g.beginPath(); g.moveTo(this.px(x), a.y0); g.lineTo(this.px(x), a.y1); g.stroke();
    }
    for (let y = Math.ceil(this.r.ymin / py) * py; y <= this.r.ymax + 1e-9; y += py) {
      g.beginPath(); g.moveTo(a.x0, this.py(y)); g.lineTo(a.x1, this.py(y)); g.stroke();
    }
    // Ejes
    g.strokeStyle = '#123a2b';
    g.lineWidth = 2;
    const ejeY = this.cuadrante ? a.x0 : this.px(0);
    const ejeX = this.cuadrante ? a.y1 : this.py(0);
    g.beginPath(); g.moveTo(a.x0, ejeX); g.lineTo(a.x1, ejeX); g.stroke();
    g.beginPath(); g.moveTo(ejeY, a.y0); g.lineTo(ejeY, a.y1); g.stroke();
    // Etiquetas de los ejes
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (let x = Math.ceil(this.r.xmin / px) * px; x <= this.r.xmax + 1e-9; x += px) {
      if (Math.abs(x) < 1e-9 && !this.cuadrante) continue;
      g.fillText(this.o.formatoX(Math.round(x * 1e6) / 1e6), this.px(x), ejeX + 4);
    }
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (let y = Math.ceil(this.r.ymin / py) * py; y <= this.r.ymax + 1e-9; y += py) {
      if (Math.abs(y) < 1e-9 && !this.cuadrante) continue;
      g.fillText(this.o.formatoY(Math.round(y * 1e6) / 1e6), ejeY - 5, this.py(y));
    }
    g.fillStyle = '#123a2b';
    g.font = 'bold 13px system-ui, sans-serif';
    if (this.cuadrante) {
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.fillText(this.o.etiquetaX || 'x', (a.x0 + a.x1) / 2, this.o.alto - 4);
      g.save(); g.translate(13, (a.y0 + a.y1) / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle';
      g.fillText(this.o.etiquetaY || 'y', 0, 0); g.restore();
    } else {
      g.textAlign = 'right'; g.textBaseline = 'bottom';
      g.fillText('x', a.x1 - 2, ejeX - 4);
      g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText('y', ejeY + 6, a.y0);
    }
  }
  recta(m, b, color = '#1d5842', ancho = 3, guiones = null) {
    const g = this.g;
    const a = this.area;
    g.save();
    g.beginPath(); g.rect(a.x0, a.y0, a.x1 - a.x0, a.y1 - a.y0); g.clip();
    g.strokeStyle = color; g.lineWidth = ancho;
    if (guiones) g.setLineDash(guiones);
    const x0 = this.cuadrante ? 0 : this.r.xmin;
    g.beginPath(); g.moveTo(this.px(x0), this.py(m * x0 + b)); g.lineTo(this.px(this.r.xmax), this.py(m * this.r.xmax + b)); g.stroke();
    g.restore();
  }
  segmento(x1, y1, x2, y2, color, ancho = 2, guiones = null) {
    const g = this.g;
    g.save(); g.strokeStyle = color; g.lineWidth = ancho; if (guiones) g.setLineDash(guiones);
    g.beginPath(); g.moveTo(this.px(x1), this.py(y1)); g.lineTo(this.px(x2), this.py(y2)); g.stroke(); g.restore();
  }
  punto(x, y, color = '#c62828', etiqueta = '', radio = 6) {
    const g = this.g;
    g.save();
    g.fillStyle = color; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.arc(this.px(x), this.py(y), radio, 0, Math.PI * 2); g.fill(); g.stroke();
    if (etiqueta) {
      g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
      const tx = this.px(x) + 8; const ty = this.py(y) - 6;
      g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(etiqueta, tx, ty);
      g.fillStyle = '#123a2b'; g.fillText(etiqueta, tx, ty);
    }
    g.restore();
  }
  texto(t, x, y, color = '#123a2b') {
    const g = this.g;
    g.save(); g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(t, this.px(x), this.py(y));
    g.fillStyle = color; g.fillText(t, this.px(x), this.py(y)); g.restore();
  }
}

const miles = (v) => (Math.abs(v) >= 1000 ? `${num(v / 1000, 1)} mil` : num(v));
function lienzo(etiqueta) {
  return h('canvas', { class: 'lienzo', role: 'img', 'aria-label': etiqueta });
}
function deslizador(etiqueta, min, max, paso, valor, alCambiar, formato = (v) => num(v)) {
  const salida = h('output', {}, formato(valor));
  const entrada = h('input', { type: 'range', min, max, step: paso, value: valor, 'aria-label': etiqueta });
  entrada.addEventListener('input', () => {
    salida.textContent = formato(Number(entrada.value));
    alCambiar(Number(entrada.value));
  });
  return { el: h('div', { class: 'deslizador' }, h('label', {}, h('span', {}, etiqueta), salida), entrada), entrada };
}

// ---------- Renderizadores ----------
const R = {};

R.objetivo = (b) => h('div', { class: 'objetivo' },
  h('div', { class: 'objetivo__icono', html: ICONOS.objetivo }),
  h('div', {},
    h('h3', {}, 'Objetivo de la sesión'),
    h('p', {}, b.texto || ''),
    h('dl', {},
      b.contenido ? h('div', {}, h('dt', {}, 'Contenido:'), h('dd', {}, b.contenido)) : null,
      b.duracion ? h('div', {}, h('dt', {}, 'Duración:'), h('dd', {}, b.duracion)) : null)));

R.momento = (b) => h('div', { class: 'momento', id: `momento-${b.id}`, 'data-momento': b.nombre || '' },
  h('div', { class: 'momento__marca' }, (b.nombre || 'M').trim().charAt(0).toUpperCase()),
  h('div', {}, h('h2', {}, b.nombre || 'Momento'), b.texto ? h('p', {}, b.texto) : null),
  b.minutos ? h('span', { class: 'minutos' }, `${b.minutos} minutos`) : null);

R.texto = (b) => h('div', { html: md(b.texto) });

R.aviso = (b) => h('div', { class: `aviso aviso--${b.estilo === 'idea' ? 'idea' : 'importante'}` },
  h('span', { class: 'aviso__icono', 'aria-hidden': 'true' }, b.estilo === 'idea' ? '💡' : '⚠️'),
  h('div', { html: md(b.texto) }));

R.imagen = (b) => {
  if (!b.url) return h('div', { class: 'vacio' }, 'Imagen sin archivo.');
  return h('figure', { class: 'figura' },
    h('img', { src: b.url, alt: b.alt || b.pie || 'Imagen de la sesión', loading: 'lazy' }),
    b.pie ? h('figcaption', {}, b.pie) : null);
};

export function idYoutube(v) {
  const t = String(v || '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = t.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? m[1] : '';
}

R.video = (b) => {
  const id = idYoutube(b.youtube);
  const titulo = b.titulo || 'Video de la sesión';
  if (!id && b.url) {
    return h('div', {}, h('div', { class: 'video' }, h('video', { src: b.url, controls: true, preload: 'none' })), h('p', { class: 'nota-datos' }, titulo));
  }
  if (!id) return h('div', { class: 'vacio' }, 'Video sin enlace.');
  const caja = h('div', { class: 'video' });
  const boton = h('button', {
    class: 'video__portada', type: 'button', 'aria-label': `Reproducir: ${titulo}`,
    style: { backgroundImage: `url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)` },
    onclick: () => {
      caja.innerHTML = '';
      caja.append(h('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`, title: titulo,
        allow: 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture', allowfullscreen: true,
      }));
    },
  }, h('span', { class: 'video__play', html: ICONOS.play }), h('span', { class: 'video__titulo' }, titulo));
  caja.append(boton);
  return h('div', {}, caja, h('p', { class: 'nota-datos' }, 'El video se descarga solo cuando lo reproduces, así ahorras datos.'));
};

R.pdf = (b) => {
  if (!b.url) return h('div', { class: 'vacio' }, 'Documento sin archivo.');
  let visor = null;
  const ver = h('button', { class: 'boton boton--claro boton--chico', type: 'button' }, 'Ver aquí');
  const caja = h('div', { class: 'pdf-tarjeta' },
    h('div', { class: 'pdf-tarjeta__icono' }, 'PDF'),
    h('div', { class: 'pdf-tarjeta__texto' }, h('strong', {}, b.titulo || 'Documento'), h('small', {}, 'Puedes verlo, descargarlo o imprimirlo.')),
    h('div', { class: 'botones' }, ver, h('a', { class: 'boton boton--chico', href: b.url, download: '', target: '_blank', rel: 'noopener' }, 'Descargar')));
  const envoltura = h('div', {}, caja);
  ver.addEventListener('click', () => {
    if (visor) { visor.remove(); visor = null; ver.textContent = 'Ver aquí'; return; }
    visor = h('iframe', { class: 'pdf-visor', src: b.url, title: b.titulo || 'Documento PDF' });
    envoltura.append(visor);
    ver.textContent = 'Ocultar';
  });
  return envoltura;
};

let promesaGgb = null;
function cargarGeogebra() {
  promesaGgb ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://www.geogebra.org/apps/deployggb.js';
    s.onload = res;
    s.onerror = () => { promesaGgb = null; rej(new Error('No se pudo cargar GeoGebra')); };
    document.head.append(s);
  });
  return promesaGgb;
}

R.geogebra = (b) => {
  const idDiv = `ggb_${b.id}_${Math.random().toString(36).slice(2, 7)}`;
  const zona = h('div', { id: idDiv, style: { minHeight: '60px' } });
  const boton = h('button', { class: 'boton boton--bandera', type: 'button' }, 'Abrir GeoGebra');
  const w = h('div', { class: 'widget' },
    cabeza('grafica', 'Laboratorio en GeoGebra'),
    b.texto ? h('p', {}, b.texto) : null,
    h('div', { class: 'botones' }, boton, h('small', { class: 'nota-datos' }, 'GeoGebra se descarga al abrirlo, necesita internet.')),
    zona);
  boton.addEventListener('click', async () => {
    boton.disabled = true;
    boton.textContent = 'Cargando GeoGebra…';
    try {
      await cargarGeogebra();
      const ancho = Math.max(300, zona.clientWidth || w.clientWidth - 32);
      const comandos = Array.isArray(b.comandos) ? b.comandos : String(b.comandos || '').split('\n');
      // eslint-disable-next-line no-undef
      const applet = new GGBApplet({
        appName: 'graphing', width: ancho, height: Number(b.alto) || 420, showToolBar: false, showAlgebraInput: true,
        showMenuBar: false, enableShiftDragZoom: true, showResetIcon: true, language: 'es',
        appletOnLoad(api) { comandos.filter((c) => c.trim()).forEach((c) => api.evalCommand(c.trim())); },
      }, true);
      applet.inject(idDiv);
      boton.remove();
    } catch {
      boton.disabled = false;
      boton.textContent = 'Intentar de nuevo';
      zona.textContent = 'No se pudo abrir GeoGebra. Revisa la conexión a internet.';
    }
  });
  return w;
};

R.quiz = (b, ctx) => {
  const preguntas = b.preguntas || [];
  const w = h('div', { class: 'widget' });
  const letras = 'ABCDEFGH';
  function dibujar() {
    w.innerHTML = '';
    const previa = respuestaDe(ctx.pub.id, b.id);
    w.append(cabeza('pregunta', b.titulo || 'Ejercicios', previa ? h('span', { class: 'etiqueta etiqueta--ok' }, `Mejor resultado: ${previa.puntaje} de ${previa.total}`) : null));
    const estadoQ = preguntas.map(() => ({ resuelta: false, errores: 0 }));
    const final = h('div');
    preguntas.forEach((q, i) => {
      const retro = h('div');
      const botones = (q.opciones || []).map((op, j) => h('button', { class: 'opcion', type: 'button' }, h('span', { class: 'opcion__letra' }, letras[j]), h('span', {}, op)));
      botones.forEach((bt, j) => bt.addEventListener('click', () => {
        if (estadoQ[i].resuelta) return;
        if (j === Number(q.correcta)) {
          bt.classList.add('correcta');
          botones.forEach((x) => { x.disabled = true; });
          estadoQ[i].resuelta = true;
          retro.className = 'retro retro--bien';
          retro.innerHTML = `<strong>${estadoQ[i].errores ? '¡Ahora sí!' : '¡Muy bien!'}</strong> ${esc(q.explicacion || '')}`;
          revisarFinal();
        } else {
          bt.classList.add('incorrecta');
          bt.disabled = true;
          estadoQ[i].errores++;
          retro.className = 'retro retro--pista';
          retro.innerHTML = `<strong>Pista:</strong> ${esc(q.pista || 'Revisa de nuevo el enunciado.')}`;
        }
      }));
      w.append(h('div', { class: 'pregunta' }, h('div', { class: 'pregunta__texto' }, `${i + 1}. ${q.p}`), h('div', { class: 'opciones' }, botones), retro));
    });
    w.append(final);
    function revisarFinal() {
      if (!estadoQ.every((e) => e.resuelta)) return;
      const puntaje = estadoQ.filter((e) => e.errores === 0).length;
      const total = preguntas.length;
      const proporcion = total ? puntaje / total : 0;
      const estrellas = proporcion >= 0.9 ? 3 : proporcion >= 0.6 ? 2 : 1;
      final.innerHTML = '';
      final.append(h('div', { class: 'resultado' },
        h('div', { class: 'estrellas', 'aria-label': `${estrellas} estrellas` }, '★'.repeat(estrellas) + '☆'.repeat(3 - estrellas)),
        h('strong', {}, `${puntaje} de ${total}`),
        h('p', {}, proporcion >= 0.9 ? 'Excelente trabajo. Dominas este tema.' : proporcion >= 0.6 ? 'Vas muy bien. Repasa las preguntas en las que usaste pista.' : 'Sigue practicando. Mira otra vez el video y vuelve a intentarlo.'),
        h('button', { class: 'boton boton--claro', type: 'button', onclick: dibujar }, 'Intentar de nuevo')));
      guardarRespuesta(ctx.pub.id, b.id, puntaje, total, { errores: estadoQ.map((e) => e.errores) });
    }
  }
  dibujar();
  return w;
};

R.tabla = (b) => {
  const fijo = Number(b.fijo) || 0;
  const pu = Number(b.porUnidad) || 1;
  const max = Number(b.max) || 10;
  const fmt = b.moneda ? pesos : (v) => num(v);
  const canvas = lienzo('Gráfica de puntos de la tabla');
  const plano = new Plano(canvas, { xmin: 0, xmax: max, ymin: 0, ymax: fijo + pu * max * 1.08 }, { etiquetaX: b.x || 'x', etiquetaY: b.y || 'y', formatoY: miles, pasoX: max <= 12 ? 1 : null });
  const formula = h('div', { class: 'formula' });
  const explicacion = h('div', { class: 'explicacion' });
  const cuerpo = h('tbody');
  const filas = [];
  for (let x = 0; x <= max; x++) {
    const tr = h('tr', {}, h('td', {}, num(x)), h('td', {}, fmt(fijo + pu * x)), h('td', {}, x === 0 ? '' : `+ ${fmt(pu)}`));
    filas.push(tr);
    cuerpo.append(tr);
  }
  let actual = 0;
  function dibujar(x) {
    actual = x;
    filas.forEach((f, i) => f.classList.toggle('actual', i === x));
    const caja = filas[x].closest('.tabla-scroll');
    if (caja) caja.scrollTop = Math.max(0, filas[x].offsetTop - caja.clientHeight / 2);
    plano.dibujarBase();
    plano.recta(pu, fijo, 'rgba(146,208,80,.55)', 2, [6, 6]);
    for (let i = 0; i <= max; i++) plano.punto(i, fijo + pu * i, i <= x ? '#1d5842' : '#c9d6c2', i === x ? fmt(fijo + pu * i) : '', i === x ? 7 : 5);
    formula.textContent = `y = ${num(pu)}x + ${num(fijo)}`;
    explicacion.innerHTML = `Con <strong>${num(x)}</strong> ${esc((b.x || 'unidades').toLowerCase())} el valor es ${esc(fmt(fijo))} + ${num(x)} × ${esc(fmt(pu))} = <strong>${esc(fmt(fijo + pu * x))}</strong>.`;
  }
  const d = deslizador(b.x || 'x', 0, max, 1, 0, dibujar);
  const w = h('div', { class: 'widget' },
    cabeza('tabla', 'Tabla dinámica'),
    d.el,
    h('div', { class: 'dos-col' },
      h('div', {}, h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla-datos' },
        h('thead', {}, h('tr', {}, h('th', {}, b.x || 'x'), h('th', {}, b.y || 'y'), h('th', {}, 'Cambio'))), cuerpo))),
      h('div', {}, canvas, formula, explicacion)),
    h('p', { class: 'nota-datos' }, 'Observa la columna Cambio: siempre aumenta lo mismo. Por eso los puntos quedan alineados.'));
  requestAnimationFrame(() => dibujar(actual));
  return w;
};

R.pendiente = (b) => {
  let m = Number(b.m ?? 1);
  let bb = Number(b.b ?? 0);
  const canvas = lienzo('Recta según la pendiente y el intercepto');
  const plano = new Plano(canvas, { xmin: -8, xmax: 8, ymin: -8, ymax: 8 }, { alto: 460, ancho: 560, pasoX: 1, pasoY: 1 });
  const formula = h('div', { class: 'formula' });
  const texto = h('div', { class: 'explicacion' });
  function dibujar() {
    plano.dibujarBase();
    plano.recta(m, bb, '#1d5842', 3.5);
    plano.segmento(0, bb, 1, bb, '#7fc23b', 4);
    plano.segmento(1, bb, 1, bb + m, '#7fc23b', 4);
    plano.texto('1', 0.5, bb - (m >= 0 ? 0.45 : -0.45));
    if (m !== 0) plano.texto(`m = ${num(m)}`, 2.3, bb + m / 2);
    plano.punto(0, bb, '#c62828');
    plano.texto(`(0, ${num(bb)})`, -1.6, bb + (m > 0 ? 0.7 : -0.7), '#c62828');
    formula.textContent = formulaRecta(m, bb);
    const tipo = m > 0 ? 'La recta <strong>sube</strong> de izquierda a derecha.' : m < 0 ? 'La recta <strong>baja</strong> de izquierda a derecha.' : 'La recta es <strong>horizontal</strong>: y no cambia.';
    const cambio = m === 0 ? '' : ` Cada vez que x aumenta 1, y ${m > 0 ? 'aumenta' : 'disminuye'} ${num(Math.abs(m))}.`;
    const inclinacion = Math.abs(m) >= 3 ? ' Es una recta muy empinada.' : Math.abs(m) > 0 && Math.abs(m) <= 0.5 ? ' Es una recta casi plana.' : '';
    texto.innerHTML = `${tipo}${cambio}${inclinacion} El intercepto b = ${esc(num(bb))} indica dónde corta el eje y.`;
  }
  const dm = deslizador('Pendiente m', -5, 5, 0.5, m, (v) => { m = v; dibujar(); });
  const db = deslizador('Intercepto b', -6, 6, 1, bb, (v) => { bb = v; dibujar(); });
  const w = h('div', { class: 'widget' },
    cabeza('grafica', 'Explora la pendiente'),
    h('div', { class: 'dos-col' }, canvas, h('div', {}, h('div', { class: 'controles' }, dm.el, db.el), formula, texto,
      h('p', { class: 'nota-datos' }, 'El escalón verde avanza 1 y sube o baja m. Prueba con m = 3, m = 0,5 y m = −2.'))));
  requestAnimationFrame(dibujar);
  return w;
};

R.dos_puntos = () => {
  const canvas = lienzo('Cuadrícula para ubicar 2 puntos');
  const plano = new Plano(canvas, { xmin: -6, xmax: 6, ymin: -6, ymax: 6 }, { ancho: 520, alto: 520, pasoX: 1, pasoY: 1 });
  const salida = h('div', { class: 'explicacion' }, 'Toca la cuadrícula para ubicar el punto A.');
  const formula = h('div', { class: 'formula' }, 'm = (y₂ − y₁) ÷ (x₂ − x₁)');
  let puntos = [];
  function dibujar() {
    plano.dibujarBase();
    const [A, B] = puntos;
    if (A && B) {
      if (A.x !== B.x) {
        const m = (B.y - A.y) / (B.x - A.x);
        plano.recta(m, A.y - m * A.x, '#1d5842', 3);
        plano.segmento(A.x, A.y, B.x, A.y, '#0d47a1', 3, [6, 4]);
        plano.segmento(B.x, A.y, B.x, B.y, '#c62828', 3, [6, 4]);
        plano.texto(`Δx = ${num(B.x - A.x)}`, (A.x + B.x) / 2, A.y - 0.5, '#0d47a1');
        plano.texto(`Δy = ${num(B.y - A.y)}`, B.x + (B.x > A.x ? 1.1 : -1.1), (A.y + B.y) / 2, '#c62828');
      } else plano.segmento(A.x, -6, A.x, 6, '#1d5842', 3);
    }
    puntos.forEach((p, i) => plano.punto(p.x, p.y, i ? '#0d47a1' : '#c62828', `${i ? 'B' : 'A'}(${num(p.x)}, ${num(p.y)})`));
    if (!A) { salida.textContent = 'Toca la cuadrícula para ubicar el punto A.'; formula.textContent = 'm = (y₂ − y₁) ÷ (x₂ − x₁)'; return; }
    if (!B) { salida.textContent = 'Ahora toca otro lugar para ubicar el punto B.'; return; }
    const dy = B.y - A.y;
    const dx = B.x - A.x;
    const p = (v) => (v < 0 ? `(${num(v)})` : num(v));
    if (dx === 0) {
      formula.textContent = `m = (${num(B.y)} − ${p(A.y)}) ÷ (${num(B.x)} − ${p(A.x)}) = ${num(dy)} ÷ 0`;
      salida.innerHTML = 'Los 2 puntos están en la misma vertical: <strong>no se puede dividir entre cero</strong>, por eso una recta vertical no tiene pendiente definida.';
      return;
    }
    const g = mcd(dy, dx) || 1;
    let n = dy / g; let d = dx / g;
    if (d < 0) { n = -n; d = -d; }
    const resultado = d === 1 ? num(n) : `${num(n)}⁄${d} ≈ ${num(n / d)}`;
    formula.textContent = `m = (${num(B.y)} − ${p(A.y)}) ÷ (${num(B.x)} − ${p(A.x)}) = ${num(dy)} ÷ ${num(dx)} = ${resultado}`;
    const m = dy / dx;
    salida.innerHTML = m > 0 ? `La pendiente es positiva: la recta sube. Por cada unidad que avanza, sube ${esc(num(m))}.`
      : m < 0 ? `La pendiente es negativa: la recta baja. Por cada unidad que avanza, baja ${esc(num(Math.abs(m)))}.`
        : 'La pendiente es cero: la recta es horizontal.';
  }
  canvas.addEventListener('pointerdown', (ev) => {
    const q = plano.desdePx(ev);
    const p = { x: Math.max(-6, Math.min(6, Math.round(q.x))), y: Math.max(-6, Math.min(6, Math.round(q.y))) };
    if (puntos.length >= 2) puntos = [];
    if (puntos.length === 1 && puntos[0].x === p.x && puntos[0].y === p.y) return;
    puntos.push(p);
    dibujar();
  });
  const w = h('div', { class: 'widget' },
    cabeza('grafica', 'Pendiente con 2 puntos'),
    h('div', { class: 'dos-col' }, canvas, h('div', {}, formula, salida,
      h('div', { class: 'botones', style: { marginTop: '.7rem' } }, h('button', { class: 'boton boton--claro', type: 'button', onclick: () => { puntos = []; dibujar(); } }, 'Borrar puntos')),
      h('p', { class: 'nota-datos' }, 'Un tercer toque comienza de nuevo. Prueba con (1, 2) y (4, 8).'))));
  requestAnimationFrame(dibujar);
  return w;
};

R.graficador = (b) => {
  const em = h('input', { type: 'text', inputmode: 'decimal', value: num(Number(b.m ?? 2)), 'aria-label': 'Pendiente m' });
  const eb = h('input', { type: 'text', inputmode: 'decimal', value: num(Number(b.b ?? 1)), 'aria-label': 'Intercepto b' });
  const canvas = lienzo('Gráfica de la recta paso a paso');
  const plano = new Plano(canvas, { xmin: -10, xmax: 10, ymin: -10, ymax: 10 }, { ancho: 540, alto: 540, pasoX: 1, pasoY: 1 });
  plano.o.formatoX = (v) => (v % 2 === 0 ? num(v) : '');
  plano.o.formatoY = plano.o.formatoX;
  const lista = h('ol', { class: 'pasos' });
  const formula = h('div', { class: 'formula' });
  const tabla = h('tbody');
  const error = h('div');
  let paso = 0;
  let m = 2; let bb = 1;
  function textos() {
    const f = fraccion(m);
    const avance = f.d;
    const subida = f.n;
    return [
      `Lee la ecuación: m = ${num(m)} y b = ${num(bb)}.`,
      `Ubica el punto de corte con el eje y: (0, ${num(bb)}).`,
      `Desde ese punto avanza ${avance} ${avance === 1 ? 'unidad' : 'unidades'} a la derecha.`,
      subida === 0 ? 'Como m = 0, no subes ni bajas.' : `${subida > 0 ? 'Sube' : 'Baja'} ${num(Math.abs(subida))} ${Math.abs(subida) === 1 ? 'unidad' : 'unidades'}: llegas a (${avance}, ${num(bb + subida)}).`,
      'Repite el escalón para ubicar un tercer punto y comprobar.',
      'Une los puntos con una regla y prolonga la recta en los 2 sentidos.',
    ];
  }
  function dibujar() {
    const f = fraccion(m);
    plano.dibujarBase();
    if (paso >= 1) plano.punto(0, bb, '#c62828', `(0, ${num(bb)})`);
    if (paso >= 2) plano.segmento(0, bb, f.d, bb, '#0d47a1', 4);
    if (paso >= 3) { plano.segmento(f.d, bb, f.d, bb + f.n, '#7fc23b', 4); plano.punto(f.d, bb + f.n, '#0d47a1', `(${f.d}, ${num(bb + f.n)})`); }
    if (paso >= 4) { plano.segmento(f.d, bb + f.n, 2 * f.d, bb + f.n, '#0d47a1', 3, [5, 4]); plano.segmento(2 * f.d, bb + f.n, 2 * f.d, bb + 2 * f.n, '#7fc23b', 3, [5, 4]); plano.punto(2 * f.d, bb + 2 * f.n, '#6a1b9a', `(${2 * f.d}, ${num(bb + 2 * f.n)})`); }
    if (paso >= 5) plano.recta(m, bb, '#1d5842', 3.5);
    const t = textos();
    lista.innerHTML = '';
    t.forEach((x, i) => lista.append(h('li', { class: i < paso ? 'hecho' : i === paso ? 'actual' : '' }, x)));
    siguiente.textContent = paso >= t.length - 1 ? 'Ver de nuevo' : 'Siguiente paso';
    formula.textContent = formulaRecta(m, bb);
    tabla.innerHTML = '';
    for (const x of [-2, -1, 0, 1, 2]) tabla.append(h('tr', { class: x === 0 ? 'actual' : '' }, h('td', {}, num(x)), h('td', {}, num(m * x + bb))));
  }
  function leer() {
    const nm = leerNumero(em.value);
    const nb = leerNumero(eb.value);
    if (!Number.isFinite(nm) || !Number.isFinite(nb) || Math.abs(nm) > 8 || Math.abs(nb) > 8) {
      error.className = 'error-form';
      error.textContent = 'Escribe valores entre −8 y 8 para m y para b.';
      return false;
    }
    error.className = ''; error.textContent = '';
    m = nm; bb = nb;
    return true;
  }
  const siguiente = h('button', { class: 'boton', type: 'button', onclick: () => { if (!leer()) return; paso = paso >= 5 ? 0 : paso + 1; dibujar(); } }, 'Siguiente paso');
  const graficar = h('button', { class: 'boton boton--claro', type: 'button', onclick: () => { if (!leer()) return; paso = 5; dibujar(); } }, 'Ver la gráfica completa');
  [em, eb].forEach((x) => x.addEventListener('change', () => { if (leer()) { paso = 0; dibujar(); } }));
  const w = h('div', { class: 'widget' },
    cabeza('grafica', 'Graficador paso a paso'),
    h('div', { class: 'fila-campos' }, h('label', { class: 'campo' }, h('span', {}, 'Pendiente m'), em), h('label', { class: 'campo' }, h('span', {}, 'Intercepto b'), eb)),
    error,
    h('div', { class: 'dos-col' }, canvas, h('div', {}, formula, lista, h('div', { class: 'botones' }, siguiente, graficar),
      h('h4', { style: { marginTop: '1rem' } }, 'Tabla de valores para comprobar'),
      h('table', { class: 'tabla-datos' }, h('thead', {}, h('tr', {}, h('th', {}, 'x'), h('th', {}, 'y'))), tabla))));
  requestAnimationFrame(() => { leer(); dibujar(); });
  return w;
};

R.interceptos = (b, ctx) => {
  const META = 3;
  let aciertos = 0;
  const previa = respuestaDe(ctx.pub.id, b.id);
  if (previa) aciertos = previa.puntaje;
  let ej;
  const enunciado = h('div', { class: 'formula' });
  const ey = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Valor de y en el corte con el eje y', style: { maxWidth: '110px' } });
  const ex = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Valor de x en el corte con el eje x', style: { maxWidth: '110px' } });
  const retro = h('div');
  const marcador = h('span', { class: 'etiqueta' });
  const canvas = lienzo('Recta con sus puntos de corte');
  const plano = new Plano(canvas, { xmin: -10, xmax: 10, ymin: -10, ymax: 10 }, { ancho: 480, alto: 420, pasoX: 2, pasoY: 2 });
  let errores = 0;
  function nuevo() {
    let m; let x0; let b0;
    do {
      m = [-3, -2, -1, 1, 2, 3][Math.floor(Math.random() * 6)];
      x0 = Math.floor(Math.random() * 9) - 4;
      b0 = -m * x0;
    } while (x0 === 0 || Math.abs(b0) > 9 || (ej && ej.m === m && ej.b === b0));
    ej = { m, b: b0, x0 };
    errores = 0;
    enunciado.textContent = formulaRecta(m, b0);
    ey.value = ''; ex.value = '';
    retro.className = ''; retro.textContent = '';
    plano.dibujarBase();
    marcador.textContent = `Aciertos: ${Math.min(aciertos, META)} de ${META}`;
  }
  function comprobar() {
    const vy = leerNumero(ey.value);
    const vx = leerNumero(ex.value);
    const okY = Math.abs(vy - ej.b) < 0.01;
    const okX = Math.abs(vx - ej.x0) < 0.01;
    if (okY && okX) {
      retro.className = 'retro retro--bien';
      retro.innerHTML = `<strong>¡Correcto!</strong> Corta el eje y en (0, ${esc(num(ej.b))}) y el eje x en (${esc(num(ej.x0))}, 0).`;
      plano.dibujarBase();
      plano.recta(ej.m, ej.b, '#1d5842', 3);
      plano.punto(0, ej.b, '#c62828', `(0, ${num(ej.b)})`);
      plano.punto(ej.x0, 0, '#0d47a1', `(${num(ej.x0)}, 0)`);
      if (errores === 0) aciertos++;
      marcador.textContent = `Aciertos: ${Math.min(aciertos, META)} de ${META}`;
      guardarRespuesta(ctx.pub.id, b.id, Math.min(aciertos, META), META);
      if (aciertos >= META) retro.innerHTML += ' <strong>Completaste la meta de este ejercicio.</strong>';
      return;
    }
    errores++;
    retro.className = 'retro retro--pista';
    const pistas = [];
    if (!okY) pistas.push('Para el corte con el eje y reemplaza x por 0: el resultado es b.');
    if (!okX) pistas.push(`Para el corte con el eje x haz y = 0 y despeja x: 0 = ${formulaRecta(ej.m, ej.b).replace('y = ', '')}.`);
    retro.innerHTML = `<strong>Pista:</strong> ${esc(pistas.join(' '))}`;
  }
  const w = h('div', { class: 'widget' },
    cabeza('grafica', 'Practica los puntos de corte', marcador),
    h('p', {}, 'Halla los 2 puntos de corte de la recta. Si respondes sin ayuda sumas un acierto.'),
    enunciado,
    h('div', { class: 'dos-col' },
      h('div', {},
        h('div', { class: 'fila-respuesta', style: { marginBottom: '.6rem' } }, h('span', {}, 'Corte con el eje y: (0,'), ey, h('span', {}, ')')),
        h('div', { class: 'fila-respuesta', style: { marginBottom: '.6rem' } }, h('span', {}, 'Corte con el eje x: ('), ex, h('span', {}, ', 0)')),
        h('div', { class: 'botones' }, h('button', { class: 'boton', type: 'button', onclick: comprobar }, 'Comprobar'), h('button', { class: 'boton boton--claro', type: 'button', onclick: nuevo }, 'Otro ejercicio')),
        retro),
      canvas));
  requestAnimationFrame(nuevo);
  return w;
};

R.modelador = (b, ctx) => {
  const fijo = Number(b.fijo) || 0;
  const pu = Number(b.porUnidad) || 1;
  const max = Number(b.max) || 20;
  const canvas = lienzo('Gráfica del modelo');
  const plano = new Plano(canvas, { xmin: 0, xmax: max, ymin: 0, ymax: (fijo + pu * max) * 1.08 }, { etiquetaX: b.x || 'x', etiquetaY: b.y || 'y', formatoY: miles });
  const formula = h('div', { class: 'formula' }, `y = ${num(pu)}x + ${num(fijo)}`);
  const salida = h('div', { class: 'explicacion' });
  let xa = Math.round(max / 2);
  function dibujar() {
    plano.dibujarBase();
    plano.recta(pu, fijo, '#0d47a1', 3);
    plano.segmento(xa, 0, xa, fijo + pu * xa, '#c9a227', 2, [5, 4]);
    plano.segmento(0, fijo + pu * xa, xa, fijo + pu * xa, '#c9a227', 2, [5, 4]);
    plano.punto(0, fijo, '#c62828', `b = ${pesos(fijo)}`);
    plano.punto(xa, fijo + pu * xa, '#1d5842', pesos(fijo + pu * xa));
    salida.innerHTML = `Con <strong>${num(xa)}</strong> ${esc((b.x || 'unidades').toLowerCase())}: ${esc(pesos(fijo))} + ${num(xa)} × ${esc(pesos(pu))} = <strong>${esc(pesos(fijo + pu * xa))}</strong>.<br>La pendiente ${esc(pesos(pu))} es lo que aumenta por cada unidad y el intercepto ${esc(pesos(fijo))} es el valor fijo.`;
  }
  const d = deslizador(b.x || 'x', 0, max, 1, xa, (v) => { xa = v; dibujar(); });
  const hijos = [cabeza('grafica', b.titulo || 'Modelo de la situación', insignia(ctx, b.id, () => 'Pregunta resuelta')), d.el, canvas, formula, salida];
  if (b.total) {
    const entrada = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Respuesta' });
    const retro = h('div');
    const correcta = (Number(b.total) - fijo) / pu;
    hijos.push(h('div', { class: 'pregunta', style: { marginTop: '1rem' } },
      h('div', { class: 'pregunta__texto' }, b.pregunta || `Si ${(b.y || 'el valor').toLowerCase()} es ${pesos(Number(b.total))}, ¿cuál es el valor de x?`),
      h('div', { class: 'fila-respuesta' }, entrada, h('button', {
        class: 'boton', type: 'button', onclick: () => {
          const v = leerNumero(entrada.value);
          if (Math.abs(v - correcta) < 0.01) {
            retro.className = 'retro retro--bien';
            retro.innerHTML = `<strong>¡Correcto!</strong> ${esc(pesos(Number(b.total)))} − ${esc(pesos(fijo))} = ${esc(pesos(Number(b.total) - fijo))} y al dividir entre ${esc(pesos(pu))} da ${esc(num(correcta))}.`;
            guardarRespuesta(ctx.pub.id, b.id, 1, 1);
          } else {
            retro.className = 'retro retro--pista';
            retro.innerHTML = '<strong>Pista:</strong> primero resta el valor fijo y luego divide entre lo que cuesta cada unidad. También puedes mover el control hasta encontrar ese valor.';
          }
        },
      }, 'Comprobar')), retro));
  }
  const w = h('div', { class: 'widget' }, ...hijos);
  requestAnimationFrame(dibujar);
  return w;
};

R.comparador = (b) => {
  const A = { nombre: 'Plan A', fijo: 0, porUnidad: 1, ...(b.a || {}) };
  const B = { nombre: 'Plan B', fijo: 0, porUnidad: 2, ...(b.b || {}) };
  const max = Number(b.max) || 100;
  const fa = (x) => Number(A.fijo) + Number(A.porUnidad) * x;
  const fb = (x) => Number(B.fijo) + Number(B.porUnidad) * x;
  const ymax = Math.max(fa(max), fb(max)) * 1.08;
  const canvas = lienzo('Comparación de 2 planes');
  const plano = new Plano(canvas, { xmin: 0, xmax: max, ymin: 0, ymax }, { etiquetaX: b.x || 'x', etiquetaY: 'Valor', formatoY: miles });
  const salida = h('div', { class: 'explicacion' });
  const leyenda = h('p', { class: 'nota-datos' });
  leyenda.innerHTML = `<span style="color:#1d5842;font-weight:700">● ${esc(A.nombre)}: ${esc(formulaRecta(Number(A.porUnidad), Number(A.fijo)))}</span> &nbsp; <span style="color:#c62828;font-weight:700">● ${esc(B.nombre)}: ${esc(formulaRecta(Number(B.porUnidad), Number(B.fijo)))}</span>`;
  const difPend = Number(A.porUnidad) - Number(B.porUnidad);
  const xCruce = difPend !== 0 ? (Number(B.fijo) - Number(A.fijo)) / difPend : null;
  let xa = Math.round(max / 5);
  function dibujar() {
    plano.dibujarBase();
    plano.recta(Number(A.porUnidad), Number(A.fijo), '#1d5842', 3);
    plano.recta(Number(B.porUnidad), Number(B.fijo), '#c62828', 3);
    if (xCruce !== null && xCruce >= 0 && xCruce <= max) plano.punto(xCruce, fa(xCruce), '#c9a227', `Cruce: ${num(xCruce)}`, 7);
    plano.segmento(xa, 0, xa, ymax, '#0d47a1', 1.5, [4, 4]);
    plano.punto(xa, fa(xa), '#1d5842');
    plano.punto(xa, fb(xa), '#c62828');
    const va = fa(xa); const vb = fb(xa);
    const mejor = va < vb ? A.nombre : vb < va ? B.nombre : null;
    salida.innerHTML = `Con <strong>${num(xa)}</strong> ${esc((b.x || 'unidades').toLowerCase())}: ${esc(A.nombre)} cuesta <strong>${esc(pesos(va))}</strong> y ${esc(B.nombre)} cuesta <strong>${esc(pesos(vb))}</strong>. `
      + (mejor ? `Conviene el <strong>${esc(mejor)}</strong>, ahorras ${esc(pesos(Math.abs(va - vb)))}.` : 'Los 2 planes cuestan lo mismo.')
      + (xCruce !== null && xCruce >= 0 ? `<br>Las rectas se cruzan en ${esc(num(xCruce))}: ahí los planes valen ${esc(pesos(fa(xCruce)))}.` : '');
  }
  const d = deslizador(b.x || 'x', 0, max, 1, xa, (v) => { xa = v; dibujar(); });
  const w = h('div', { class: 'widget' }, cabeza('grafica', 'Compara y decide'), d.el, canvas, leyenda, salida);
  requestAnimationFrame(dibujar);
  return w;
};

R.reto = (b, ctx) => {
  const niveles = b.niveles || [];
  const w = h('div', { class: 'widget' });
  const previa = respuestaDe(ctx.pub.id, b.id);
  let nivel = previa ? Math.min(previa.puntaje, niveles.length) : 0;
  function dibujar() {
    w.innerHTML = '';
    w.append(cabeza('trofeo', 'Reto Recta Viva', h('span', { class: 'etiqueta' }, `Nivel ${Math.min(nivel + 1, niveles.length)} de ${niveles.length}`)));
    w.append(h('div', { class: 'niveles', 'aria-hidden': 'true' }, niveles.map((_, i) => h('span', { class: i < nivel ? 'hecho' : i === nivel ? 'actual' : '' }))));
    if (nivel >= niveles.length) {
      w.append(h('div', { class: 'meta' }, h('div', { class: 'trofeo', 'aria-hidden': 'true' }, '🏆'),
        h('h3', {}, '¡Superaste el reto Recta Viva!'),
        h('p', {}, 'Pasaste por el enunciado, la tabla, la ecuación y la gráfica. Ahora elabora tu producto y tu portafolio.'),
        h('button', { class: 'boton boton--claro', type: 'button', onclick: () => { nivel = 0; dibujar(); } }, 'Jugar de nuevo')));
      return;
    }
    const n = niveles[nivel];
    const retro = h('div');
    const avanzar = h('button', { class: 'boton boton--bandera', type: 'button', hidden: true, onclick: () => { nivel++; dibujar(); } }, nivel + 1 >= niveles.length ? 'Terminar el reto' : 'Siguiente nivel');
    const acierto = () => {
      retro.className = 'retro retro--bien';
      retro.innerHTML = `<strong>¡Nivel superado!</strong> ${esc(n.explicacion || '')}`;
      avanzar.hidden = false;
      guardarRespuesta(ctx.pub.id, b.id, nivel + 1, niveles.length);
    };
    const fallo = () => {
      retro.className = 'retro retro--pista';
      retro.innerHTML = `<strong>Pista:</strong> ${esc(n.pista || 'Revisa tus cálculos.')}`;
    };
    let respuesta;
    if (n.tipo === 'opcion') {
      const botones = (n.opciones || []).map((op, j) => h('button', { class: 'opcion', type: 'button' }, h('span', { class: 'opcion__letra' }, 'ABCD'[j]), h('span', {}, op)));
      botones.forEach((bt, j) => bt.addEventListener('click', () => {
        if (j === Number(n.respuesta)) { bt.classList.add('correcta'); botones.forEach((x) => { x.disabled = true; }); acierto(); } else { bt.classList.add('incorrecta'); bt.disabled = true; fallo(); }
      }));
      respuesta = h('div', { class: 'opciones' }, botones);
    } else {
      const entrada = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Tu respuesta' });
      const comprobar = () => {
        const v = leerNumero(entrada.value);
        if (Math.abs(v - Number(n.respuesta)) <= (Number(n.tolerancia) || 0.001)) { entrada.disabled = true; acierto(); } else fallo();
      };
      entrada.addEventListener('keydown', (e) => { if (e.key === 'Enter') comprobar(); });
      respuesta = h('div', { class: 'fila-respuesta' }, entrada, h('button', { class: 'boton', type: 'button', onclick: comprobar }, 'Comprobar'));
    }
    w.append(h('div', { class: 'nivel' }, h('h4', {}, n.titulo || `Nivel ${nivel + 1}`), h('p', {}, n.enunciado), respuesta, retro, h('div', { class: 'botones', style: { marginTop: '.6rem' } }, avanzar)));
  }
  dibujar();
  return w;
};

R.encuesta = (b, ctx) => {
  const w = h('div', { class: 'widget encuesta' });
  function dibujar() {
    w.innerHTML = '';
    const previa = respuestaDe(ctx.pub.id, b.id);
    const elegida = previa && previa.opcion !== null && previa.opcion !== undefined ? Number(previa.opcion) : -1;
    w.append(cabeza('encuesta', b.pregunta || 'Encuesta', elegida >= 0 ? h('span', { class: 'etiqueta etiqueta--ok' }, 'Respondida') : null));
    w.append(h('div', { class: 'opciones' }, (b.opciones || []).map((op, j) => h('button', {
      class: `opcion${j === elegida ? ' elegida' : ''}`, type: 'button',
      onclick: async () => {
        if (esDocente()) { ctx.toast('Vista del docente: los estudiantes responden aquí.'); return; }
        await guardarRespuesta(ctx.pub.id, b.id, 0, 0, { opcion: j });
        ctx.toast('¡Gracias! Tu respuesta quedó guardada.');
        dibujar();
      },
    }, h('span', { class: 'opcion__letra' }, j === elegida ? '✓' : String(j + 1)), h('span', {}, op)))));
  }
  dibujar();
  return w;
};

R.entrega = (b, ctx) => {
  const w = h('div', { class: 'widget' });
  function dibujar() {
    w.innerHTML = '';
    const previa = entregaDe(ctx.pub.id, b.id);
    w.append(cabeza('subir', 'Entrega al docente', previa ? h('span', { class: `etiqueta ${previa.revisada ? 'etiqueta--ok' : 'etiqueta--pendiente'}` }, previa.revisada ? 'Revisada' : 'Enviada') : null));
    w.append(h('div', { html: md(b.instrucciones) }));
    if (previa) {
      const caja = h('div', { class: 'entrega-previa' },
        h('strong', {}, 'Tu entrega: '), previa.texto ? h('span', {}, previa.texto) : null,
        previa.archivo_nombre ? h('div', {}, h('button', { class: 'boton boton--texto', type: 'button', onclick: () => abrirArchivoEntrega(previa.id).catch((e) => ctx.toast(e.message, true)) }, `Ver archivo: ${previa.archivo_nombre}`)) : null);
      if (previa.revisada) {
        caja.append(h('div', { class: 'retro-docente' }, h('strong', {}, 'Retroalimentación del docente'), previa.valoracion ? h('div', {}, `Valoración: ${previa.valoracion}`) : null, previa.retro ? h('div', {}, previa.retro) : null));
      }
      w.append(caja);
    }
    if (esDocente() || ctx.vistaPrevia) {
      w.append(h('p', { class: 'nota-datos' }, 'Vista del docente: aquí los estudiantes escriben su respuesta y adjuntan archivos. Las entregas llegan al panel docente.'));
      return;
    }
    const area = h('textarea', { placeholder: 'Escribe aquí tu respuesta', maxlength: 5000, 'aria-label': 'Tu respuesta' }, previa ? previa.texto || '' : '');
    const archivo = b.permiteArchivo ? h('input', { type: 'file', accept: 'image/*,application/pdf,audio/*,video/mp4', 'aria-label': 'Adjuntar archivo' }) : null;
    const info = h('div', { class: 'archivo-elegido' });
    if (archivo) archivo.addEventListener('change', () => { info.textContent = archivo.files[0] ? `Archivo elegido: ${archivo.files[0].name}` : ''; });
    const mensaje = h('div');
    const enviar = h('button', { class: 'boton', type: 'submit' }, previa ? 'Actualizar mi entrega' : 'Enviar al docente');
    const form = h('form', {},
      h('label', { class: 'campo' }, h('span', {}, 'Tu respuesta'), area),
      archivo ? h('label', { class: 'campo' }, h('span', {}, 'Adjuntar foto, PDF o audio (opcional, máximo 5 MB)'), archivo, info) : null,
      mensaje, h('div', { class: 'botones' }, enviar));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      enviar.disabled = true;
      enviar.textContent = 'Enviando…';
      mensaje.className = ''; mensaje.textContent = '';
      try {
        const cuerpo = { publicacion_id: ctx.pub.id, bloque: b.id, texto: area.value.trim() };
        if (archivo && archivo.files[0]) cuerpo.archivo = await prepararArchivo(archivo.files[0]);
        const r = await pedir('POST', '/api/entregas', cuerpo);
        const lista = estado.yo.entregas.filter((e) => !(e.publicacion_id === ctx.pub.id && e.bloque === b.id));
        lista.unshift({ id: r.id, publicacion_id: ctx.pub.id, bloque: b.id, texto: cuerpo.texto, archivo_nombre: cuerpo.archivo ? cuerpo.archivo.nombre : previa && previa.archivo_nombre, revisada: null, creada: new Date().toISOString() });
        estado.yo.entregas = lista;
        ctx.toast('Tu entrega llegó al docente.');
        dibujar();
      } catch (e) {
        mensaje.className = 'error-form';
        mensaje.textContent = e.message;
        enviar.disabled = false;
        enviar.textContent = 'Intentar de nuevo';
      }
    });
    w.append(form);
  }
  dibujar();
  return w;
};

// ---------- Interfaz pública ----------
export const TIPOS_EVALUABLES = ['quiz', 'reto', 'interceptos', 'encuesta', 'entrega'];

export function actividadesDe(pub) {
  return (pub.bloques || []).filter((b) => TIPOS_EVALUABLES.includes(b.tipo) || (b.tipo === 'modelador' && b.total));
}

export function progresoPub(pub) {
  const lista = actividadesDe(pub);
  const hechas = lista.filter((b) => (b.tipo === 'entrega' ? entregaDe(pub.id, b.id) : respuestaDe(pub.id, b.id))).length;
  return { hechas, total: lista.length, porcentaje: lista.length ? Math.round((hechas / lista.length) * 100) : 0 };
}

export function renderBloques(pub, contenedor, ctx) {
  const c = { pub, ...ctx };
  for (const b of pub.bloques || []) {
    const fn = R[b.tipo];
    let el;
    try {
      el = fn ? fn(b, c) : h('div', { class: 'vacio' }, `Bloque de tipo ${b.tipo} no disponible.`);
    } catch (e) {
      console.error(e);
      el = h('div', { class: 'vacio' }, 'Este bloque no se pudo mostrar.');
    }
    contenedor.append(h('section', { class: `bloque bloque--${b.tipo}` }, el));
  }
}
