/**
 * Hero polish layer: preloader wiring, cursor-reactive ink glow,
 * and a subtle pointer-driven tilt on the headline.
 *
 * IMPORTANT: script.js dispatches `herofx:preload` (progress) and
 * `herofx:ready` (done) on window, but never touches the DOM itself —
 * this file is what actually updates the percentage and removes the
 * preloader overlay. If this file isn't loaded, the preloader panel
 * covers the hero forever, which reads as "the video isn't working"
 * even though the canvas underneath is drawing fine.
 */
(() => {
  'use strict';

  const preloader = document.getElementById('heroPreloader');
  const pctEl = document.getElementById('heroPreloaderPct');
  const cursorGlow = document.getElementById('heroCursorGlow');
  const heroSection = document.getElementById('itachiHero');
  const heading = document.querySelector('.scroll-hero__heading');

  const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fineHoverMQ = window.matchMedia('(hover: hover) and (pointer: fine)');

  // ---------------------------------------------------------------------
  // Preloader
  // ---------------------------------------------------------------------
  if (preloader) {
    if (reducedMotionMQ.matches) {
      // script.js skips the rAF/preload phase entirely under reduced
      // motion and draws frame 0 directly, so just clear the overlay.
      preloader.classList.add('is-hidden');
    } else {
      window.addEventListener('herofx:preload', (e) => {
        const { loaded, total } = e.detail || {};
        if (pctEl && total) {
          pctEl.textContent = String(Math.round((loaded / total) * 100));
        }
      });

      window.addEventListener('herofx:ready', () => {
        if (pctEl) pctEl.textContent = '100';
        // one frame so the "100" is visible before the wipe starts
        requestAnimationFrame(() => {
          preloader.classList.add('is-hidden');
        });
      }, { once: true });
    }
  }

  // ---------------------------------------------------------------------
  // Cursor-reactive ink glow + headline tilt — desktop with a precise
  // pointer only; skipped on touch devices and under reduced motion.
  // ---------------------------------------------------------------------
  if (!fineHoverMQ.matches || reducedMotionMQ.matches || !heroSection) return;

  let targetX = window.innerWidth / 2;
  let targetY = window.innerHeight / 2;
  let glowX = targetX;
  let glowY = targetY;
  let rafId = null;
  let active = false;

  const TILT_MAX_DEG = 5; // bold enough to read as reactive, not fidgety

  function loop() {
    // lerp toward the pointer so the blob trails slightly, rather than
    // snapping frame to frame — reads as weight, not a UI cursor.
    glowX += (targetX - glowX) * 0.12;
    glowY += (targetY - glowY) * 0.12;
    if (cursorGlow) {
      cursorGlow.style.transform = `translate(${glowX}px, ${glowY}px)`;
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (rafId == null) rafId = requestAnimationFrame(loop);
  }
  function stopLoop() {
    if (rafId != null) cancelAnimationFrame(rafId);
    rafId = null;
  }

  function onPointerMove(e) {
    targetX = e.clientX;
    targetY = e.clientY;

    if (!active) {
      active = true;
      if (cursorGlow) cursorGlow.style.opacity = '1';
      startLoop();
    }

    if (heading) {
      const rect = heroSection.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      heading.style.transform =
        `rotateX(${(-ny * TILT_MAX_DEG).toFixed(2)}deg) rotateY(${(nx * TILT_MAX_DEG).toFixed(2)}deg)`;
    }
  }

  function onPointerLeave() {
    active = false;
    if (cursorGlow) cursorGlow.style.opacity = '0';
    if (heading) heading.style.transform = '';
    stopLoop();
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  heroSection.addEventListener('pointerleave', onPointerLeave);

  reducedMotionMQ.addEventListener('change', (e) => {
    if (e.matches) {
      window.removeEventListener('pointermove', onPointerMove);
      onPointerLeave();
    }
  });
})();