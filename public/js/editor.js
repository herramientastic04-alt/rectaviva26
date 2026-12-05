// Panel docente: resumen del curso, sesiones, editor de bloques, estudiantes, entregas, avisos y ajustes.
import { estado, pedir, subirArchivoDocente, abrirArchivoEntrega, reiniciarDemo } from './api.js';
import { h, renderBloques, idYoutube, actividadesDe, num } from './widgets.js';
import { modal, confirmar, fecha, relativo, cargando } from './ui.js';

let resumen = null;
let resumenT = 0;
let cambiosPendientes = false;
let util = { toast: () => {}, recargarPublicaciones: async () => {} };

export const hayCambiosSinGuardar = () => cambiosPendientes;
export const olvidarCambios = () => { cambiosPendientes = false; window.onbeforeunload = null; };
function marcarCambios() {
  cambiosPendientes = true;
  window.onbeforeunload = (e) => { e.preventDefault(); e.returnValue = ''; };
}

async function cargarResumen(forzar = false) {
  if (!forzar && resumen && Date.now() - resumenT < 2 * 60 * 1000) return resumen;
  resumen = await pedir('GET', '/api/docente/resumen');
  resumen.publicaciones = resumen.publicaciones.map((p) => ({ ...p, bloques: typeof p.bloques === 'string' ? JSON.parse(p.bloques) : p.bloques || [] }));
  resumenT = Date.now();
  return resumen;
}

async function trasCambioDeContenido() {
  await cargarResumen(true);
  try { await util.recargarPublicaciones(); } catch { /* la vista de estudiantes se actualizará luego */ }
}

const SECCIONES = [
  ['', 'Resumen'],
  ['sesiones', 'Sesiones'],
  ['estudiantes', 'Estudiantes'],
  ['entregas', 'Entregas'],
  ['avisos', 'Avisos'],
  ['ajustes', 'Ajustes'],
  ['usuarios', 'Usuarios y docentes', true],
];

export async function vistaDocente(app, partes, utilidades) {
  util = utilidades;
  const seccion = partes[0] || '';
  if (seccion === 'editar') return editor(app, partes[1]);
  cargando(app, 'Cargando el panel docente…');
  const r = await cargarResumen();
  const pendientes = r.entregas.filter((e) => !e.revisada).length;
  app.innerHTML = '';
  const contenido = h('div');
  app.append(h('div', { class: 'panel' },
    h('nav', { class: 'panel__menu', 'aria-label': 'Secciones del panel docente' },
      SECCIONES.filter(([, , soloAdmin]) => !soloAdmin || (estado.usuario && estado.usuario.es_admin)).map(([id, texto]) => h('a', { href: `#/docente${id ? `/${id}` : ''}`, class: id === seccion ? 'activo' : '' },
        h('span', {}, texto), id === 'entregas' && pendientes ? h('span', { class: 'contador' }, pendientes) : null))),
    contenido));
  const vistas = { '': vResumen, sesiones: vSesiones, estudiantes: vEstudiantes, entregas: vEntregas, avisos: vAvisos, ajustes: vAjustes };
  if (estado.usuario && estado.usuario.es_admin) vistas.usuarios = vUsuarios;
  await (vistas[seccion] || vResumen)(contenido, r);
}

// ---------- Cálculos ----------
function avanceEstudiante(r, usuarioId, pub) {
  const acts = actividadesDe(pub);
  const fila = r.respuestas.find((x) => x.usuario_id === usuarioId && x.publicacion_id === pub.id);
  const entregas = r.entregas.filter((e) => e.usuario_id === usuarioId && e.publicacion_id === pub.id).length;
  const hechas = Math.min(acts.length, (fila ? fila.hechos || 0 : 0) + entregas);
  return {
    hechas,
    total: acts.length,
    pct: fila && fila.total > 0 ? Math.round((fila.puntaje / fila.total) * 100) : null,
  };
}

function promedioEstudiante(r, usuarioId) {
  const filas = r.respuestas.filter((x) => x.usuario_id === usuarioId && x.total > 0);
  const p = filas.reduce((s, x) => s + x.puntaje, 0);
  const t = filas.reduce((s, x) => s + x.total, 0);
  return t ? Math.round((p / t) * 100) : null;
}

function barraMini(pct) {
  return h('span', { class: 'barra-mini' }, h('span', { style: { width: `${pct || 0}%` } }));
}

// ---------- Resumen ----------
function vResumen(c, r) {
  const activos = r.estudiantes.filter((e) => e.estado === 'activo').length;
  const pendientes = r.entregas.filter((e) => !e.revisada).length;
  const publicadas = r.publicaciones.filter((p) => p.publicada).length;
  const todos = r.respuestas.filter((x) => x.total > 0);
  const prom = todos.reduce((s, x) => s + x.total, 0) ? Math.round((todos.reduce((s, x) => s + x.puntaje, 0) / todos.reduce((s, x) => s + x.total, 0)) * 100) : 0;
  c.append(h('h1', {}, 'Panel docente'));
  if (estado.demo) c.append(h('div', { class: 'ok-form' }, 'Modo demostración: los cambios se guardan solo en este navegador.'));
  c.append(h('div', { class: 'cifras' },
    h('div', { class: 'cifra' }, h('strong', {}, `${activos} de ${r.estudiantes.length}`), h('span', {}, 'Estudiantes activos')),
    h('div', { class: 'cifra' }, h('strong', {}, pendientes), h('span', {}, 'Entregas por revisar')),
    h('div', { class: 'cifra' }, h('strong', {}, publicadas), h('span', {}, 'Sesiones publicadas')),
    h('div', { class: 'cifra' }, h('strong', {}, `${prom} %`), h('span', {}, 'Acierto promedio en ejercicios'))));

  const filas = r.publicaciones.map((p) => {
    const conAvance = r.estudiantes.filter((e) => avanceEstudiante(r, e.id, p).hechas > 0).length;
    const f = r.respuestas.filter((x) => x.publicacion_id === p.id && x.total > 0);
    const t = f.reduce((s, x) => s + x.total, 0);
    const pct = t ? Math.round((f.reduce((s, x) => s + x.puntaje, 0) / t) * 100) : null;
    const entregas = r.entregas.filter((e) => e.publicacion_id === p.id).length;
    return h('tr', {},
      h('td', {}, h('strong', {}, p.sesion || ''), ' ', p.titulo, p.publicada ? null : h('span', { class: 'etiqueta etiqueta--oculta', style: { marginLeft: '.3rem' } }, 'Oculta')),
      h('td', {}, `${conAvance} de ${r.estudiantes.length}`),
      h('td', {}, pct === null ? 'Sin datos' : [barraMini(pct), `${pct} %`]),
      h('td', {}, entregas));
  });
  c.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Avance por sesión'),
    h('div', { class: 'tabla-envoltura' }, h('table', { class: 'tabla' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Sesión'), h('th', {}, 'Estudiantes con avance'), h('th', {}, 'Acierto'), h('th', {}, 'Entregas'))),
      h('tbody', {}, filas)))));

  // Resultados de las encuestas (semáforo, autoevaluación y opinión).
  const bloquesEncuesta = [];
  for (const p of r.publicaciones) for (const b of p.bloques) if (b.tipo === 'encuesta') bloquesEncuesta.push({ p, b });
  if (bloquesEncuesta.length) {
    c.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Resultados de las encuestas'),
      bloquesEncuesta.map(({ p, b }) => {
        const datos = r.encuestas.filter((x) => x.publicacion_id === p.id && x.bloque === b.id);
        const total = datos.reduce((s, x) => s + x.n, 0);
        return h('div', { style: { marginBottom: '1rem' } },
          h('strong', {}, `${p.sesion || p.titulo}: ${b.pregunta}`),
          h('div', { class: 'resultados-encuesta' }, (b.opciones || []).map((op, j) => {
            const n = (datos.find((x) => Number(x.opcion) === j) || { n: 0 }).n;
            const pct = total ? Math.round((n / total) * 100) : 0;
            return h('div', {}, h('span', {}, op), h('span', { class: 'barra' }, h('span', { style: { width: `${pct}%` } })), h('strong', {}, n));
          })),
          h('small', { class: 'nota-datos' }, `${total} ${total === 1 ? 'respuesta' : 'respuestas'}`));
      })));
  }

  const apoyo = r.estudiantes.filter((e) => e.estado === 'activo').map((e) => ({ e, p: promedioEstudiante(r, e.id) }))
    .filter((x) => x.p === null || x.p < 60);
  c.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Estudiantes que pueden necesitar apoyo'),
    h('p', { class: 'nota-datos' }, 'Estudiantes activos sin ejercicios resueltos o con acierto menor al 60 %.'),
    apoyo.length ? h('ul', {}, apoyo.map((x) => h('li', {}, `${x.e.nombre}: ${x.p === null ? 'aún no resuelve ejercicios' : `${x.p} % de acierto`}`)))
      : h('div', { class: 'vacio' }, 'Todos los estudiantes activos van bien.')));
}

