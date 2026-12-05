// Aplicación principal del aula virtual Recta Viva: rutas, ingreso, inicio, sesiones y perfil.
import { estado, iniciar, pedir, abrirSesion, cerrarSesion, esDocente, cargarPublicaciones, cargarYo, necesitaRefresco, reiniciarDemo, entregaDe, abrirArchivoEntrega } from './api.js';
import { h, esc, md, renderBloques, progresoPub, actividadesDe } from './widgets.js';
import { toast, confirmar, fecha, relativo, iniciales, cargando } from './ui.js';
import { vistaDocente, hayCambiosSinGuardar, olvidarCambios } from './editor.js';

const app = document.getElementById('app');
let rutaActual = '';

// ---------- Rutas ----------
async function enrutar() {
  const hash = location.hash || '#/inicio';
  if (hayCambiosSinGuardar() && !hash.startsWith('#/docente/editar')) {
    const salir = await confirmar('Cambios sin guardar', 'Tienes cambios sin guardar en la sesión que estás editando. ¿Quieres salir sin guardarlos?', 'Salir sin guardar', true);
    if (!salir) { history.replaceState(null, '', rutaActual); return; }
    olvidarCambios();
  }
  rutaActual = hash;
  const partes = hash.replace(/^#\/?/, '').split('/');
  const seccion = partes[0] || 'inicio';
  actualizarMenu(seccion);
  cerrarPanelNotificaciones();
  if (!estado.token && seccion !== 'ingresar') { location.hash = '#/ingresar'; return; }
  if (estado.token && seccion === 'ingresar') { location.hash = '#/inicio'; return; }
  window.scrollTo(0, 0);
  try {
    if (seccion === 'ingresar') return vistaIngresar();
    if (seccion === 'p') return await vistaSesion(Number(partes[1]));
    if (seccion === 'perfil') return await vistaPerfil();
    if (seccion === 'docente') {
      if (!esDocente()) { location.hash = '#/inicio'; return; }
      return await vistaDocente(app, partes.slice(1), { toast, recargarPublicaciones: () => cargarPublicaciones(true) });
    }
    return await vistaInicio();
  } catch (e) {
    console.error(e);
    app.innerHTML = '';
    app.append(h('div', { class: 'tarjeta' }, h('h2', {}, 'No pudimos cargar esta página'), h('p', {}, e.message || 'Intenta de nuevo en unos segundos.'),
      h('button', { class: 'boton', type: 'button', onclick: enrutar }, 'Intentar de nuevo')));
  } finally {
    app.focus({ preventScroll: true });
  }
}

function actualizarMenu(seccion) {
  const menu = document.getElementById('menu');
  menu.hidden = !estado.token;
  document.getElementById('enlaceDocente').hidden = !esDocente();
  const perfil = document.getElementById('enlacePerfil');
  if (estado.usuario) perfil.textContent = estado.usuario.nombre.split(' ')[0] || 'Mi perfil';
  menu.querySelectorAll('a[data-ruta]').forEach((a) => a.classList.toggle('activo', a.dataset.ruta === seccion));
  actualizarCampana();
}

// ---------- Notificaciones ----------
function actualizarCampana() {
  const cuenta = document.getElementById('cuentaNotificaciones');
  const n = estado.yo ? estado.yo.notificaciones.filter((x) => !x.leida).length : 0;
  cuenta.hidden = n === 0;
  cuenta.textContent = n > 9 ? '9+' : String(n);
}

function cerrarPanelNotificaciones() {
  document.getElementById('panelNotificaciones').hidden = true;
}

async function abrirNotificaciones() {
  const panel = document.getElementById('panelNotificaciones');
  if (!panel.hidden) { panel.hidden = true; return; }
  const lista = document.getElementById('listaNotificaciones');
  lista.innerHTML = '';
  const notis = estado.yo ? estado.yo.notificaciones : [];
  if (!notis.length) lista.append(h('li', { class: 'vacio' }, 'No tienes notificaciones.'));
  for (const n of notis) {
    lista.append(h('li', { class: n.leida ? '' : 'nueva' }, h('a', { href: n.enlace || '#/inicio' }, n.texto, h('small', {}, relativo(n.creada)))));
  }
  panel.hidden = false;
  if (notis.some((x) => !x.leida)) {
    notis.forEach((x) => { x.leida = true; });
    actualizarCampana();
    pedir('POST', '/api/notificaciones/leidas', {}).catch(() => {});
  }
}

// ---------- Ingreso ----------
let promesaGoogle = null;
function cargarGoogle() {
  promesaGoogle ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = res;
    s.onerror = () => { promesaGoogle = null; rej(new Error('Google no disponible')); };
    document.head.append(s);
  });
  return promesaGoogle;
}

