# Frame-sequence scroll hero

Plain HTML/CSS/JS, no build step, no framework. Replaces `video.currentTime`
scrubbing with a canvas fed by pre-decoded WebP frames, which is what
actually fixes the jitter/buffering/catch-up you were seeing — video
seeking snaps to keyframes and browsers throttle rapid `currentTime`
writes; drawing frame N to a canvas costs the same as drawing frame 1.

## Files

| File | Purpose |
|---|---|
| `index.html` | Demo page. The section between the HTML comments is what you copy into your real portfolio. |
| `styles.css` | Sticky pin, canvas fit, the glow/crow signature (pure CSS off `--progress`), reduced-motion collapse. |
| `script.js` | The frame-scrub engine — see comment block at the top for the full design rationale. |
| `text-reveal.js` | Entrance animation for the eyebrow/headline — char-assemble + masked word-rise + one accent flare. Reusable on any element via `data-reveal`. |
| `extract-frames.sh` | Generates `frames/desktop/*.webp` and `frames/mobile/*.webp` from your source clip. |

## How it maps to your requirements

- **Decode performance** — `createImageBitmap` decodes off the main
  thread; the rAF loop never blocks on decode.
- **Frame-accurate seeking** — frame index is computed fresh every tick
  from `progress`, not accumulated/estimated.
- **Reducing unnecessary seeks / only the latest target applies** — the
  load queue is re-sorted by distance-to-target on every change; a
  frame that's no longer near the target simply loses priority, and the
  draw callback checks `targetIndex === drawnIndex` before it paints, so
  a slow-arriving stale frame can never overwrite a newer one.
- **Avoiding stale seeks** — same mechanism: nothing is drawn unless it's
  still relevant when it finishes decoding.
- **rAF scheduling** — one `requestAnimationFrame` loop, paused entirely
  via `IntersectionObserver` when the section is off-screen.
- **No stuck/blank/black frames** — every tick draws *something*: the
  exact frame if cached, otherwise the nearest cached neighbor, while the
  exact frame loads in the background.
- **No buffering spinner / visible loading** — there isn't one; the
  nearest-neighbor fallback means the user never sees a gap.
- **Low memory usage** — a bounded LRU cache (default 48 resident
  bitmaps) explicitly calls `.close()` on eviction.
- **Progressive/preloading strategy** — frame 0 loads before anything
  renders; a background pass then walks the whole sequence at a stride
  (filling gaps on a second pass) so long-range jumps land near a cached
  frame, all via `requestIdleCallback` so it never competes with
  scrubbing.
- **No React state per frame** — this is vanilla JS; the only writes per
  changed frame are the canvas paint and one CSS custom property, not
  per rAF tick.
- **Responsive scaling** — canvas backing size tracks its CSS size ×
  capped devicePixelRatio via `ResizeObserver`; drawing uses a manual
  cover-fit + object-position calculation.
- **Mobile fallback** — a separate, smaller (800w) frame set switched at
  768px via `matchMedia`, so mobile downloads and decodes meaningfully
  less data per frame.
- **Smooth frame transition** — at 30fps across a 4s clip, adjacent
  frames are close enough that a direct swap reads as continuous motion;
  no cross-fade is layered in because that would reintroduce exactly the
  kind of smoothing/lag you asked to remove.

## Text entrance animation

`text-reveal.js` drives the eyebrow and headline. It's generic — drop
`data-reveal="chars"` or `data-reveal="words"` on any element, anywhere
on the site, and it'll get the same treatment.

- **`data-reveal="chars"`** (used on the eyebrow) — each character
  fades/blurs into focus, staggered ~22ms apart. Good for short,
  label-sized text.
- **`data-reveal="words"`** (used on the headline) — each word rises out
  of a clipped mask (`overflow: hidden` wrapper + `translateY`), the
  reveal technique you'll recognize from high-end agency sites, staggered
  90ms apart.
- **`data-reveal-accent="AI"`** (on the headline) — marks one word to get
  a single crimson flare (`text-shadow` + color pulse) right as it
  settles into place, echoing the Sharingan glow from the video without
  reusing the same glow element. This fires once, on exactly one word —
  the goal was one bold moment surrounded by restraint, not a flashy
  effect repeated on every word.

Behavior:
- Fires once via `IntersectionObserver` when the element enters the
  viewport (which for the hero means "on page load"), then unobserves —
  it's an entrance, not something that replays if the user scrolls back
  up past it.
- Fully skipped under `prefers-reduced-motion: reduce` — text renders
  exactly as authored, no split, no animation.
- Progressive enhancement: the CSS that hides characters/words is scoped
  under `html.reveal-js`, a class only `text-reveal.js` adds. If JS
  fails to load, `[data-reveal]` elements are never split and the
  original text just displays normally — no flash of invisible text, no
  separate no-JS stylesheet needed.
- Tied into the scroll engine: `.scroll-hero__content` already fades and
  lifts slightly as `--progress` increases (see `styles.css`), so the
  text recedes as the zoom begins instead of sitting static on top of
  the whole scrub.

## Tunables

| Value | Where | Default |
|---|---|---|
| Frame count | `CONFIG.frameCount` in `script.js` | 120 (30fps × 4s) |
| Cache size (resident bitmaps) | `CONFIG.cacheSize` | 48 |
| Parallel decodes | `CONFIG.concurrency` | 4 |
| Background fill stride | `CONFIG.backgroundStride` | 6 |
| Mobile breakpoint | `CONFIG.mobileBreakpoint` | 768 |
| Object position (desktop / mobile) | `CONFIG.objectPosition` in `script.js` **and** the matching CSS vars in `styles.css` | `center 38%` / `center 28%` |
| Scroll track length | inline `--scroll-length` on `.scroll-hero` in `index.html` | `350vh` |
| Glow strength | `--itachi-glow-alpha` in `styles.css` | 0.35 |

## Generating frames

```bash
./extract-frames.sh itachi-source.mov 4 30
```

Arguments are `source duration_seconds fps`, all optional (defaults shown
above). See the comments inside the script for why 30fps/WebP were chosen
over 60fps/AVIF for this use case, and what to change if your footage or
browser targets differ.

If the frame count `ffmpeg` produces doesn't match `CONFIG.frameCount` in
`script.js` (it prints the actual count at the end), update that constant
to match — it's the one place frame count needs to agree between the
assets and the code.