// ---------- Sesiones ----------
function vSesiones(c, r) {
  c.append(h('div', { class: 'seccion-titulo', style: { marginTop: 0 } }, h('h1', { style: { margin: 0 } }, 'Sesiones'),
    h('a', { class: 'boton boton--bandera', href: '#/docente/editar/nueva' }, 'Nueva sesión')));
  c.append(h('p', {}, 'Ordena, edita, oculta o elimina las sesiones. Las sesiones ocultas no las ven los estudiantes.'));
  const lista = h('ul', { class: 'lista-sesiones' });
  const pubs = [...r.publicaciones];
  async function mover(i, d) {
    const j = i + d;
    if (j < 0 || j >= pubs.length) return;
    [pubs[i], pubs[j]] = [pubs[j], pubs[i]];
    pintar();
    try {
      await pedir('POST', '/api/docente/orden', { ids: pubs.map((p) => p.id) });
      await trasCambioDeContenido();
    } catch (e) { util.toast(e.message, true); }
  }
  function pintar() {
    lista.innerHTML = '';
    pubs.forEach((p, i) => {
      lista.append(h('li', { style: { '--color': p.color } },
        h('div', { class: 'titulo' }, h('strong', {}, p.titulo), h('small', {}, `${p.sesion || 'Sin etiqueta'}. ${p.bloques.length} ${p.bloques.length === 1 ? 'bloque' : 'bloques'}, ${actividadesDe(p).length} ${actividadesDe(p).length === 1 ? 'actividad evaluable' : 'actividades evaluables'}. Actualizada ${relativo(p.actualizada)}`)),
        p.publicada ? h('span', { class: 'etiqueta etiqueta--ok' }, 'Publicada') : h('span', { class: 'etiqueta etiqueta--oculta' }, 'Oculta'),
        h('div', { class: 'botones' },
          h('button', { class: 'boton boton--claro boton--chico', type: 'button', 'aria-label': 'Subir', disabled: i === 0, onclick: () => mover(i, -1) }, '↑'),
          h('button', { class: 'boton boton--claro boton--chico', type: 'button', 'aria-label': 'Bajar', disabled: i === pubs.length - 1, onclick: () => mover(i, 1) }, '↓'),
          p.publicada ? h('a', { class: 'boton boton--claro boton--chico', href: `#/p/${p.id}` }, 'Ver') : null,
          h('a', { class: 'boton boton--chico', href: `#/docente/editar/${p.id}` }, 'Editar'),
          h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: async () => {
            try {
              await pedir('PUT', `/api/docente/publicaciones/${p.id}`, { ...p, publicada: !p.publicada });
              p.publicada = !p.publicada;
              await trasCambioDeContenido();
              pintar();
              util.toast(p.publicada ? 'La sesión ya es visible para los estudiantes.' : 'La sesión quedó oculta.');
            } catch (e) { util.toast(e.message, true); }
          } }, p.publicada ? 'Ocultar' : 'Publicar'),
          h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: async () => {
            if (!(await confirmar('Eliminar sesión', `Se eliminará la sesión ${p.titulo} con sus respuestas, entregas y comentarios. Esta acción no se puede deshacer.`, 'Eliminar', true))) return;
            try {
              await pedir('DELETE', `/api/docente/publicaciones/${p.id}`);
              pubs.splice(pubs.indexOf(p), 1);
              await trasCambioDeContenido();
              pintar();
              util.toast('Sesión eliminada.');
            } catch (e) { util.toast(e.message, true); }
          } }, 'Eliminar'))));
    });
    if (!pubs.length) lista.append(h('li', {}, 'No hay sesiones. Crea la primera.'));
  }
  pintar();
  c.append(lista);
}

// ---------- Editor de sesiones ----------
const MOMENTOS = ['Inicio', 'Desarrollo', 'Cierre', 'Trabajo autónomo'];
const TIPOS = {
  objetivo: { nombre: 'Objetivo de la sesión', campos: [['texto', 'Objetivo', 'area'], ['contenido', 'Contenido', 'texto'], ['duracion', 'Duración', 'texto']] },
  momento: { nombre: 'Momento de la clase', campos: [['nombre', 'Momento', 'select', MOMENTOS.map((m) => [m, m])], ['minutos', 'Minutos', 'numero'], ['texto', 'Indicaciones para el estudiante', 'area']] },
  texto: { nombre: 'Texto', campos: [['texto', 'Texto. Usa **palabra** para negrilla y empieza una línea con * para hacer listas.', 'area']] },
  aviso: { nombre: 'Aviso destacado', campos: [['estilo', 'Estilo', 'select', [['importante', 'Importante'], ['idea', 'Idea']]], ['texto', 'Texto', 'area']] },
  imagen: { nombre: 'Imagen', campos: [['url', 'Imagen', 'archivo', 'image/*'], ['alt', 'Descripción de la imagen para lectores de pantalla', 'texto'], ['pie', 'Pie de imagen', 'texto']] },
  video: { nombre: 'Video de YouTube', campos: [['youtube', 'Enlace del video de YouTube', 'texto'], ['titulo', 'Título del video', 'texto']] },
  pdf: { nombre: 'Documento PDF', campos: [['url', 'Archivo PDF', 'archivo', 'application/pdf'], ['titulo', 'Título del documento', 'texto']] },
  geogebra: { nombre: 'Laboratorio GeoGebra', campos: [['texto', 'Indicaciones', 'area'], ['comandos', 'Comandos de GeoGebra, uno por línea', 'lineas'], ['alto', 'Alto en píxeles', 'numero']] },
  quiz: { nombre: 'Ejercicios de selección con pistas', campos: [['titulo', 'Título', 'texto']], especial: 'quiz' },
  tabla: { nombre: 'Tabla dinámica', campos: [['x', 'Nombre de la variable x', 'texto'], ['y', 'Nombre de la variable y', 'texto'], ['fijo', 'Valor fijo b', 'numero'], ['porUnidad', 'Valor por unidad m', 'numero'], ['max', 'Valor máximo de x', 'numero'], ['moneda', 'Mostrar los valores en pesos', 'check']] },
  pendiente: { nombre: 'Explorador de la pendiente', campos: [['m', 'Pendiente inicial', 'numero'], ['b', 'Intercepto inicial', 'numero']] },
  dos_puntos: { nombre: 'Pendiente con 2 puntos', campos: [] },
  graficador: { nombre: 'Graficador paso a paso', campos: [['m', 'Pendiente inicial', 'numero'], ['b', 'Intercepto inicial', 'numero']] },
  interceptos: { nombre: 'Práctica de puntos de corte', campos: [] },
  modelador: { nombre: 'Modelador de situaciones', campos: [['titulo', 'Título', 'texto'], ['x', 'Nombre de la variable x', 'texto'], ['y', 'Nombre de la variable y', 'texto'], ['fijo', 'Valor fijo b', 'numero'], ['porUnidad', 'Valor por unidad m', 'numero'], ['max', 'Valor máximo de x', 'numero'], ['total', 'Valor total para la pregunta (opcional)', 'numero'], ['pregunta', 'Texto de la pregunta (opcional)', 'texto']] },
  comparador: { nombre: 'Comparador de 2 planes', campos: [['x', 'Nombre de la variable x', 'texto'], ['max', 'Valor máximo de x', 'numero'], ['a.nombre', 'Nombre de la opción A', 'texto'], ['a.fijo', 'Valor fijo de A', 'numero'], ['a.porUnidad', 'Valor por unidad de A', 'numero'], ['b.nombre', 'Nombre de la opción B', 'texto'], ['b.fijo', 'Valor fijo de B', 'numero'], ['b.porUnidad', 'Valor por unidad de B', 'numero']] },
  reto: { nombre: 'Reto por niveles', campos: [], especial: 'reto' },
  encuesta: { nombre: 'Encuesta o autoevaluación', campos: [['pregunta', 'Pregunta', 'texto'], ['opciones', 'Opciones, una por línea', 'lineas']] },
  entrega: { nombre: 'Entrega al docente', campos: [['instrucciones', 'Instrucciones', 'area'], ['permiteArchivo', 'Permitir adjuntar fotos, PDF o audio', 'check']] },
};
const NUEVOS = {
  objetivo: { texto: '', contenido: '', duracion: '120 minutos en la sala de informática y 60 minutos de trabajo autónomo' },
  momento: { nombre: 'Inicio', minutos: 20, texto: '' },
  texto: { texto: '' },
  aviso: { estilo: 'importante', texto: '' },
  imagen: { url: '', alt: '', pie: '' },
  video: { youtube: '', titulo: '' },
  pdf: { url: '', titulo: '' },
  geogebra: { texto: '', comandos: ['f(x)=2x+1'], alto: 420 },
  quiz: { titulo: 'Ejercicios', preguntas: [{ p: '', opciones: ['', ''], correcta: 0, pista: '', explicacion: '' }] },
  tabla: { x: 'x', y: 'y', fijo: 0, porUnidad: 1, max: 10, moneda: false },
  pendiente: { m: 1, b: 0 },
  dos_puntos: {},
  graficador: { m: 2, b: 1 },
  interceptos: {},
  modelador: { titulo: 'Modelo de la situación', x: 'x', y: 'y', fijo: 0, porUnidad: 1, max: 20, total: null },
  comparador: { x: 'x', max: 100, a: { nombre: 'Opción A', fijo: 10000, porUnidad: 200 }, b: { nombre: 'Opción B', fijo: 0, porUnidad: 500 } },
  reto: { niveles: [{ titulo: 'Nivel 1', enunciado: '', tipo: 'numero', respuesta: 0, tolerancia: 0.01, pista: '', explicacion: '' }] },
  encuesta: { pregunta: '', opciones: ['Sí', 'No'] },
  entrega: { instrucciones: '', permiteArchivo: true },
};
const COLORES = ['#1d5842', '#2e7d32', '#00796b', '#6a1b9a', '#0d47a1', '#c62828', '#ef6c00', '#5d4037'];