async function botonGoogle(caja, obtenerCodigo, alError) {
  if (!estado.config.googleClientId) { caja.remove(); return; }
  try {
    await cargarGoogle();
    /* global google */
    google.accounts.id.initialize({
      client_id: estado.config.googleClientId,
      callback: async (resp) => {
        try {
          const d = await pedir('POST', '/api/auth/google', { credencial: resp.credential, codigo: obtenerCodigo() });
          await entrar(d);
        } catch (e) { alError(e); }
      },
    });
    caja.innerHTML = '';
    google.accounts.id.renderButton(caja, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'es', width: Math.min(320, caja.clientWidth || 300) });
  } catch {
    caja.textContent = 'El botón de Google no cargó. Revisa tu conexión o usa tu correo y clave.';
  }
}

async function entrar(datos) {
  abrirSesion(datos);
  try { await Promise.all([cargarYo(true), cargarPublicaciones()]); } catch (e) { console.warn(e); }
  toast(`Hola, ${datos.usuario.nombre.split(' ')[0]}. Bienvenido a Recta Viva.`);
  location.hash = '#/inicio';
}

function campo(etiqueta, entrada, ayuda) {
  return h('label', { class: 'campo' }, h('span', {}, etiqueta), entrada, ayuda ? h('small', {}, ayuda) : null);
}

function vistaIngresar(pestana = 'ingresar') {
  app.innerHTML = '';
  const bienvenida = h('section', { class: 'bienvenida-ingreso' },
    h('img', { class: 'escudo-grande', src: '/img/escudo.png', alt: 'Escudo de la Institución Educativa Palmasoriana' }),
    h('p', { style: { color: '#ffff00', fontWeight: '700', margin: '0 0 .3rem' } }, 'Institución Educativa Palmasoriana'),
    h('h1', {}, 'Bienvenido a Recta Viva'),
    h('p', {}, 'El aula virtual de matemáticas del grado noveno para aprender la función lineal con situaciones de Planeta Rica: el mototaxi, el recibo del agua, la finca y los planes del celular.'),
    h('ul', {},
      h('li', {}, '5 sesiones con momentos de inicio, desarrollo, cierre y trabajo autónomo.'),
      h('li', {}, 'Videos, guías en PDF, GeoGebra y ejercicios que te dan pistas.'),
      h('li', {}, 'Retos por niveles, entregas al docente y avisos en tu correo.')),
    h('p', { class: 'lema' }, 'Renacimos fortaleciendo un nuevo proceso educativo.'));

  const tarjeta = h('section', { class: 'tarjeta' });
  const pestanas = [['ingresar', 'Ingresar'], ['registro', 'Crear cuenta'], ['recuperar', 'Olvidé mi clave']];
  const barra = h('div', { class: 'pestanas', role: 'tablist' });
  const cuerpo = h('div');
  function mostrar(p) {
    barra.innerHTML = '';
    pestanas.forEach(([id, texto]) => barra.append(h('button', { type: 'button', role: 'tab', class: id === p ? 'activa' : '', 'aria-selected': id === p ? 'true' : 'false', onclick: () => mostrar(id) }, texto)));
    cuerpo.innerHTML = '';
    cuerpo.append(p === 'registro' ? formRegistro(mostrar) : p === 'recuperar' ? formRecuperar() : formIngreso(mostrar));
  }
  tarjeta.append(barra, cuerpo);
  if (estado.demo) {
    tarjeta.append(h('div', { class: 'demo-accesos' },
      h('strong', {}, 'Accesos de demostración'),
      h('p', { style: { fontSize: '.88rem', margin: '.3rem 0 .6rem' } }, 'Docente y estudiante usan la clave rectaviva. El administrador entra con el usuario docenteadmin y la clave recta12345. El código de la clase es RECTAVIVA901.'),
      h('div', { class: 'botones' },
        h('button', { class: 'boton boton--chico', type: 'button', onclick: () => entrarDemo('docenteadmin', 'recta12345') }, 'Entrar como administrador'),
        h('button', { class: 'boton boton--chico', type: 'button', onclick: () => entrarDemo('docente@demo.edu.co') }, 'Entrar como docente'),
        h('button', { class: 'boton boton--bandera boton--chico', type: 'button', onclick: () => entrarDemo('estudiante@demo.edu.co') }, 'Entrar como estudiante'))));
  }
  app.append(h('div', { class: 'ingreso' }, bienvenida, tarjeta));
  mostrar(pestana);
}

