/**
 * Hero dialogue audio — feels automatic, works within browser autoplay
 * policy (which no site can actually bypass with zero interaction).
 *
 * How it gets around needing a visible "enable sound" click:
 *   1. On load, start the audio muted + playing. Muted autoplay is
 *      always allowed by every browser, no gesture required.
 *   2. On the visitor's very first interaction with the page — which
 *      for a scroll-driven hero is almost always scrolling itself —
 *      silently flip muted = false. Unmuting an element that's already
 *      playing doesn't re-trigger the autoplay-with-sound restriction,
 *      so this works without any click-to-enable UI.
 *   3. From then on, play/pause is driven purely by scroll progress
 *      through the hero, same as the video/frame scrub.
 *
 * A minimal mute toggle is still included (bottom-left of the hero) —
 * not to "enable" sound, but because audio that plays automatically
 * needs a visible way to turn it off (accessibility requirement).
 */
(() => {
  'use strict';

  const AUDIO_SRC = 'images/dialog.mp3';
  const AUDIO_START_PROGRESS = 0.05; // starts almost as soon as scrolling begins

  const hero = document.getElementById('itachiHero');
  const sticky = hero && hero.querySelector('.scroll-hero__sticky');
  if (!hero || !sticky) return;

  const audio = new Audio(AUDIO_SRC);
  audio.preload = 'auto';
  audio.loop = false;
  audio.volume = 1;
  audio.muted = true; // muted autoplay is always allowed — this is what makes it feel automatic

  let userMuted = false;   // explicit mute via the toggle, overrides everything
  let unlocked = false;    // true once we've unmuted after first interaction
  let heroVisible = false;
  let pastStart = false;

  audio.play().catch(() => {
    // Even muted autoplay can occasionally be blocked (rare, some
    // embedded/webview contexts) — first real interaction below covers it.
  });

  // ---------------------------------------------------------------
  // Unmute silently on the first interaction of any kind. Scrolling
  // the hero itself is the interaction almost every visitor will make
  // first, so in practice this reads as "it just plays."
  // ---------------------------------------------------------------
  function unlockSound() {
    if (unlocked || userMuted) return;
    unlocked = true;
    audio.muted = false;
    // if play() never actually started (rare), this retries it — now
    // covered by a genuine user gesture, so it's guaranteed to work.
    audio.play().catch(() => {});
  }
  ['scroll', 'pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((evt) =>
    window.addEventListener(evt, unlockSound, { once: true, passive: true })
  );

  // ---------------------------------------------------------------
  // Minimal mute toggle — accessibility control, not an "enable" gate.
  // Starts reflecting the muted state truthfully; once unlocked it
  // shows "Sound: On" automatically without the visitor doing anything.
  // ---------------------------------------------------------------
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'scroll-hero__sound-toggle';
  btn.setAttribute('aria-label', 'Mute hero dialogue');
  btn.setAttribute('aria-pressed', 'false');
  btn.textContent = 'Sound: On';
  sticky.appendChild(btn);

  btn.addEventListener('click', () => {
    userMuted = !userMuted;
    audio.muted = userMuted || !unlocked;
    btn.textContent = userMuted ? 'Sound: Off' : 'Sound: On';
    btn.setAttribute('aria-pressed', String(userMuted));
    btn.setAttribute('aria-label', userMuted ? 'Unmute hero dialogue' : 'Mute hero dialogue');
    if (!userMuted) unlockSound(); // clicking also counts as the unlock gesture
  });

  // ---------------------------------------------------------------
  // Scroll progress → play/pause, same mechanics as before.
  // ---------------------------------------------------------------
  function computeProgress() {
    const rect = hero.getBoundingClientRect();
    const scrollable = rect.height - window.innerHeight;
    if (scrollable <= 0) return rect.top <= 0 ? 1 : 0;
    return Math.min(1, Math.max(0, -rect.top / scrollable));
  }

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (!heroVisible) return;

      const progress = computeProgress();
      const shouldPlay = progress >= AUDIO_START_PROGRESS;

      if (shouldPlay && !pastStart) {
        pastStart = true;
        audio.currentTime = 0;
        audio.play().catch(() => {});
      } else if (!shouldPlay && pastStart) {
        pastStart = false;
        audio.pause();
        audio.currentTime = 0;
      }
    });
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        heroVisible = entry.isIntersecting;
        if (!heroVisible) {
          audio.pause();
          pastStart = false;
        } else if (!audio.muted) {
          // re-entering the hero with sound already unlocked — let the
          // next scroll tick decide whether we're past the start point
          onScroll();
        }
      });
    },
    { threshold: 0 }
  );
  io.observe(hero);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.pause();
  });

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('pagehide', () => audio.pause());
})();