const leerRuta = (o, ruta) => ruta.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function escribirRuta(o, ruta, v) {
  const ks = ruta.split('.');
  let x = o;
  ks.slice(0, -1).forEach((k) => { x[k] ??= {}; x = x[k]; });
  x[ks[ks.length - 1]] = v;
}
const nuevoId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function campoEditor(obj, [ruta, etiqueta, tipo, extra]) {
  const valor = leerRuta(obj, ruta);
  const cambio = (v) => { escribirRuta(obj, ruta, v); marcarCambios(); };
  if (tipo === 'check') {
    const i = h('input', { type: 'checkbox' });
    i.checked = Boolean(valor);
    i.addEventListener('change', () => cambio(i.checked));
    return h('label', { class: 'check' }, i, h('span', {}, etiqueta));
  }
  let entrada;
  if (tipo === 'area') {
    entrada = h('textarea', {}, valor ?? '');
    entrada.addEventListener('input', () => cambio(entrada.value));
  } else if (tipo === 'lineas') {
    entrada = h('textarea', { style: { minHeight: '80px' } }, Array.isArray(valor) ? valor.join('\n') : valor ?? '');
    entrada.addEventListener('input', () => cambio(entrada.value.split('\n').map((x) => x.trim()).filter(Boolean)));
  } else if (tipo === 'select') {
    entrada = h('select', {}, extra.map(([v, t]) => h('option', { value: v, selected: v === valor }, t)));
    entrada.addEventListener('change', () => cambio(entrada.value));
  } else if (tipo === 'numero') {
    entrada = h('input', { type: 'number', step: 'any', value: valor ?? '' });
    entrada.addEventListener('input', () => cambio(entrada.value === '' ? null : Number(entrada.value)));
  } else if (tipo === 'archivo') {
    const url = h('input', { type: 'text', value: valor ?? '', placeholder: 'Enlace del archivo o súbelo desde tu equipo' });
    url.addEventListener('input', () => { cambio(url.value.trim()); vista(); });
    const archivo = h('input', { type: 'file', accept: extra || '*', 'aria-label': `Subir ${etiqueta}` });
    const estadoSubida = h('small');
    const previa = h('div');
    const vista = () => {
      previa.innerHTML = '';
      const v = leerRuta(obj, ruta);
      if (v && String(extra).startsWith('image')) previa.append(h('img', { src: v, alt: '', style: { maxHeight: '120px', borderRadius: '8px', marginTop: '.4rem' } }));
    };
    archivo.addEventListener('change', async () => {
      const f = archivo.files[0];
      if (!f) return;
      estadoSubida.textContent = 'Subiendo…';
      try {
        const r = await subirArchivoDocente(f);
        url.value = r.url.startsWith('data:') ? `Archivo cargado: ${r.nombre}` : r.url;
        cambio(r.url);
        estadoSubida.textContent = 'Archivo cargado.';
        vista();
      } catch (e) {
        estadoSubida.textContent = e.message;
      }
    });
    vista();
    return h('div', { class: 'campo' }, h('span', {}, etiqueta), url, h('div', { class: 'subir' }, archivo, estadoSubida), previa,
      h('small', {}, 'Máximo 5 MB. Para videos usa YouTube.'));
  } else {
    entrada = h('input', { type: 'text', value: valor ?? '' });
    entrada.addEventListener('input', () => cambio(entrada.value));
  }
  return h('label', { class: 'campo' }, h('span', {}, etiqueta), entrada);
}

function editorQuiz(b) {
  const caja = h('div');
  function pintar() {
    caja.innerHTML = '';
    b.preguntas ??= [];
    b.preguntas.forEach((q, i) => {
      caja.append(h('div', { class: 'sub-tarjeta' },
        h('div', { class: 'sub-tarjeta__cabeza' }, h('span', {}, `Pregunta ${i + 1}`),
          h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: () => { b.preguntas.splice(i, 1); marcarCambios(); pintar(); } }, 'Quitar')),
        campoEditor(q, ['p', 'Enunciado', 'area']),
        campoEditor(q, ['opciones', 'Opciones de respuesta, una por línea', 'lineas']),
        campoIndice(q, 'correcta', 'Número de la opción correcta'),
        h('div', { class: 'fila-campos' }, campoEditor(q, ['pista', 'Pista si se equivoca', 'texto']), campoEditor(q, ['explicacion', 'Explicación al acertar', 'texto']))));
    });
    caja.append(h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: () => { b.preguntas.push({ p: '', opciones: ['', ''], correcta: 0, pista: '', explicacion: '' }); marcarCambios(); pintar(); } }, 'Agregar pregunta'));
  }
  pintar();
  return caja;
}

// Muestra la opción correcta contando desde 1 y la guarda contando desde 0.
function campoIndice(obj, clave, etiqueta) {
  const entrada = h('input', { type: 'number', min: 1, step: 1, value: (Number(obj[clave]) || 0) + 1, style: { maxWidth: '120px' } });
  entrada.addEventListener('input', () => { obj[clave] = Math.max(0, (Number(entrada.value) || 1) - 1); marcarCambios(); });
  return h('label', { class: 'campo' }, h('span', {}, etiqueta), entrada);
}