async function entrarDemo(email, clave = 'rectaviva') {
  try {
    await entrar(await pedir('POST', '/api/auth/ingreso', { email, clave }));
  } catch (e) { toast(e.message, true); }
}

function formIngreso(mostrar) {
  const email = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, placeholder: 'tucorreo@gmail.com o tu usuario' });
  const clave = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const msj = h('div');
  const boton = h('button', { class: 'boton', type: 'submit', style: { width: '100%' } }, 'Ingresar');
  const googleCaja = h('div', { class: 'google-caja' }, 'Cargando el botón de Google…');
  const form = h('form', {}, campo('Correo o usuario', email), campo('Clave', clave), msj, boton);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    boton.disabled = true;
    msj.className = ''; msj.textContent = '';
    try {
      await entrar(await pedir('POST', '/api/auth/ingreso', { email: email.value, clave: clave.value }));
    } catch (err) {
      msj.className = 'error-form'; msj.textContent = err.message;
      boton.disabled = false;
    }
  });
  const contenedor = h('div', {}, form);
  if (estado.config.googleClientId) {
    contenedor.append(h('div', { class: 'separador' }, 'o también'), googleCaja);
    setTimeout(() => botonGoogle(googleCaja, () => '', (err) => {
      if (err.codigo === 403) { mostrar('registro'); toast('Es tu primera vez: escribe el código de la clase y vuelve a tocar el botón de Google.', true); } else toast(err.message, true);
    }), 0);
  }
  contenedor.append(h('p', { style: { fontSize: '.88rem', marginTop: '1rem', color: '#55665c' } }, '¿Es tu primera vez? Toca Crear cuenta. Necesitas el código de la clase que te da tu docente.'));
  return contenedor;
}

function formRegistro() {
  const nombre = h('input', { type: 'text', autocomplete: 'name', required: true, maxlength: 80, placeholder: 'Nombres y apellidos' });
  const email = h('input', { type: 'email', autocomplete: 'email', required: true });
  const clave = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const codigo = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Ejemplo: RECTAVIVA901', style: { textTransform: 'uppercase' } });
  const msj = h('div');
  const boton = h('button', { class: 'boton', type: 'submit', style: { width: '100%' } }, 'Crear mi cuenta');
  if (!estado.config.registroAbierto) msj.append(h('div', { class: 'ok-form' }, 'El registro libre está cerrado. Solo pueden crear cuenta los estudiantes que el docente agregó con su correo.'));
  const form = h('form', {},
    campo('Nombre completo', nombre),
    campo('Correo', email, 'Puede ser tu correo de Google o cualquier otro correo que revises.'),
    campo('Crea una clave', clave, 'Mínimo 8 caracteres. No la compartas con nadie.'),
    campo('Código de la clase', codigo, 'Te lo da tu docente. Si el docente ya te agregó con tu correo, puedes dejarlo vacío.'),
    msj, boton);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    boton.disabled = true;
    msj.className = ''; msj.textContent = '';
    try {
      await entrar(await pedir('POST', '/api/auth/registro', { nombre: nombre.value, email: email.value, clave: clave.value, codigo: codigo.value }));
    } catch (err) {
      msj.className = 'error-form'; msj.textContent = err.message;
      boton.disabled = false;
    }
  });
  const contenedor = h('div', {}, form);
  if (estado.config.googleClientId) {
    const googleCaja = h('div', { class: 'google-caja' }, 'Cargando el botón de Google…');
    contenedor.append(h('div', { class: 'separador' }, 'o crea tu cuenta con Google'), h('p', { style: { fontSize: '.85rem', color: '#55665c', textAlign: 'center' } }, 'Escribe primero el código de la clase arriba.'), googleCaja);
    setTimeout(() => botonGoogle(googleCaja, () => codigo.value, (err) => toast(err.message, true)), 0);
  }
  return contenedor;
}

