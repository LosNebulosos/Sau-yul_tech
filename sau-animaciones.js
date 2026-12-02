/* =========================================================================
 * Sau Yul Tech · Animaciones al desplazarse y franja clara de presentación
 * Solo afecta a la presentación del sitio público; no toca datos ni lógica.
 * ========================================================================= */
(function () {
  'use strict';

  // Franja clara: agrupa "¿Qué es Sau Yul Tech?" y "Nuestro propósito" en una banda de tono arena.
  function crearFranjaClara() {
    const cont = document.querySelector('#view-public-home .info-page-container');
    if (!cont || cont.querySelector('.sy-franja-clara')) return;
    const cabecera = cont.querySelector(':scope > .info-header-center');
    const tarjeta = cont.querySelector(':scope > .info-banner-card');
    if (!cabecera || !tarjeta) return;
    const franja = document.createElement('div');
    franja.className = 'sy-franja-clara';
    cont.insertBefore(franja, cabecera);
    franja.appendChild(cabecera);
    franja.appendChild(tarjeta);
  }

  const SELECTORES = [
    '#publicContainerWrap .info-header-center',
    '#publicContainerWrap .info-banner-card',
    '#publicContainerWrap [class*="grid"] > *',
    '#publicContainerWrap [class*="cards"] > *',
    '#publicContainerWrap .photo-atmosphere-card',
    '#publicContainerWrap .ecosystem-integration-diagram',
    '#publicContainerWrap .info-page-container > div:not(.sy-franja-clara)',
    '#publicAppFooter .footer-top-grid > *',
    '#publicAppFooter .footer-bottom-bar'
  ].join(',');

  let observador = null;

  function prepararRevelado() {
    if (!('IntersectionObserver' in window)) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!observador) {
      observador = new IntersectionObserver((entradas) => {
        entradas.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('sy-visible');
            observador.unobserve(e.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    }
    const candidatos = Array.from(document.querySelectorAll(SELECTORES));
    const conjunto = new Set(candidatos);
    candidatos.forEach((el) => {
      if (el.classList.contains('sy-revelar')) return;
      // Si un ancestro ya se anima, este elemento no se anima por separado... salvo que sea un elemento de rejilla.
      let p = el.parentElement, anidado = false;
      while (p) { if (conjunto.has(p) && !el.parentElement.matches('[class*="grid"], [class*="cards"]')) { anidado = true; break; } p = p.parentElement; }
      if (anidado) return;
      // Un bloque que contiene rejillas animadas no se anima entero: se animan sus partes.
      if (el.querySelector('[class*="grid"] > *, [class*="cards"] > *') && !el.matches('[class*="grid"] > *, [class*="cards"] > *')) return;
      const hermanos = el.parentElement ? Array.from(el.parentElement.children).filter((h) => conjunto.has(h)) : [];
      const indice = Math.max(0, hermanos.indexOf(el));
      el.style.setProperty('--sy-retardo', (Math.min(indice, 5) * 90) + 'ms');
      el.classList.add('sy-revelar');
      observador.observe(el);
    });
  }

  // En pantallas angostas, la pestaña legal activa se desplaza a la vista.
  function centrarPestanaLegal() {
    if (typeof legalController === 'undefined' || legalController.__syCentrado) return;
    const original = legalController.switchTab.bind(legalController);
    legalController.switchTab = function (tab) {
      original(tab);
      // Se espera a que la ventana esté visible (al abrirla, la pestaña se elige antes de mostrarla).
      setTimeout(() => {
        const btn = document.getElementById('legalTabBtn-' + tab);
        const fila = btn && btn.parentElement;
        if (!fila || fila.scrollWidth <= fila.clientWidth) return;
        const rf = fila.getBoundingClientRect(), rb = btn.getBoundingClientRect();
        const destino = fila.scrollLeft + (rb.left - rf.left) - (rf.width - rb.width) / 2;
        fila.scrollLeft = Math.max(0, destino);
      }, 60);
    };
    legalController.__syCentrado = true;
  }

  // Respaldo por posición: si el observador tarda (pestañas en segundo plano, navegadores antiguos), igual se muestra.
  let pendienteRevision = null;
  function revisarPosiciones() {
    pendienteRevision = null;
    const alto = window.innerHeight || document.documentElement.clientHeight;
    document.querySelectorAll('.sy-revelar:not(.sy-visible)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top < alto - 30 && r.bottom > 0) {
        el.classList.add('sy-visible');
        if (observador) observador.unobserve(el);
      }
    });
  }
  function programarRevision() { if (!pendienteRevision) pendienteRevision = setTimeout(revisarPosiciones, 80); }
  window.addEventListener('scroll', programarRevision, { passive: true });
  window.addEventListener('resize', programarRevision);

  function iniciar() {
    if (!document.documentElement.classList.contains('demo-pecuario')) return;
    centrarPestanaLegal();
    crearFranjaClara();
    prepararRevelado();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
  window.addEventListener('hashchange', () => setTimeout(() => { prepararRevelado(); revisarPosiciones(); }, 60));
})();