function editorReto(b) {
  const caja = h('div');
  function pintar() {
    caja.innerHTML = '';
    b.niveles ??= [];
    b.niveles.forEach((n, i) => {
      const tipo = h('select', {}, h('option', { value: 'numero', selected: n.tipo !== 'opcion' }, 'Respuesta numérica'), h('option', { value: 'opcion', selected: n.tipo === 'opcion' }, 'Selección de opciones'));
      tipo.addEventListener('change', () => { n.tipo = tipo.value; if (n.tipo === 'opcion') { n.opciones ??= ['', '']; n.respuesta = 0; } marcarCambios(); pintar(); });
      caja.append(h('div', { class: 'sub-tarjeta' },
        h('div', { class: 'sub-tarjeta__cabeza' }, h('span', {}, `Nivel ${i + 1}`),
          h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: () => { b.niveles.splice(i, 1); marcarCambios(); pintar(); } }, 'Quitar')),
        campoEditor(n, ['titulo', 'Título del nivel', 'texto']),
        campoEditor(n, ['enunciado', 'Enunciado', 'area']),
        h('label', { class: 'campo' }, h('span', {}, 'Tipo de respuesta'), tipo),
        n.tipo === 'opcion'
          ? [campoEditor(n, ['opciones', 'Opciones, una por línea', 'lineas']), campoIndice(n, 'respuesta', 'Número de la opción correcta')]
          : h('div', { class: 'fila-campos' }, campoEditor(n, ['respuesta', 'Respuesta correcta', 'numero']), campoEditor(n, ['tolerancia', 'Margen de error aceptado', 'numero'])),
        h('div', { class: 'fila-campos' }, campoEditor(n, ['pista', 'Pista', 'texto']), campoEditor(n, ['explicacion', 'Explicación al acertar', 'texto']))));
    });
    caja.append(h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: () => { b.niveles.push({ titulo: `Nivel ${b.niveles.length + 1}`, enunciado: '', tipo: 'numero', respuesta: 0, tolerancia: 0.01, pista: '', explicacion: '' }); marcarCambios(); pintar(); } }, 'Agregar nivel'));
  }
  pintar();
  return caja;
}

function resumenBloque(b) {
  const t = b.titulo || b.nombre || b.pregunta || b.texto || b.instrucciones || b.pie || '';
  return String(t).replace(/\*\*/g, '').slice(0, 70);
}

async function editor(app, idTexto) {
  cargando(app, 'Abriendo el editor…');
  const r = await cargarResumen();
  const nueva = idTexto === 'nueva';
  const original = nueva ? null : r.publicaciones.find((p) => p.id === Number(idTexto));
  if (!nueva && !original) {
    app.innerHTML = '';
    app.append(h('div', { class: 'tarjeta' }, h('h2', {}, 'La sesión no existe'), h('a', { class: 'boton', href: '#/docente/sesiones' }, 'Volver a las sesiones')));
    return;
  }
  const pub = nueva
    ? { titulo: '', sesion: `Sesión ${r.publicaciones.length + 1}`, resumen: '', portada: '', color: '#1d5842', publicada: true, bloques: [
      { id: nuevoId(), tipo: 'objetivo', ...structuredClone(NUEVOS.objetivo) },
      ...MOMENTOS.map((m, i) => ({ id: nuevoId() + i, tipo: 'momento', nombre: m, minutos: [20, 70, 30, 60][i], texto: '' }))] }
    : structuredClone(original);
  olvidarCambios();
  if (nueva) marcarCambios();
  let notificar = nueva;
  const abiertos = new Set();

  app.innerHTML = '';
  app.append(h('a', { class: 'volver', href: '#/docente/sesiones' }, '← Volver a las sesiones'));
  app.append(h('h1', {}, nueva ? 'Nueva sesión' : `Editar: ${original.titulo}`));

  const datos = h('section', { class: 'tarjeta' }, h('h2', {}, 'Datos de la sesión'),
    h('div', { class: 'fila-campos' }, campoEditor(pub, ['titulo', 'Título', 'texto']), campoEditor(pub, ['sesion', 'Etiqueta, por ejemplo Sesión 6', 'texto'])),
    campoEditor(pub, ['resumen', 'Resumen que aparece en la tarjeta y en el correo', 'area']),
    campoEditor(pub, ['portada', 'Imagen de portada', 'archivo', 'image/*']));
  const colores = h('div', { class: 'botones' });
  const pintarColores = () => {
    colores.innerHTML = '';
    COLORES.forEach((col) => colores.append(h('button', {
      type: 'button', 'aria-label': `Color ${col}`, onclick: () => { pub.color = col; marcarCambios(); pintarColores(); },
      style: { width: '34px', height: '34px', borderRadius: '50%', background: col, border: pub.color === col ? '4px solid #ffff00' : '2px solid #fff', boxShadow: '0 0 0 1px #bbb', cursor: 'pointer' },
    })));
  };
  pintarColores();
  const chkPub = campoEditor(pub, ['publicada', 'Visible para los estudiantes', 'check']);
  const chkNot = h('input', { type: 'checkbox' });
  chkNot.checked = notificar;
  chkNot.addEventListener('change', () => { notificar = chkNot.checked; });
  datos.append(h('div', { class: 'campo' }, h('span', {}, 'Color de la sesión'), colores), chkPub,
    h('label', { class: 'check' }, chkNot, h('span', {}, `Avisar a los estudiantes al guardar, dentro del aula${r.correo ? ' y por correo' : ''}`)));
  app.append(datos);

  const listaBloques = h('div');
  const seccionBloques = h('section', {}, h('h2', {}, 'Contenido de la sesión'),
    h('p', { class: 'nota-datos' }, 'Cada bloque se muestra en este orden. Usa los momentos para separar inicio, desarrollo, cierre y trabajo autónomo.'), listaBloques);
  app.append(seccionBloques);

  function pintarBloques() {
    listaBloques.innerHTML = '';
    pub.bloques.forEach((b, i) => {
      const def = TIPOS[b.tipo] || { nombre: b.tipo, campos: [] };
      const abierto = abiertos.has(b.id);
      const tarjeta = h('div', { class: `editor-bloque${abierto ? '' : ' cerrado'}` });
      const cab = h('div', { class: 'editor-bloque__cabeza' },
        h('button', { class: 'boton boton--texto boton--chico', type: 'button', 'aria-expanded': abierto ? 'true' : 'false', onclick: () => { if (abiertos.has(b.id)) abiertos.delete(b.id); else abiertos.add(b.id); pintarBloques(); } }, abierto ? '▾' : '▸'),
        h('strong', {}, `${i + 1}. ${def.nombre}`, h('small', { style: { fontWeight: 400, color: '#55665c', marginLeft: '.4rem' } }, resumenBloque(b))),
        h('button', { class: 'boton boton--claro boton--chico', type: 'button', 'aria-label': 'Subir bloque', disabled: i === 0, onclick: () => { [pub.bloques[i - 1], pub.bloques[i]] = [pub.bloques[i], pub.bloques[i - 1]]; marcarCambios(); pintarBloques(); } }, '↑'),
        h('button', { class: 'boton boton--claro boton--chico', type: 'button', 'aria-label': 'Bajar bloque', disabled: i === pub.bloques.length - 1, onclick: () => { [pub.bloques[i + 1], pub.bloques[i]] = [pub.bloques[i], pub.bloques[i + 1]]; marcarCambios(); pintarBloques(); } }, '↓'),
        h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: () => { const copia = { ...structuredClone(b), id: nuevoId() }; pub.bloques.splice(i + 1, 0, copia); abiertos.add(copia.id); marcarCambios(); pintarBloques(); } }, 'Duplicar'),
        h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: async () => {
          if (!(await confirmar('Quitar bloque', `¿Quitar el bloque ${def.nombre}?`, 'Quitar', true))) return;
          pub.bloques.splice(i, 1); marcarCambios(); pintarBloques();
        } }, 'Quitar'));
      const cuerpo = h('div', { class: 'editor-bloque__cuerpo' });
      if (abierto) {
        def.campos.forEach((c) => cuerpo.append(campoEditor(b, c)));
        if (def.especial === 'quiz') cuerpo.append(editorQuiz(b));
        if (def.especial === 'reto') cuerpo.append(editorReto(b));
        if (b.tipo === 'video') {
          const aviso = h('small', { class: 'nota-datos' }, 'Pega el enlace completo de YouTube o solo el código del video.');
          cuerpo.append(aviso);
          cuerpo.querySelector('input').addEventListener('change', (e) => {
            const id = idYoutube(e.target.value);
            if (id) { b.youtube = id; e.target.value = id; aviso.textContent = `Video reconocido: ${id}`; } else aviso.textContent = 'No se reconoce el enlace de YouTube.';
          });
        }
        if (!def.campos.length && !def.especial) cuerpo.append(h('p', { class: 'nota-datos' }, 'Este bloque interactivo no necesita configuración.'));
      }
      tarjeta.append(cab, cuerpo);
      listaBloques.append(tarjeta);
    });
  }
  pintarBloques();

  const tipoNuevo = h('select', { 'aria-label': 'Tipo de bloque' }, Object.entries(TIPOS).map(([k, v]) => h('option', { value: k }, v.nombre)));
  app.append(h('div', { class: 'tarjeta' }, h('h3', {}, 'Agregar un bloque'),
    h('div', { class: 'fila-respuesta' }, tipoNuevo, h('button', { class: 'boton boton--bandera', type: 'button', onclick: () => {
      const b = { id: nuevoId(), tipo: tipoNuevo.value, ...structuredClone(NUEVOS[tipoNuevo.value]) };
      pub.bloques.push(b);
      abiertos.add(b.id);
      marcarCambios();
      pintarBloques();
      listaBloques.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } }, 'Agregar'))));

  const previa = h('div', { class: 'vista-previa', hidden: true });
  app.append(previa);
  const msj = h('div');
  const guardar = h('button', { class: 'boton', type: 'button' }, 'Guardar sesión');
  const verPrevia = h('button', { class: 'boton boton--claro', type: 'button' }, 'Vista previa');
  verPrevia.addEventListener('click', () => {
    if (!previa.hidden) { previa.hidden = true; verPrevia.textContent = 'Vista previa'; return; }
    previa.innerHTML = '';
    previa.style.setProperty('--color', pub.color);
    previa.append(h('h2', {}, `Vista previa: ${pub.titulo || 'Sin título'}`));
    renderBloques({ ...pub, id: pub.id || 0 }, previa, { toast: util.toast, vistaPrevia: true });
    previa.hidden = false;
    verPrevia.textContent = 'Ocultar vista previa';
    previa.scrollIntoView({ behavior: 'smooth' });
  });
  guardar.addEventListener('click', async () => {
    msj.className = ''; msj.textContent = '';
    if (!String(pub.titulo || '').trim()) { msj.className = 'error-form'; msj.textContent = 'Escribe el título de la sesión.'; return; }
    guardar.disabled = true;
    guardar.textContent = 'Guardando…';
    try {
      const cuerpo = { titulo: pub.titulo, sesion: pub.sesion, resumen: pub.resumen, portada: pub.portada, color: pub.color, publicada: pub.publicada !== false, bloques: pub.bloques, notificar };
      const res = nueva ? await pedir('POST', '/api/docente/publicaciones', cuerpo) : await pedir('PUT', `/api/docente/publicaciones/${original.id}`, cuerpo);
      olvidarCambios();
      await trasCambioDeContenido();
      util.toast(res.avisados ? `Sesión guardada. Se avisó a ${res.avisados} estudiantes.` : 'Sesión guardada.');
      location.hash = '#/docente/sesiones';
    } catch (e) {
      msj.className = 'error-form'; msj.textContent = e.message;
      guardar.disabled = false;
      guardar.textContent = 'Guardar sesión';
    }
  });
  app.append(h('div', { class: 'barra-guardar' }, msj, h('div', { class: 'botones' }, guardar, verPrevia, h('a', { class: 'boton boton--texto', href: '#/docente/sesiones' }, 'Cancelar'))));
}

