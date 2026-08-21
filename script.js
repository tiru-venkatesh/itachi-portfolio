/**
 * Frame-sequence scroll-scrub hero.
 *
 * Why frames instead of video.currentTime:
 * MP4/WebM seeking snaps to the nearest keyframe unless you re-encode with
 * an unreasonably dense GOP, and even then browsers throttle rapid
 * currentTime writes, which is exactly what produces the "catching up"
 * jitter this replaces. A canvas fed by pre-decoded bitmaps has no seek
 * cost at all — drawing frame N costs the same as drawing frame 1.
 *
 * Core loop, every requestAnimationFrame tick:
 *   1. Read section.getBoundingClientRect() (no cached/stale values).
 *   2. Compute progress = -rect.top / scrollableDistance, clamped 0..1.
 *      This is stateless — there is nothing "chasing" a target, so
 *      there's nothing to produce lag in either scroll direction.
 *   3. Map progress -> frame index.
 *   4. If the index changed, draw the best available bitmap immediately
 *      (falling back to the nearest cached neighbor so the screen never
 *      goes blank/stuck), then kick off an async load for the exact frame.
 *
 * Loading strategy:
 *   - First frame loads before anything is shown (poster-equivalent).
 *   - A low-priority background pass walks the whole sequence at a stride
 *     so long-range jumps (fast flings) still land near a cached frame.
 *   - Every load request is priority-sorted by distance from the frame
 *     the user is actually on, so scrubbing always wins over the
 *     background fill.
 *   - A bounded LRU cache (ImageBitmap, GPU-friendly, explicitly closed
 *     on eviction) keeps memory flat regardless of how far the user
 *     scrolls.
 */
