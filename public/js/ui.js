// Utilidades de interfaz: mensajes, ventanas de confirmación y fechas.
import { h } from './widgets.js';

let temporizador = null;
export function toast(mensaje, error = false) {
  const t = document.getElementById('toast');
  t.textContent = mensaje;
  t.className = `toast${error ? ' toast--error' : ''}`;
  t.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { t.hidden = true; }, error ? 6000 : 3500);
}

export function modal(titulo, contenido, botones = [{ texto: 'Cerrar', valor: null }]) {
  return new Promise((resolver) => {
    const anterior = document.activeElement;
    const cerrar = (valor) => {
      fondo.remove();
      document.removeEventListener('keydown', tecla);
      if (anterior && anterior.focus) anterior.focus();
      resolver(valor);
    };
    const tecla = (e) => { if (e.key === 'Escape') cerrar(null); };
    const caja = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
      h('h2', {}, titulo),
      typeof contenido === 'string' ? h('p', {}, contenido) : contenido,
      h('div', { class: 'botones', style: { marginTop: '1rem', justifyContent: 'flex-end' } },
        botones.map((b) => h('button', { class: `boton ${b.clase || ''}`, type: 'button', onclick: () => cerrar(b.valor) }, b.texto))));
    const fondo = h('div', { class: 'modal-fondo', onclick: (e) => { if (e.target === fondo) cerrar(null); } }, caja);
    document.body.append(fondo);
    document.addEventListener('keydown', tecla);
    const primero = caja.querySelector('input, textarea, button');
    if (primero) primero.focus();
  });
}

export function confirmar(titulo, mensaje, textoSi = 'Sí, continuar', peligro = false) {
  return modal(titulo, mensaje, [
    { texto: 'Cancelar', valor: false, clase: 'boton--claro' },
    { texto: textoSi, valor: true, clase: peligro ? 'boton--peligro' : '' },
  ]);
}

export function fecha(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('es-CO', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
}

export function relativo(iso) {
  if (!iso) return 'nunca';
  const seg = (Date.now() - new Date(iso).getTime()) / 1000;
  if (seg < 60) return 'ahora mismo';
  if (seg < 3600) { const m = Math.floor(seg / 60); return `hace ${m} ${m === 1 ? 'minuto' : 'minutos'}`; }
  if (seg < 86400) { const x = Math.floor(seg / 3600); return `hace ${x} ${x === 1 ? 'hora' : 'horas'}`; }
  if (seg < 7 * 86400) { const x = Math.floor(seg / 86400); return `hace ${x} ${x === 1 ? 'día' : 'días'}`; }
  return new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });
}

export function iniciales(nombre) {
  return String(nombre || '?').trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

export function cargando(contenedor, texto = 'Cargando…') {
  contenedor.innerHTML = '';
  contenedor.append(h('div', { class: 'cargando' }, texto));
}