// ---------- Estudiantes ----------
function vEstudiantes(c, r) {
  c.append(h('h1', {}, 'Estudiantes'));
  c.append(h('section', { class: 'tarjeta', style: { borderLeft: '6px solid #92d050' } },
    h('h2', {}, 'Cómo ingresan los estudiantes'),
    h('p', {}, 'Comparte el enlace del aula y el código de la clase ', h('strong', {}, r.ajustes.codigo_clase), '. Cada estudiante puede crear su cuenta con su correo de Google o con cualquier correo y una clave.'),
    h('p', { style: { margin: 0 } }, 'Si los agregas aquí con su correo, no necesitan el código y reciben una invitación.')));

  const area = h('textarea', { placeholder: 'Ana Sofía Pérez, ana.perez@gmail.com\nLuis Carlos Díaz, luis.diaz@gmail.com', style: { minHeight: '120px' } });
  const invitar = h('input', { type: 'checkbox' });
  invitar.checked = r.correo;
  invitar.disabled = !r.correo;
  const msj = h('div');
  const agregar = h('button', { class: 'boton', type: 'button' }, 'Agregar estudiantes');
  agregar.addEventListener('click', async () => {
    const lista = area.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(.*?)[,;\t]\s*([^\s,;]+@[^\s,;]+)\s*$/);
      return m ? { nombre: m[1].trim(), email: m[2].trim() } : null;
    });
    const validas = lista.filter(Boolean);
    if (!validas.length) { msj.className = 'error-form'; msj.textContent = 'Escribe una línea por estudiante: nombre completo, coma y correo.'; return; }
    agregar.disabled = true;
    try {
      const res = await pedir('POST', '/api/docente/estudiantes', { lista: validas, invitar: invitar.checked });
      msj.className = 'ok-form';
      msj.textContent = `Agregados: ${res.agregados}. Ya existían: ${res.repetidos}.${res.invitados ? ` Invitaciones enviadas: ${res.invitados}.` : ''}${lista.length > validas.length ? ` Líneas sin correo válido: ${lista.length - validas.length}.` : ''}`;
      area.value = '';
      await cargarResumen(true);
      setTimeout(() => vistaRecargar('estudiantes'), 1500);
    } catch (e) { msj.className = 'error-form'; msj.textContent = e.message; }
    agregar.disabled = false;
  });
  c.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Agregar estudiantes'),
    h('p', { class: 'nota-datos' }, 'Pega una línea por estudiante con el nombre completo, una coma y el correo. Puedes copiarlas desde una hoja de cálculo.'),
    area,
    h('label', { class: 'check', style: { marginTop: '.6rem' } }, invitar, h('span', {}, r.correo ? 'Enviar invitación por correo' : 'Invitación por correo no disponible: configura el proveedor de correo en Netlify')),
    msj, agregar));

  const pubs = r.publicaciones.filter((p) => p.publicada);
  const filas = r.estudiantes.map((e) => {
    const prom = promedioEstudiante(r, e.id);
    let hechas = 0; let total = 0;
    pubs.forEach((p) => { const a = avanceEstudiante(r, e.id, p); hechas += a.hechas; total += a.total; });
    const pct = total ? Math.round((hechas / total) * 100) : 0;
    return h('tr', {},
      h('td', {}, h('strong', {}, e.nombre), h('br'), h('small', {}, [e.usuario, e.email].filter(Boolean).join(', '))),
      h('td', {}, h('span', { class: `etiqueta ${e.estado === 'activo' ? 'etiqueta--ok' : 'etiqueta--pendiente'}` }, e.estado === 'activo' ? 'Activo' : 'Invitado'), h('br'), h('small', {}, `Último ingreso: ${relativo(e.ultimo_ingreso)}`)),
      h('td', {}, barraMini(pct), `${pct} %`),
      h('td', {}, prom === null ? 'Sin datos' : `${prom} %`),
      h('td', {}, h('div', { class: 'botones' },
        h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: async () => {
          if (!(await confirmar('Clave temporal', `Se creará una clave temporal para ${e.nombre}.${r.correo ? ' También se le enviará por correo.' : ''}`, 'Crear clave'))) return;
          try {
            const res = await pedir('POST', `/api/docente/estudiantes/${e.id}/clave`, {});
            await modal('Clave temporal creada', h('div', {}, h('p', {}, `Entrega esta clave a ${e.nombre}:`), h('p', { class: 'formula' }, res.temporal), h('p', { class: 'nota-datos' }, 'El estudiante debe cambiarla en Mi perfil después de ingresar.')));
            await cargarResumen(true);
          } catch (err) { util.toast(err.message, true); }
        } }, 'Nueva clave'),
        h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: async () => {
          if (!(await confirmar('Eliminar estudiante', `Se eliminará la cuenta de ${e.nombre} con sus respuestas y entregas.`, 'Eliminar', true))) return;
          try {
            await pedir('DELETE', `/api/docente/estudiantes/${e.id}`);
            await cargarResumen(true);
            vistaRecargar('estudiantes');
            util.toast('Estudiante eliminado.');
          } catch (err) { util.toast(err.message, true); }
        } }, 'Eliminar'))));
  });
  c.append(h('section', { class: 'tarjeta' },
    h('div', { class: 'seccion-titulo', style: { marginTop: 0 } }, h('h2', { style: { margin: 0 } }, `Lista del curso (${r.estudiantes.length})`),
      h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: () => descargarCalificaciones(r) }, 'Descargar seguimiento en CSV')),
    r.estudiantes.length
      ? h('div', { class: 'tabla-envoltura' }, h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Estudiante'), h('th', {}, 'Estado'), h('th', {}, 'Avance'), h('th', {}, 'Acierto'), h('th', {}, 'Acciones'))),
        h('tbody', {}, filas)))
      : h('div', { class: 'vacio' }, 'Aún no hay estudiantes.')));
}

