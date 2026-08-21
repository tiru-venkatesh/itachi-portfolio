/**
 * Scroll-triggered text reveal.
 *
 * Usage: add data-reveal="chars" or data-reveal="words" to any element.
 * Optionally data-reveal-accent="AI" marks one word for the signature
 * flare (case-sensitive exact match against a word after punctuation is
 * stripped).
 *
 * Design intent:
 *   - Eyebrow-sized text (data-reveal="chars") assembles character by
 *     character with a soft blur-in — reads as "resolving into focus".
 *   - Headline-sized text (data-reveal="words") rises out of a clipped
 *     mask per word — the classic high-end reveal, restrained to one
 *     movement (translateY), not stacked with rotation/scale on top.
 *   - Exactly one accent word (if present) gets a single crimson flare
 *     right as it settles — the one bold moment, everything else stays
 *     quiet.
 *   - Fires once via IntersectionObserver, then unobserves — this is an
 *     entrance, not a replay-on-rescroll gimmick.
 *   - Fully skipped under prefers-reduced-motion: text is left exactly
 *     as authored, no split, no animation classes.
 *   - Progressive enhancement: elements are hidden by CSS only when
 *     JS actually runs (this script adds the class that makes the CSS
 *     hide-then-reveal rules apply). No JS / JS failure = text is just
 *     sitting there, visible, unanimated. See the <noscript> fallback
 *     rule in styles.css too.
 */
(() => {
  'use strict';

  const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const targets = document.querySelectorAll('[data-reveal]');
  if (!targets.length) return;

  if (reducedMotionMQ.matches) return; // leave text exactly as authored

  document.documentElement.classList.add('reveal-js');

  function splitChars(el) {
    const text = el.textContent;
    el.setAttribute('aria-label', text);
    el.innerHTML = '';
    let i = 0;
    for (const ch of text) {
      const span = document.createElement('span');
      span.className = 'reveal-char';
      span.style.setProperty('--i', i);
      span.textContent = ch;
      if (ch === ' ') span.style.whiteSpace = 'pre';
      el.appendChild(span);
      i++;
    }
    el.setAttribute('aria-hidden', 'false');
    Array.from(el.children).forEach((c) => c.setAttribute('aria-hidden', 'true'));
  }

  function splitWords(el) {
    const text = el.textContent;
    const accentWord = el.dataset.revealAccent || null;
    el.setAttribute('aria-label', text);
    el.innerHTML = '';
    const words = text.split(' ');
    words.forEach((word, i) => {
      const mask = document.createElement('span');
      mask.className = 'reveal-word-mask';
      const inner = document.createElement('span');
      inner.className = 'reveal-word';
      inner.style.setProperty('--i', i);
      inner.textContent = word;
      inner.setAttribute('aria-hidden', 'true');
      if (accentWord && word.replace(/[^\w]/g, '') === accentWord) {
        inner.classList.add('reveal-word--accent');
      }
      mask.appendChild(inner);
      el.appendChild(mask);
      if (i < words.length - 1) el.appendChild(document.createTextNode(' '));
    });
  }

  targets.forEach((el) => {
    const mode = el.dataset.reveal;
    if (mode === 'chars') splitChars(el);
    else if (mode === 'words') splitWords(el);
  });

  // hero text waits for the preloader to clear (herofx:ready) so the
  // entrance animation starts the instant the video is actually visible,
  // not underneath a still-covering preloader
  let heroReady = !!window.__heroFxReady;
  const pendingHeroReveals = [];
  window.addEventListener('herofx:ready', () => {
    heroReady = true;
    pendingHeroReveals.forEach((el) => el.classList.add('is-revealed'));
    pendingHeroReveals.length = 0;
  }, { once: true });

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      io.unobserve(el);
      const inHero = el.closest('#itachiHero');
      if (inHero && !heroReady) {
        pendingHeroReveals.push(el);
      } else {
        el.classList.add('is-revealed');
      }
    }
  }, { threshold: 0.3 });

  targets.forEach((el) => io.observe(el));

  reducedMotionMQ.addEventListener('change', (e) => {
    if (e.matches) {
      // if the user flips the setting mid-visit, snap everything visible
      targets.forEach((el) => el.classList.add('is-revealed'));
    }
  });
})();