function formRecuperar() {
  const email = h('input', { type: 'email', autocomplete: 'email', required: true });
  const msj = h('div');
  const paso1 = h('form', {}, h('p', {}, 'Escribe tu correo. Te enviaremos un código de 6 números para crear una clave nueva.'), campo('Correo', email), msj,
    h('button', { class: 'boton', type: 'submit', style: { width: '100%' } }, 'Enviar código'));
  const codigo = h('input', { type: 'text', inputmode: 'numeric', maxlength: 6, required: true });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const msj2 = h('div');
  const paso2 = h('form', { hidden: true }, campo('Código recibido', codigo), campo('Clave nueva', nueva, 'Mínimo 8 caracteres.'), msj2,
    h('button', { class: 'boton', type: 'submit', style: { width: '100%' } }, 'Guardar clave e ingresar'));
  paso1.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await pedir('POST', '/api/auth/recuperar', { email: email.value });
      msj.className = 'ok-form'; msj.textContent = r.mensaje;
      paso2.hidden = false;
      if (!estado.config.correo && !estado.demo) msj.textContent += ' Si no llega, pide a tu docente una clave temporal.';
    } catch (err) { msj.className = 'error-form'; msj.textContent = err.message; }
  });
  paso2.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await entrar(await pedir('POST', '/api/auth/restablecer', { email: email.value, codigo: codigo.value, clave: nueva.value }));
    } catch (err) { msj2.className = 'error-form'; msj2.textContent = err.message; }
  });
  return h('div', {}, paso1, paso2);
}

// ---------- Inicio ----------
const NORMAS = [
  ['Respeto en cada mensaje', 'Escribe como hablarías frente a tus compañeros y tu docente. Aquí todas las voces valen.'],
  ['Mi cuenta es personal', 'No compartas tu clave ni entres con la cuenta de otra persona.'],
  ['Cuido mis datos', 'No publiques teléfonos, direcciones ni fotos de otras personas sin su permiso.'],
  ['Trabajo honesto', 'Tus entregas deben ser tuyas. Si alguien te ayudó, cuéntalo con orgullo.'],
  ['Pregunto sin miedo', 'El error es parte de aprender. Usa los comentarios para preguntar y ayudar a otros.'],
  ['Ahorro datos', 'Descarga las guías en PDF cuando tengas wifi y trabaja sin conexión en casa.'],
];