function vistaRecargar(seccion) {
  if (location.hash === `#/docente/${seccion}`) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = `#/docente/${seccion}`;
}

function descargarCalificaciones(r) {
  const pubs = r.publicaciones.filter((p) => p.publicada);
  const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const enc = ['Estudiante', 'Correo', 'Estado', ...pubs.flatMap((p) => [`${p.sesion || p.titulo} actividades`, `${p.sesion || p.titulo} acierto`]), 'Acierto general'];
  const filas = r.estudiantes.map((e) => [e.nombre, e.email || e.usuario || '', e.estado,
    ...pubs.flatMap((p) => { const a = avanceEstudiante(r, e.id, p); return [`${a.hechas} de ${a.total}`, a.pct === null ? '' : `${a.pct}`]; }),
    promedioEstudiante(r, e.id) ?? '']);
  const csv = '﻿' + [enc, ...filas].map((f) => f.map(celda).join(';')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: 'seguimiento_recta_viva.csv' });
  document.body.append(a);
  a.click();
  a.remove();
}

// ---------- Entregas ----------
function vEntregas(c, r) {
  c.append(h('h1', {}, 'Entregas de los estudiantes'));
  let filtro = 'pendientes';
  const filtros = h('div', { class: 'pestanas' });
  const lista = h('div');
  const VALORACIONES = ['Superior', 'Alto', 'Básico', 'Bajo'];
  function pintar() {
    filtros.innerHTML = '';
    [['pendientes', `Por revisar (${r.entregas.filter((e) => !e.revisada).length})`], ['todas', `Todas (${r.entregas.length})`]].forEach(([id, t]) =>
      filtros.append(h('button', { type: 'button', class: filtro === id ? 'activa' : '', onclick: () => { filtro = id; pintar(); } }, t)));
    lista.innerHTML = '';
    const visibles = r.entregas.filter((e) => filtro === 'todas' || !e.revisada);
    if (!visibles.length) { lista.append(h('div', { class: 'tarjeta vacio' }, filtro === 'pendientes' ? 'No hay entregas por revisar.' : 'Aún no hay entregas.')); return; }
    for (const e of visibles) {
      const pub = r.publicaciones.find((p) => p.id === e.publicacion_id);
      const bloque = pub ? pub.bloques.find((b) => b.id === e.bloque) : null;
      const val = h('select', {}, h('option', { value: '' }, 'Sin valoración'), VALORACIONES.map((v) => h('option', { value: v, selected: v === e.valoracion }, v)));
      const retro = h('textarea', { placeholder: 'Escribe una retroalimentación que oriente al estudiante', maxlength: 2000 }, e.retro || '');
      const boton = h('button', { class: 'boton', type: 'button' }, e.revisada ? 'Actualizar retroalimentación' : 'Guardar y avisar al estudiante');
      boton.addEventListener('click', async () => {
        boton.disabled = true;
        try {
          await pedir('PUT', `/api/docente/entregas/${e.id}`, { retro: retro.value, valoracion: val.value });
          Object.assign(e, { retro: retro.value, valoracion: val.value, revisada: new Date().toISOString() });
          util.toast(`Retroalimentación enviada a ${e.estudiante}.`);
          pintar();
        } catch (err) { util.toast(err.message, true); boton.disabled = false; }
      });
      lista.append(h('article', { class: 'tarjeta' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' } },
          h('div', {}, h('strong', {}, e.estudiante), h('br'), h('small', {}, `${e.titulo}. Enviada el ${fecha(e.creada)}`)),
          h('span', { class: `etiqueta ${e.revisada ? 'etiqueta--ok' : 'etiqueta--pendiente'}` }, e.revisada ? 'Revisada' : 'Por revisar')),
        bloque && bloque.instrucciones ? h('p', { class: 'nota-datos' }, `Consigna: ${bloque.instrucciones.slice(0, 160)}${bloque.instrucciones.length > 160 ? '…' : ''}`) : null,
        h('div', { class: 'entrega-previa' }, e.texto || h('em', {}, 'Sin texto'),
          e.archivo_nombre ? h('div', {}, h('button', { class: 'boton boton--texto boton--chico', type: 'button', onclick: () => abrirArchivoEntrega(e.id).catch((err) => util.toast(err.message, true)) }, `Abrir archivo: ${e.archivo_nombre}`)) : null),
        h('div', { class: 'fila-campos' }, h('label', { class: 'campo' }, h('span', {}, 'Valoración'), val)),
        h('label', { class: 'campo' }, h('span', {}, 'Retroalimentación'), retro),
        boton));
    }
  }
  pintar();
  c.append(filtros, lista);
}

// ---------- Avisos ----------
function vAvisos(c, r) {
  const asunto = h('input', { type: 'text', maxlength: 120, placeholder: 'Ejemplo: Mañana trabajamos en la sala de informática' });
  const mensaje = h('textarea', { maxlength: 3000, style: { minHeight: '140px' } });
  const msj = h('div');
  const enviar = h('button', { class: 'boton', type: 'button' }, 'Enviar aviso');
  enviar.addEventListener('click', async () => {
    enviar.disabled = true;
    try {
      const res = await pedir('POST', '/api/docente/aviso', { asunto: asunto.value, mensaje: mensaje.value });
      msj.className = 'ok-form';
      msj.textContent = `Aviso publicado en el aula.${r.correo ? ` Correos enviados: ${res.avisados}.` : ''}`;
      asunto.value = ''; mensaje.value = '';
    } catch (e) { msj.className = 'error-form'; msj.textContent = e.message; }
    enviar.disabled = false;
  });
  c.append(h('h1', {}, 'Avisos al curso'),
    h('section', { class: 'tarjeta' },
      h('p', {}, `El aviso aparece en la campana de notificaciones de todos los estudiantes${r.correo ? ' y llega a su correo si lo tienen activado' : ''}.`),
      h('label', { class: 'campo' }, h('span', {}, 'Asunto'), asunto),
      h('label', { class: 'campo' }, h('span', {}, 'Mensaje'), mensaje),
      msj, enviar));
}