(() => {
  'use strict';

  const CONFIG = {
    frameCount: 120,                  // 30fps x 4s source (itachi-source.mov) — must match extract-frames.sh's output count exactly
    desktopPath: (i) => `frames/desktop/frame_${String(i + 1).padStart(4, '0')}.webp`,
    mobilePath: (i) => `frames/mobile/frame_${String(i + 1).padStart(4, '0')}.webp`,
    mobileBreakpoint: 768,
    objectPosition: {
      desktop: { x: 0.5, y: 0.38 },  // matches --itachi-object-position-desktop
      mobile:  { x: 0.5, y: 0.28 },  // matches --itachi-object-position-mobile
    },
    cacheSize: 48,        // resident decoded bitmaps (~48 x ~150KB RGBA @1600w ≈ tens of MB, bounded)
    concurrency: 4,       // parallel in-flight fetch+decode
    backgroundStride: 6,  // background pass loads every Nth frame first
  };

  const section = document.getElementById('itachiHero');
  const canvas = document.getElementById('itachiCanvas');
  const scrollCue = document.getElementById('itachiScrollCue');
  if (!section || !canvas) return;

  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mobileMQ = window.matchMedia(`(max-width: ${CONFIG.mobileBreakpoint}px)`);

  let isMobile = mobileMQ.matches;
  let framePath = isMobile ? CONFIG.mobilePath : CONFIG.desktopPath;

  /** @type {Map<number, ImageBitmap>} Map insertion order doubles as recency (re-inserted on touch). */
  const cache = new Map();
  const inFlight = new Map(); // index -> Promise<ImageBitmap|null>
  const queue = [];           // pending {index, resolve}
  let activeDecodes = 0;

  let targetIndex = 0;   // frame implied by current scroll position, recomputed every tick
  let drawnIndex = -1;   // frame actually on screen
  let rafId = null;
  let sectionVisible = true;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let destroyed = false;

  // ---------------------------------------------------------------------
  // Cache management
  // ---------------------------------------------------------------------
  function touch(index, bitmap) {
    if (cache.has(index)) cache.delete(index);
    cache.set(index, bitmap);
    while (cache.size > CONFIG.cacheSize) {
      const oldestKey = cache.keys().next().value;
      const bmp = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (bmp && bmp.close) bmp.close();
    }
  }

  function clearCache() {
    for (const bmp of cache.values()) if (bmp && bmp.close) bmp.close();
    cache.clear();
    inFlight.clear();
    queue.length = 0;
  }

  function nearestCached(index) {
    if (cache.has(index)) return cache.get(index);
    for (let d = 1; d < CONFIG.frameCount; d++) {
      if (cache.has(index - d)) return cache.get(index - d);
      if (cache.has(index + d)) return cache.get(index + d);
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Loading — priority queue, bounded concurrency
  // ---------------------------------------------------------------------
  function loadFrame(index, background = false) {
    if (cache.has(index)) {
      const bmp = cache.get(index);
      touch(index, bmp);
      return Promise.resolve(bmp);
    }
    if (inFlight.has(index)) return inFlight.get(index);

    const p = new Promise((resolve) => {
      queue.push({ index, resolve, background });
      pump();
    });
    inFlight.set(index, p);
    return p;
  }

  function pump() {
    // exact-target and its neighbors always beat background-fill jobs;
    // within each tier, closer to the target wins
    queue.sort((a, b) => {
      if (a.background !== b.background) return a.background ? 1 : -1;
      return Math.abs(a.index - targetIndex) - Math.abs(b.index - targetIndex);
    });

    while (activeDecodes < CONFIG.concurrency && queue.length) {
      const job = queue.shift();
      activeDecodes++;
      decode(job.index)
        .then((bmp) => {
          if (bmp) touch(job.index, bmp);
          job.resolve(bmp);
        })
        .finally(() => {
          activeDecodes--;
          inFlight.delete(job.index);
          pump();
        });
    }
  }

  async function decode(index) {
    try {
      const res = await fetch(framePath(index), { cache: 'force-cache' });
      if (!res.ok) return null;
      const blob = await res.blob();
      // createImageBitmap decodes off the main thread in every browser
      // that supports it — no rAF-blocking decode cost.
      return await createImageBitmap(blob);
    } catch (e) {
      return null;
    }
  }

  function scheduleBackgroundFill() {
    let i = 0;
    const step = () => {
      if (destroyed) return;
      if (i < CONFIG.frameCount) {
        loadFrame(i, true);
        i += CONFIG.backgroundStride;
        idle(step);
      } else if (CONFIG.backgroundStride > 1) {
        // second pass fills the gaps the stride skipped
        CONFIG.backgroundStride = 1;
        i = 1;
        idle(step);
      }
    };
    idle(step);
  }

  function idle(fn) {
    if ('requestIdleCallback' in window) requestIdleCallback(fn, { timeout: 500 });
    else setTimeout(fn, 32);
  }

  // ---------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      drawnIndex = -1; // force redraw at new size
    }
  }

  function draw(bitmap) {
    if (!bitmap) return;
    const w = canvas.width, h = canvas.height;
    const bw = bitmap.width, bh = bitmap.height;
    const canvasRatio = w / h;
    const bitmapRatio = bw / bh;
    const pos = isMobile ? CONFIG.objectPosition.mobile : CONFIG.objectPosition.desktop;

    let sx, sy, sw, sh;
    if (bitmapRatio > canvasRatio) {
      sh = bh;
      sw = bh * canvasRatio;
      sy = 0;
      sx = (bw - sw) * pos.x;
    } else {
      sw = bw;
      sh = bw / canvasRatio;
      sx = 0;
      sy = (bh - sh) * pos.y;
    }
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
  }

  // ---------------------------------------------------------------------
  // Scroll -> progress -> frame index (no scroll listener, no lerp)
  // ---------------------------------------------------------------------
  function computeProgress() {
    const rect = section.getBoundingClientRect();
    const scrollable = rect.height - window.innerHeight;
    if (scrollable <= 0) return rect.top <= 0 ? 1 : 0;
    const p = -rect.top / scrollable;
    return Math.min(1, Math.max(0, p));
  }

  function tick() {
    if (destroyed) return;
    if (!sectionVisible) { rafId = null; return; }

    const progress = computeProgress();
    targetIndex = Math.round(progress * (CONFIG.frameCount - 1));

    if (targetIndex !== drawnIndex) {
      // draw something immediately — never leave the canvas stuck or blank
      const immediate = cache.get(targetIndex) || nearestCached(targetIndex);
      if (immediate) draw(immediate);
      drawnIndex = targetIndex;
      section.style.setProperty('--progress', progress.toFixed(4));

      // fetch the exact frame if we didn't already have it cached
      if (!cache.has(targetIndex)) {
        loadFrame(targetIndex).then((bmp) => {
          // only redraw if the user hasn't already moved past this frame
          if (bmp && targetIndex === drawnIndex) draw(bmp);
        });
      }
      // keep the immediate neighbors warm for smooth continued scrubbing
      loadFrame(Math.min(CONFIG.frameCount - 1, targetIndex + 1));
      loadFrame(Math.max(0, targetIndex - 1));
    }

    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId == null && sectionVisible && !reducedMotionMQ.matches) {
      rafId = requestAnimationFrame(tick);
    }
  }
  function stopLoop() {
    if (rafId != null) cancelAnimationFrame(rafId);
    rafId = null;
  }

  // ---------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------
  async function init() {
    resizeCanvas();

    if (reducedMotionMQ.matches) {
      const first = await loadFrame(0);
      draw(first);
      window.dispatchEvent(new CustomEvent('herofx:ready'));
      window.__heroFxReady = true;
      return; // no rAF loop, no background preloading — respect the setting
    }

    // Phase A (blocking, but fast): frame 0 plus a coarse stride across
    // the whole range, so the very first paint already has full-range
    // low-res coverage instead of only the start. Phase B (full-density
    // background fill) continues after reveal via scheduleBackgroundFill.
    const coarseStride = Math.max(1, Math.round(CONFIG.frameCount / 12));
    const primerIndices = [];
    for (let i = 0; i < CONFIG.frameCount; i += coarseStride) primerIndices.push(i);
    if (primerIndices[primerIndices.length - 1] !== CONFIG.frameCount - 1) {
      primerIndices.push(CONFIG.frameCount - 1);
    }

    let loaded = 0;
    window.dispatchEvent(new CustomEvent('herofx:preload', {
      detail: { loaded: 0, total: primerIndices.length },
    }));

    await Promise.all(primerIndices.map((i) =>
      loadFrame(i).then(() => {
        loaded++;
        window.dispatchEvent(new CustomEvent('herofx:preload', {
          detail: { loaded, total: primerIndices.length },
        }));
      })
    ));

    const first = cache.get(0) || nearestCached(0);
    draw(first);
    drawnIndex = 0;

    window.dispatchEvent(new CustomEvent('herofx:ready'));
    window.__heroFxReady = true;

    scheduleBackgroundFill();
    startLoop();
  }

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      sectionVisible = entry.isIntersecting;
      if (sectionVisible) startLoop();
      else stopLoop();
    }
  }, { rootMargin: '20% 0px 20% 0px' });
  io.observe(section);

  const ro = new ResizeObserver(() => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    resizeCanvas();
    const bmp = cache.get(drawnIndex) || nearestCached(drawnIndex);
    if (bmp) draw(bmp);
  });
  ro.observe(canvas);

  reducedMotionMQ.addEventListener('change', (e) => {
    if (e.matches) { stopLoop(); }
    else { startLoop(); }
  });

  mobileMQ.addEventListener('change', (e) => {
    isMobile = e.matches;
    framePath = isMobile ? CONFIG.mobilePath : CONFIG.desktopPath;
    clearCache();
    drawnIndex = -1;
    CONFIG.backgroundStride = 6;
    scheduleBackgroundFill();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.addEventListener('pagehide', () => {
    destroyed = true;
    stopLoop();
    clearCache();
  });
})();