async function vistaInicio() {
  if (!estado.publicaciones.length) cargando(app, 'Cargando las sesiones…');
  await Promise.all([cargarPublicaciones(), cargarYo()]);
  actualizarCampana();
  app.innerHTML = '';
  const pubs = estado.publicaciones;
  const nombre = estado.usuario ? estado.usuario.nombre.split(' ')[0] : '';
  let hechas = 0; let total = 0;
  pubs.forEach((p) => { const r = progresoPub(p); hechas += r.hechas; total += r.total; });
  const pct = total ? Math.round((hechas / total) * 100) : 0;

  const portada = h('section', { class: 'portada-inicio' },
    h('div', {},
      h('p', { class: 'saludo' }, `Hola, ${nombre}`),
      h('h1', {}, 'Aprendamos la función lineal'),
      h('p', {}, `${estado.config.curso}. Recorre las sesiones en orden, mira los videos, resuelve los ejercicios con pistas y envía tus trabajos al docente.`),
      esDocente()
        ? h('div', { class: 'botones' }, h('a', { class: 'boton boton--bandera', href: '#/docente/editar/nueva' }, 'Nueva sesión'), h('a', { class: 'boton boton--claro', href: '#/docente' }, 'Panel docente'))
        : h('div', { class: 'progreso-global' },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '.9rem', marginBottom: '.3rem' } }, h('span', {}, 'Tu avance en el curso'), h('strong', {}, `${pct} %`)),
          h('div', { class: 'barra' }, h('span', { style: { width: `${pct}%` } })),
          h('small', {}, `${hechas} de ${total} actividades completadas`))),
    h('img', { src: '/img/recta_viva.svg', alt: 'Una recta que atraviesa el plano cartesiano sobre el paisaje de Planeta Rica' }));
  if (estado.yo && estado.yo.usuario.cambiar_clave) {
    app.append(h('div', { class: 'aviso aviso--importante', style: { marginBottom: '1rem' } },
      h('span', { class: 'aviso__icono', 'aria-hidden': 'true' }, '🔑'),
      h('div', {}, h('p', {}, h('strong', {}, 'Estás usando una clave temporal. '), 'Por seguridad, cámbiala por una clave que solo tú conozcas.'),
        h('a', { class: 'boton boton--chico', href: '#/perfil', style: { marginTop: '.5rem' } }, 'Cambiar mi clave'))));
  }
  app.append(portada);

  app.append(h('div', { class: 'seccion-titulo' }, h('h2', {}, 'Sesiones de aprendizaje'),
    esDocente() ? h('a', { class: 'boton boton--claro boton--chico', href: '#/docente/sesiones' }, 'Organizar sesiones') : null));
  if (!pubs.length) app.append(h('div', { class: 'tarjeta vacio' }, 'Todavía no hay sesiones publicadas.'));
  const rejilla = h('div', { class: 'rejilla rejilla--3' });
  for (const p of pubs) {
    const pr = progresoPub(p);
    rejilla.append(h('a', { class: 'sesion-tarjeta', href: `#/p/${p.id}`, style: { '--color': p.color } },
      h('div', { class: 'sesion-tarjeta__imagen' },
        p.portada ? h('img', { src: p.portada, alt: '', loading: 'lazy' }) : null,
        p.sesion ? h('span', { class: 'sesion-tarjeta__numero' }, p.sesion) : null),
      h('div', { class: 'sesion-tarjeta__cuerpo' },
        h('h3', {}, p.titulo),
        h('p', {}, p.resumen),
        h('div', { class: 'sesion-tarjeta__pie' },
          esDocente() ? h('span', {}, `${actividadesDe(p).length} ${actividadesDe(p).length === 1 ? 'actividad evaluable' : 'actividades evaluables'}`) : [
            h('div', { class: 'barra' }, h('span', { style: { width: `${pr.porcentaje}%`, background: p.color } })),
            h('span', {}, pr.total ? `${pr.hechas} de ${pr.total} ${pr.total === 1 ? 'actividad' : 'actividades'}` : 'Sesión de lectura'),
          ]))));
  }
  app.append(rejilla);

  app.append(h('section', { class: 'tarjeta', style: { marginTop: '1.4rem' } },
    h('h2', {}, 'Así trabajamos cada sesión'),
    h('div', { class: 'rejilla' },
      [['I', 'Inicio', 'Exploramos una situación de nuestro entorno y activamos lo que ya sabemos.'],
        ['D', 'Desarrollo', 'Manipulamos tablas, gráficas y ecuaciones con recursos interactivos y pistas.'],
        ['C', 'Cierre', 'Sintetizamos, nos autoevaluamos y compartimos en el muro de la clase.'],
        ['T', 'Trabajo autónomo', 'Repasamos en casa con los videos y las guías descargables.']]
        .map(([l, t, d]) => h('div', { class: 'momento', style: { margin: 0 } }, h('div', { class: 'momento__marca' }, l), h('div', {}, h('h2', {}, t), h('p', {}, d)))))));

  app.append(h('div', { class: 'seccion-titulo' }, h('h2', {}, 'Normas de convivencia digital')));
  app.append(h('div', { class: 'normas' }, NORMAS.map(([t, d]) => h('div', { class: 'norma' }, h('strong', {}, t), h('p', {}, d)))));

  app.append(h('section', { class: 'tarjeta', style: { marginTop: '1.4rem', borderLeft: '6px solid #ffff00' } },
    h('h2', {}, 'Aprendemos desde nuestro territorio'),
    h('p', {}, 'Nuestra comunidad se formó con familias que llegaron de muchas regiones y renacieron en Planeta Rica. Por eso las matemáticas de Recta Viva parten de lo que vivimos cada día: el valor de un viaje en mototaxi, el jornal de la finca, el recibo del agua, el vendedor de raspados y los planes del celular.'),
    h('p', { style: { margin: 0 } }, 'Fortaleza, Investigación y Progreso: los valores de nuestro escudo también guían este curso.')));
}

// ---------- Sesión ----------
const cacheComentarios = new Map();