// ---------- Ajustes ----------
function vAjustes(c, r) {
  const codigo = h('input', { type: 'text', value: r.ajustes.codigo_clase || '', maxlength: 30, style: { textTransform: 'uppercase' } });
  const curso = h('input', { type: 'text', value: r.ajustes.nombre_curso || '', maxlength: 80 });
  const abierto = h('input', { type: 'checkbox' });
  abierto.checked = r.ajustes.registro_abierto === 'si';
  const msj = h('div');
  const guardar = h('button', { class: 'boton', type: 'button' }, 'Guardar ajustes');
  guardar.addEventListener('click', async () => {
    try {
      await pedir('PUT', '/api/docente/ajustes', { codigo_clase: codigo.value, registro_abierto: abierto.checked, nombre_curso: curso.value });
      await cargarResumen(true);
      estado.config.curso = curso.value;
      estado.config.registroAbierto = abierto.checked;
      msj.className = 'ok-form'; msj.textContent = 'Ajustes guardados.';
    } catch (e) { msj.className = 'error-form'; msj.textContent = e.message; }
  });
  c.append(...[h('h1', {}, 'Ajustes del aula'),
    h('section', { class: 'tarjeta' },
      h('label', { class: 'campo' }, h('span', {}, 'Nombre del curso'), curso),
      h('label', { class: 'campo' }, h('span', {}, 'Código de la clase'), codigo, h('small', {}, 'Solo letras y números. Cámbialo si se comparte fuera del curso.')),
      h('label', { class: 'check' }, abierto, h('span', {}, 'Permitir que nuevos estudiantes creen su cuenta con el código')),
      msj, guardar),
    estado.usuario && estado.usuario.es_admin ? conexiones() : h('section', { class: 'tarjeta' }, h('h2', {}, 'Correo electrónico'),
      r.correo
        ? h('p', { class: 'ok-form' }, 'El envío de correos está activo. Los estudiantes reciben avisos de nuevas sesiones, retroalimentaciones y anuncios.')
        : h('p', {}, 'El envío de correos está desactivado. El aula funciona y las notificaciones aparecen en la campana. El docente administrador puede activarlo en esta misma sección.')),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Cuidado del servidor'),
      h('p', { style: { margin: 0 } }, `Las sesiones se sirven desde la caché de Netlify y solo se consulta la base de datos cuando guardas cambios. Cada navegador guarda una copia y se actualiza como máximo cada 10 minutos. Hay ${num(r.publicaciones.length)} sesiones y ${num(r.estudiantes.length)} estudiantes registrados.`)),
    estado.demo ? h('section', { class: 'tarjeta' }, h('h2', {}, 'Demostración'),
      h('button', { class: 'boton boton--peligro', type: 'button', onclick: async () => {
        if (!(await confirmar('Reiniciar la demostración', 'Se borrarán los datos de prueba de este navegador.', 'Reiniciar', true))) return;
        reiniciarDemo();
        location.hash = '#/ingresar';
        location.reload();
      } }, 'Reiniciar datos de demostración')) : null].filter(Boolean));
}

// ---------- Usuarios y docentes (solo administrador) ----------
async function vUsuarios(c, r) {
  c.append(h('h1', {}, 'Usuarios y docentes'));
  c.append(h('p', {}, 'Como administrador puedes crear cuentas de docentes y de estudiantes con su clave, restablecer claves y dar o quitar el permiso de administrador.'));

  const nombre = h('input', { type: 'text', maxlength: 80, placeholder: 'Nombres y apellidos' });
  const rol = h('select', {}, h('option', { value: 'docente' }, 'Docente'), h('option', { value: 'estudiante' }, 'Estudiante'));
  const email = h('input', { type: 'email', maxlength: 160, placeholder: 'Opcional' });
  const usuario = h('input', { type: 'text', maxlength: 30, autocapitalize: 'none', spellcheck: 'false', placeholder: 'Opcional, por ejemplo jjimenez' });
  const clave = h('input', { type: 'text', maxlength: 60, autocomplete: 'new-password', placeholder: 'Si la dejas vacía se crea una clave temporal' });
  const admin = h('input', { type: 'checkbox' });
  const etiquetaAdmin = h('label', { class: 'check' }, admin, h('span', {}, 'Dar permiso de administrador (puede crear usuarios)'));
  const enviar = h('input', { type: 'checkbox' });
  enviar.checked = r.correo;
  enviar.disabled = !r.correo;
  rol.addEventListener('change', () => { etiquetaAdmin.hidden = rol.value !== 'docente'; if (rol.value !== 'docente') admin.checked = false; });
  const msj = h('div');
  const crear = h('button', { class: 'boton', type: 'submit' }, 'Crear usuario');
  const form = h('form', { class: 'tarjeta' },
    h('h2', {}, 'Crear un usuario'),
    h('div', { class: 'fila-campos' },
      h('label', { class: 'campo' }, h('span', {}, 'Nombre completo'), nombre),
      h('label', { class: 'campo' }, h('span', {}, 'Tipo de cuenta'), rol)),
    h('div', { class: 'fila-campos' },
      h('label', { class: 'campo' }, h('span', {}, 'Correo'), email),
      h('label', { class: 'campo' }, h('span', {}, 'Usuario'), usuario, h('small', {}, 'Minúsculas, números y puntos, sin espacios. Sirve para entrar sin correo.'))),
    h('label', { class: 'campo' }, h('span', {}, 'Clave inicial'), clave, h('small', {}, 'Mínimo 8 caracteres. La persona verá un aviso para cambiarla al entrar.')),
    etiquetaAdmin,
    h('label', { class: 'check' }, enviar, h('span', {}, r.correo ? 'Enviar los datos de ingreso a su correo' : 'Envío por correo no disponible: configura el proveedor de correo en Netlify')),
    msj, crear);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    msj.className = ''; msj.textContent = '';
    crear.disabled = true;
    try {
      const res = await pedir('POST', '/api/admin/usuarios', {
        nombre: nombre.value, rol: rol.value, email: email.value, usuario: usuario.value,
        clave: clave.value, es_admin: admin.checked, enviar: enviar.checked && Boolean(email.value),
      });
      const datosIngreso = h('div', {},
        h('p', {}, `Cuenta de ${rol.value === 'docente' ? (admin.checked ? 'docente administrador' : 'docente') : 'estudiante'} creada para ${nombre.value.trim()}.`),
        usuario.value.trim() ? h('p', { style: { margin: '.2rem 0' } }, h('strong', {}, 'Usuario: '), usuario.value.trim().toLowerCase()) : null,
        email.value.trim() ? h('p', { style: { margin: '.2rem 0' } }, h('strong', {}, 'Correo: '), email.value.trim().toLowerCase()) : null,
        h('p', { class: 'formula' }, `Clave: ${res.clave}`),
        h('p', { class: 'nota-datos' }, res.enviado ? 'También se enviaron estos datos a su correo.' : 'Entrega estos datos a la persona. Al ingresar verá un aviso para cambiar la clave.'));
      await modal('Usuario creado', datosIngreso);
      form.reset();
      enviar.checked = r.correo;
      etiquetaAdmin.hidden = false;
      await cargarResumen(true);
      vistaRecargar('usuarios');
    } catch (e) {
      msj.className = 'error-form'; msj.textContent = e.message;
    }
    crear.disabled = false;
  });
  c.append(form);

  const lista = h('div', {}, h('div', { class: 'vacio' }, 'Cargando docentes…'));
  c.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Docentes del aula'), lista,
    h('p', { class: 'nota-datos', style: { marginTop: '.8rem' } }, 'Los estudiantes se administran en la sección Estudiantes. Allí también aparecen los que crees desde aquí.')));
  let docentes = [];
  try {
    docentes = (await pedir('GET', '/api/admin/usuarios')).docentes;
  } catch (e) {
    lista.innerHTML = '';
    lista.append(h('div', { class: 'error-form' }, e.message));
    return;
  }
  const yo = estado.usuario ? estado.usuario.id : 0;
  lista.innerHTML = '';
  lista.append(h('div', { class: 'tabla-envoltura' }, h('table', { class: 'tabla' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Docente'), h('th', {}, 'Permiso'), h('th', {}, 'Último ingreso'), h('th', {}, 'Acciones'))),
    h('tbody', {}, docentes.map((d) => h('tr', {},
      h('td', {}, h('strong', {}, d.nombre), d.id === yo ? h('span', { class: 'etiqueta', style: { marginLeft: '.3rem' } }, 'Tú') : null, h('br'),
        h('small', {}, [d.usuario ? `Usuario ${d.usuario}` : '', d.email || ''].filter(Boolean).join(', ') || 'Sin datos de ingreso')),
      h('td', {}, h('span', { class: `etiqueta ${d.es_admin ? 'etiqueta--ok' : ''}` }, d.es_admin ? 'Administrador' : 'Docente'),
        d.cambiar_clave ? [h('br'), h('small', {}, 'Clave temporal sin cambiar')] : null),
      h('td', {}, relativo(d.ultimo_ingreso)),
      h('td', {}, h('div', { class: 'botones' },
        h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: async () => {
          if (!(await confirmar('Clave temporal', `Se creará una clave temporal para ${d.nombre}.`, 'Crear clave'))) return;
          try {
            const res = await pedir('POST', `/api/admin/usuarios/${d.id}/clave`, {});
            await modal('Clave temporal creada', h('div', {}, h('p', {}, `Entrega esta clave a ${d.nombre}:`), h('p', { class: 'formula' }, res.temporal)));
            vistaRecargar('usuarios');
          } catch (err) { util.toast(err.message, true); }
        } }, 'Nueva clave'),
        d.id === yo ? null : h('button', { class: 'boton boton--claro boton--chico', type: 'button', onclick: async () => {
          try {
            await pedir('PUT', `/api/admin/usuarios/${d.id}`, { es_admin: !d.es_admin });
            util.toast(d.es_admin ? `${d.nombre} ya no es administrador.` : `${d.nombre} ahora es administrador.`);
            vistaRecargar('usuarios');
          } catch (err) { util.toast(err.message, true); }
        } }, d.es_admin ? 'Quitar administrador' : 'Hacer administrador'),
        d.id === yo ? null : h('button', { class: 'boton boton--peligro boton--chico', type: 'button', onclick: async () => {
          if (!(await confirmar('Eliminar docente', `Se eliminará la cuenta de ${d.nombre}. Las sesiones que creó se conservan.`, 'Eliminar', true))) return;
          try {
            await pedir('DELETE', `/api/admin/usuarios/${d.id}`);
            util.toast('Cuenta eliminada.');
            vistaRecargar('usuarios');
          } catch (err) { util.toast(err.message, true); }
        } }, 'Eliminar')))))))));
}

// Conexiones opcionales que configura el administrador sin entrar a Netlify.
function conexiones() {
  const caja = h('section', { class: 'tarjeta' }, h('h2', {}, 'Conexiones opcionales'), h('div', { class: 'vacio' }, 'Cargando…'));
  (async () => {
    let d;
    try { d = await pedir('GET', '/api/admin/integraciones'); } catch (e) { caja.lastChild.textContent = e.message; return; }
    caja.lastChild.remove();
    const google = h('input', { type: 'text', value: d.google_client_id || '', placeholder: 'Termina en .apps.googleusercontent.com', spellcheck: 'false' });
    const proveedor = h('select', {}, h('option', { value: 'brevo', selected: d.proveedor !== 'resend' }, 'Brevo (gratis hasta 300 correos al día)'), h('option', { value: 'resend', selected: d.proveedor === 'resend' }, 'Resend'));
    const claveApi = h('input', { type: 'password', autocomplete: 'off', placeholder: d.clave_guardada ? 'Guardada. Escribe otra solo si quieres cambiarla' : 'Pega aquí la clave de API' });
    const remitente = h('input', { type: 'email', value: d.correo_remitente || '', placeholder: 'Correo verificado en el proveedor' });
    const nombre = h('input', { type: 'text', value: d.nombre_remitente || '', maxlength: 80 });
    const estadoCorreo = h('p', { class: d.correo_activo ? 'ok-form' : 'nota-datos' }, d.correo_activo ? 'El envío de correos está activo.' : 'El envío de correos está desactivado. El aula funciona igual y los avisos llegan a la campana.');
    const msj = h('div');
    const guardar = h('button', { class: 'boton', type: 'button' }, 'Guardar conexiones');
    const quitar = d.clave_guardada ? h('button', { class: 'boton boton--peligro boton--chico', type: 'button' }, 'Quitar la clave de correo') : null;
    const enviarCambios = async (extra = {}) => {
      msj.className = ''; msj.textContent = '';
      try {
        const res = await pedir('PUT', '/api/admin/integraciones', { google_client_id: google.value.trim(), proveedor: proveedor.value, clave_api: claveApi.value.trim(), correo_remitente: remitente.value.trim(), nombre_remitente: nombre.value.trim(), ...extra });
        estado.config.googleClientId = google.value.trim();
        msj.className = 'ok-form';
        msj.textContent = `Conexiones guardadas.${res.correo_activo ? ' El correo quedó activo.' : ''}`;
        claveApi.value = '';
        setTimeout(() => vistaRecargar('ajustes'), 1200);
      } catch (e) { msj.className = 'error-form'; msj.textContent = e.message; }
    };
    guardar.addEventListener('click', () => enviarCambios());
    if (quitar) quitar.addEventListener('click', async () => {
      if (await confirmar('Quitar la clave de correo', 'El aula dejará de enviar correos. Las notificaciones seguirán en la campana.', 'Quitar', true)) enviarCambios({ quitar_clave: true, clave_api: '' });
    });
    const destino = h('input', { type: 'email', placeholder: 'Correo donde recibir la prueba' });
    const probar = h('button', { class: 'boton boton--claro', type: 'button', onclick: async () => {
      probar.disabled = true;
      try { await pedir('POST', '/api/admin/integraciones/prueba', { email: destino.value }); util.toast('Correo de prueba enviado. Revisa la bandeja de entrada y la carpeta de spam.'); } catch (e) { util.toast(e.message, true); }
      probar.disabled = false;
    } }, 'Enviar correo de prueba');
    caja.append(...[
      h('p', {}, 'Nada de esto es obligatorio. El aula funciona sin estas conexiones. Aquí se activan sin entrar a Netlify.'),
      h('h3', {}, 'Ingreso con Google'),
      h('label', { class: 'campo' }, h('span', {}, 'ID de cliente de Google'), google,
        h('small', {}, 'Se crea gratis en Google Cloud Console, en Credenciales, como ID de cliente OAuth de tipo Aplicación web. En Orígenes autorizados de JavaScript agrega la dirección de esta aula: ' + location.origin)),
      d.desde_entorno && d.desde_entorno.google ? h('p', { class: 'nota-datos' }, 'Hay un ID de Google definido en Netlify y ese tiene prioridad.') : null,
      h('h3', { style: { marginTop: '1rem' } }, 'Avisos por correo'),
      estadoCorreo,
      h('div', { class: 'fila-campos' }, h('label', { class: 'campo' }, h('span', {}, 'Proveedor'), proveedor), h('label', { class: 'campo' }, h('span', {}, 'Clave de API del proveedor'), claveApi)),
      h('div', { class: 'fila-campos' }, h('label', { class: 'campo' }, h('span', {}, 'Correo remitente'), remitente), h('label', { class: 'campo' }, h('span', {}, 'Nombre del remitente'), nombre)),
      h('p', { class: 'nota-datos' }, 'En Brevo: crea la cuenta, verifica el correo remitente en Senders y copia una clave en SMTP y API, API Keys. La clave queda guardada en el servidor y nunca se vuelve a mostrar en pantalla.'),
      d.desde_entorno && d.desde_entorno.correo ? h('p', { class: 'nota-datos' }, 'Hay datos de correo definidos en Netlify y esos tienen prioridad.') : null,
      msj, h('div', { class: 'botones' }, guardar, quitar),
      h('div', { class: 'fila-respuesta', style: { marginTop: '1rem' } }, destino, probar)].filter(Boolean));
  })();
  return caja;
}