async function vistaSesion(id) {
  if (!estado.publicaciones.length) cargando(app, 'Cargando la sesión…');
  await Promise.all([cargarPublicaciones(), cargarYo()]);
  const pubs = estado.publicaciones;
  const i = pubs.findIndex((p) => p.id === id);
  app.innerHTML = '';
  if (i < 0) {
    app.append(h('div', { class: 'tarjeta' }, h('h2', {}, 'Sesión no disponible'), h('p', {}, 'Puede que el docente la haya ocultado o eliminado.'), h('a', { class: 'boton', href: '#/inicio' }, 'Volver al inicio')));
    return;
  }
  const pub = pubs[i];
  const pr = progresoPub(pub);
  app.append(h('a', { class: 'volver', href: '#/inicio' }, '← Todas las sesiones'));
  app.append(h('header', { class: 'sesion-cabeza', style: { '--color': pub.color } },
    pub.sesion ? h('span', { class: 'etiqueta' }, pub.sesion) : null,
    h('h1', {}, pub.titulo),
    h('p', {}, pub.resumen),
    !esDocente() && pr.total ? h('div', { style: { marginTop: '.8rem', maxWidth: '360px', position: 'relative', zIndex: 1 } },
      h('div', { class: 'barra', style: { background: 'rgba(255,255,255,.3)' } }, h('span', { style: { width: `${pr.porcentaje}%`, background: '#ffff00' } })),
      h('small', {}, `${pr.hechas} de ${pr.total} actividades completadas`)) : null,
    esDocente() ? h('div', { class: 'botones', style: { marginTop: '.8rem', position: 'relative', zIndex: 1 } }, h('a', { class: 'boton boton--bandera boton--chico', href: `#/docente/editar/${pub.id}` }, 'Editar esta sesión')) : null));

  const momentos = pub.bloques.filter((b) => b.tipo === 'momento');
  if (momentos.length) {
    app.append(h('nav', { class: 'indice-momentos', 'aria-label': 'Momentos de la sesión' },
      momentos.map((m) => h('a', { href: `#momento-${m.id}`, onclick: (e) => { e.preventDefault(); document.getElementById(`momento-${m.id}`).scrollIntoView({ behavior: 'smooth' }); } }, m.nombre))));
  }
  const cuerpo = h('div', { style: { '--color': pub.color } });
  renderBloques(pub, cuerpo, { toast });
  app.append(cuerpo);

  const anterior = pubs[i - 1];
  const siguiente = pubs[i + 1];
  app.append(h('div', { class: 'botones', style: { justifyContent: 'space-between', margin: '1.5rem 0' } },
    anterior ? h('a', { class: 'boton boton--claro', href: `#/p/${anterior.id}` }, `← ${anterior.sesion || anterior.titulo}`) : h('span'),
    siguiente ? h('a', { class: 'boton', href: `#/p/${siguiente.id}` }, `${siguiente.sesion || siguiente.titulo} →`) : h('a', { class: 'boton', href: '#/inicio' }, 'Volver al inicio')));

  app.append(seccionComentarios(pub));
}

function seccionComentarios(pub) {
  const lista = h('div', {}, h('div', { class: 'vacio' }, 'Los comentarios se cargan al llegar aquí.'));
  const area = h('textarea', { maxlength: 800, placeholder: 'Escribe una pregunta, una idea o un ejemplo de tu entorno', 'aria-label': 'Nuevo comentario', style: { minHeight: '70px' } });
  const boton = h('button', { class: 'boton', type: 'submit' }, 'Publicar');
  const form = h('form', { style: { marginBottom: '.6rem' } }, area, h('div', { class: 'botones', style: { marginTop: '.5rem' } }, boton));
  const seccion = h('section', { class: 'comentarios tarjeta' }, h('h2', {}, 'Muro de la clase'), h('p', { class: 'nota-datos' }, 'Comparte lo que aprendiste y responde con respeto.'), form, lista);

  async function cargar(forzar = false) {
    const c = cacheComentarios.get(pub.id);
    if (!forzar && c && Date.now() - c.t < 2 * 60 * 1000) return pintar(c.lista);
    try {
      const d = await pedir('GET', `/api/comentarios?p=${pub.id}`);
      cacheComentarios.set(pub.id, { t: Date.now(), lista: d.comentarios });
      pintar(d.comentarios);
    } catch (e) {
      lista.innerHTML = '';
      lista.append(h('div', { class: 'vacio' }, e.message));
    }
  }
  function pintar(comentarios) {
    lista.innerHTML = '';
    if (!comentarios.length) { lista.append(h('div', { class: 'vacio' }, 'Sé el primero en comentar.')); return; }
    for (const c of comentarios) {
      const puedeBorrar = esDocente() || (estado.usuario && c.usuario_id === estado.usuario.id);
      lista.append(h('article', { class: 'comentario' },
        h('div', { class: `avatar${c.rol === 'docente' ? ' avatar--docente' : ''}`, 'aria-hidden': 'true' }, iniciales(c.nombre)),
        h('div', {},
          h('div', { class: 'comentario__cabeza' }, h('strong', {}, c.nombre), c.rol === 'docente' ? h('span', { class: 'etiqueta' }, 'Docente') : null, h('span', {}, relativo(c.creado)),
            puedeBorrar ? h('button', { class: 'boton boton--texto boton--chico', type: 'button', onclick: async () => {
              if (!(await confirmar('Eliminar comentario', '¿Seguro que quieres eliminar este comentario?', 'Eliminar', true))) return;
              try { await pedir('DELETE', `/api/comentarios/${c.id}`); cargar(true); } catch (e) { toast(e.message, true); }
            } }, 'Eliminar') : null),
          h('p', {}, c.texto))));
    }
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (area.value.trim().length < 2) return;
    boton.disabled = true;
    try {
      await pedir('POST', '/api/comentarios', { publicacion_id: pub.id, texto: area.value });
      area.value = '';
      await cargar(true);
    } catch (err) { toast(err.message, true); }
    boton.disabled = false;
  });
  // Solo se consulta la base de datos cuando el estudiante llega al muro.
  if ('IntersectionObserver' in window) {
    const obs = new IntersectionObserver((entradas) => {
      if (entradas.some((x) => x.isIntersecting)) { obs.disconnect(); cargar(); }
    }, { rootMargin: '200px' });
    obs.observe(seccion);
  } else cargar();
  return seccion;
}

// ---------- Perfil ----------
async function vistaPerfil() {
  await Promise.all([cargarYo(), cargarPublicaciones()]);
  app.innerHTML = '';
  const u = estado.usuario;
  app.append(h('h1', {}, 'Mi perfil'));

  const nombre = h('input', { type: 'text', value: u.nombre, maxlength: 80 });
  const avisos = h('input', { type: 'checkbox' });
  avisos.checked = estado.yo ? estado.yo.usuario.avisos_correo : true;
  const msj = h('div');
  const datos = h('form', { class: 'tarjeta' },
    h('h2', {}, 'Mis datos'),
    u.usuario ? h('p', { style: { margin: '0 0 .3rem' } }, h('strong', {}, 'Usuario: '), u.usuario) : null,
    u.email ? h('p', { style: { margin: '0 0 .3rem' } }, h('strong', {}, 'Correo: '), u.email) : null,
    h('p', {}, h('span', { class: 'etiqueta' }, u.rol === 'docente' ? (u.es_admin ? 'Docente administrador' : 'Docente') : `Estudiante ${u.grupo || ''}`)),
    campo('Nombre completo', nombre),
    h('label', { class: 'check' }, avisos, h('span', {}, 'Recibir en mi correo los avisos de nuevas sesiones, retroalimentaciones y anuncios')),
    msj, h('button', { class: 'boton', type: 'submit' }, 'Guardar cambios'));
  datos.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await pedir('POST', '/api/perfil', { nombre: nombre.value, avisos_correo: avisos.checked });
      estado.usuario.nombre = nombre.value.trim();
      if (estado.yo) estado.yo.usuario.avisos_correo = avisos.checked;
      abrirSesion({ token: estado.token, usuario: estado.usuario });
      await cargarYo(true);
      actualizarMenu('perfil');
      msj.className = 'ok-form'; msj.textContent = 'Tus datos quedaron guardados.';
    } catch (err) { msj.className = 'error-form'; msj.textContent = err.message; }
  });

  const actual = h('input', { type: 'password', autocomplete: 'current-password' });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const repetir = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const msj2 = h('div');
  const claves = h('form', { class: 'tarjeta' },
    h('h2', {}, 'Cambiar mi clave'),
    campo('Clave actual', actual, 'Si siempre entras con Google y nunca creaste clave, déjala vacía.'),
    h('div', { class: 'fila-campos' }, campo('Clave nueva', nueva), campo('Repite la clave nueva', repetir)),
    msj2, h('button', { class: 'boton', type: 'submit' }, 'Cambiar clave'));
  claves.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (nueva.value !== repetir.value) { msj2.className = 'error-form'; msj2.textContent = 'Las 2 claves nuevas no coinciden.'; return; }
    try {
      await pedir('POST', '/api/perfil/clave', { actual: actual.value, nueva: nueva.value });
      if (estado.yo) estado.yo.usuario.cambiar_clave = false;
      claves.reset();
      msj2.className = 'ok-form'; msj2.textContent = 'Tu clave quedó actualizada.';
    } catch (err) { msj2.className = 'error-form'; msj2.textContent = err.message; }
  });

  app.append(h('div', { class: 'rejilla' }, datos, claves));

  if (!esDocente()) {
    const filas = estado.publicaciones.map((p) => {
      const pr = progresoPub(p);
      return h('tr', {}, h('td', {}, h('a', { href: `#/p/${p.id}` }, `${p.sesion ? `${p.sesion}. ` : ''}${p.titulo}`)),
        h('td', {}, h('span', { class: 'barra-mini' }, h('span', { style: { width: `${pr.porcentaje}%` } })), `${pr.hechas} de ${pr.total}`));
    });
    app.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Mi avance'),
      h('div', { class: 'tabla-envoltura' }, h('table', { class: 'tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Sesión'), h('th', {}, 'Actividades'))), h('tbody', {}, filas)))));

    const entregas = estado.yo ? estado.yo.entregas : [];
    const titulo = (id) => (estado.publicaciones.find((p) => p.id === id) || {}).titulo || 'Sesión';
    app.append(h('section', { class: 'tarjeta' }, h('h2', {}, 'Mis entregas'),
      entregas.length ? entregas.map((e) => h('div', { class: 'entrega-previa' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' } },
          h('a', { href: `#/p/${e.publicacion_id}` }, h('strong', {}, titulo(e.publicacion_id))),
          h('span', { class: `etiqueta ${e.revisada ? 'etiqueta--ok' : 'etiqueta--pendiente'}` }, e.revisada ? 'Revisada' : 'Pendiente de revisión')),
        h('small', {}, `Enviada ${relativo(e.creada)}`),
        e.texto ? h('p', { style: { margin: '.3rem 0' } }, e.texto) : null,
        e.archivo_nombre ? h('button', { class: 'boton boton--texto boton--chico', type: 'button', onclick: () => abrirArchivoEntrega(e.id).catch((err) => toast(err.message, true)) }, `Ver archivo: ${e.archivo_nombre}`) : null,
        e.revisada ? h('div', { class: 'retro-docente' }, h('strong', {}, `Valoración: ${e.valoracion || 'sin valoración'}`), e.retro ? h('div', {}, e.retro) : null) : null))
        : h('div', { class: 'vacio' }, 'Todavía no has enviado entregas.')));
  }

  const salir = h('section', { class: 'tarjeta' }, h('h2', {}, 'Sesión'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton boton--peligro', type: 'button', onclick: () => { cerrarSesion(); toast('Cerraste tu sesión.'); location.hash = '#/ingresar'; } }, 'Cerrar sesión'),
      estado.demo ? h('button', { class: 'boton boton--claro', type: 'button', onclick: async () => {
        if (!(await confirmar('Reiniciar la demostración', 'Se borrarán los datos de prueba guardados en este navegador y volverá el contenido inicial.', 'Reiniciar', true))) return;
        reiniciarDemo();
        location.hash = '#/ingresar';
        location.reload();
      } }, 'Reiniciar datos de demostración') : null));
  app.append(salir);
}

// ---------- Arranque ----------
async function arrancar() {
  await iniciar();
  document.getElementById('avisoDemo').hidden = !estado.demo;
  document.getElementById('botonCampana').addEventListener('click', abrirNotificaciones);
  document.getElementById('cerrarNotificaciones').addEventListener('click', cerrarPanelNotificaciones);
  document.addEventListener('click', (e) => {
    const panel = document.getElementById('panelNotificaciones');
    if (!panel.hidden && !panel.contains(e.target) && !e.target.closest('#botonCampana')) panel.hidden = true;
  });
  window.addEventListener('hashchange', enrutar);
  // Al volver a la pestaña solo se refresca si pasaron 10 minutos: no hay consultas automáticas repetidas.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !estado.token || !necesitaRefresco()) return;
    try {
      await Promise.all([cargarPublicaciones(true), cargarYo(true)]);
      actualizarCampana();
      if ((location.hash || '#/inicio') === '#/inicio') vistaInicio();
    } catch { /* se intentará en la próxima visita */ }
  });
  enrutar();
}

arrancar();
