const gallery = document.querySelector<HTMLElement>('[data-project-gallery]');
const viewport = gallery?.querySelector<HTMLElement>('[data-gallery-viewport]');
const track = viewport?.querySelector<HTMLElement>('[data-gallery-track]');
const initialSet = track?.querySelector<HTMLElement>('[data-gallery-set]');
const bullets = document.querySelector<HTMLElement>('[data-project-bullets]');

if (gallery && viewport && track && initialSet) {
  attachGallery(gallery, viewport, track, initialSet);
}

function attachGallery(gallery: HTMLElement, viewport: HTMLElement, track: HTMLElement, initialSet: HTMLElement) {
  const wide = matchMedia('(min-width: 48rem)');
  const desktopMotion = matchMedia('(min-width: 48rem) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const pauseButton = gallery.querySelector<HTMLButtonElement>('[data-gallery-pause]');
  let paused = false;
  const overview = initialSet.cloneNode(true) as HTMLElement;
  const templates = new Map(
    Array.from(gallery.querySelectorAll<HTMLTemplateElement>('template[data-bullet-gallery]'), (template) => [
      template.dataset.bulletGallery,
      template.content.querySelector<HTMLElement>('[data-gallery-set]'),
    ] as const),
  );

  let photos = initialSet;
  let selected = overview;
  let requested = overview;
  let transition: Animation | undefined;
  let turns = 0;
  let rollingSingle = false;
  let period = 0;
  let offset = 0;
  let pending = 0;
  let frame = 0;
  let lastFrame = 0;

  let visible = true;
  let resumeAt = 0;
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  });
  visibility.observe(viewport);
  const reelOffset = () => turns ? period * turns * (transition?.effect?.getComputedTiming().progress ?? 0) : 0;

  const wrap = (value: number) => ((value % period) + period) % period;

  function draw() {
    if (!period) return;
    offset = wrap(offset);
    track.style.transform = `translate3d(0, ${-wrap(offset + reelOffset())}px, 0)`;
  }

  function wake() {
    if (!frame && period) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    const elapsed = lastFrame ? Math.min(now - lastFrame, 40) : 16;
    lastFrame = now;
    const step = Math.abs(pending) < 0.35 ? pending : pending * (1 - Math.exp(-elapsed / 88));
    offset += step;
    if (!paused && !rollingSingle && now >= resumeAt && visible) offset += elapsed * .028; // Move upward in CMS order at 28 px/s.
    pending -= step;
    draw();
    if ((visible && !paused) || pending || transition?.playState === 'running') wake();
    else lastFrame = 0;
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = lastFrame = pending = 0;
  }

  function layout() {
    const loop = desktopMotion.matches && selected !== overview &&
      (photos.childElementCount > 1 || rollingSingle) && !gallery.hidden;
    // Measure the final viewport before calculating how many copies are needed.
    viewport.toggleAttribute('data-looping', loop);
    const nextPeriod = loop ? photos.getBoundingClientRect().height : 0;
    if (pauseButton) pauseButton.hidden = !nextPeriod || rollingSingle;

    if (!nextPeriod) {
      if (!period) return;
      stop();
      period = 0;
      track.replaceChildren(photos);
      track.style.removeProperty('transform');
      viewport.removeAttribute('data-looping');
      viewport.scrollTop = photos.childElementCount === 1 ? 0 : offset;
      return;
    }

    offset = period ? offset * nextPeriod / period : viewport.scrollTop;
    period = nextPeriod;
    // Copies keep the next photo in view when scrolling crosses the seam.
    const needed = Math.ceil(viewport.clientHeight / period);
    for (let count = track.childElementCount - 1; count < needed; count += 1) {
      const copy = photos.cloneNode(true) as HTMLElement;
      copy.inert = true;
      copy.setAttribute('aria-hidden', 'true');
      track.append(copy);
    }
    while (track.childElementCount > needed + 1) track.lastElementChild?.remove();
    viewport.scrollTop = 0;
    draw();
    wake();
  }

  const observer = new ResizeObserver(layout);
  observer.observe(viewport);
  observer.observe(photos);

  function replaceSet(set: HTMLElement) {
    stop();
    observer.unobserve(photos);
    photos = set.cloneNode(true) as HTMLElement;
    selected = set;
    rollingSingle = set !== overview && photos.childElementCount === 1 && desktopMotion.matches && !paused;
    gallery.toggleAttribute('data-overview', set === overview);
    viewport.toggleAttribute('data-single', photos.childElementCount === 1);
    period = offset = 0;
    track.replaceChildren(photos);
    track.style.removeProperty('transform');
    viewport.removeAttribute('data-looping');
    viewport.scrollTop = 0;
    gallery.hidden = !photos.childElementCount;
    observer.observe(photos);
    layout();
  }

  function animateSet(outgoing: boolean) {
    // Keep the burst short, even when a section contains a long reel.
    const cycles = period > viewport.clientHeight * 2 ? 2 : 3;
    turns = !outgoing && period && selected !== overview ? -cycles : 0;
    const duration = turns ? Math.min(1050, 720 + period * .16) : (outgoing ? 90 : 150);
    const animation = track.animate(outgoing ? [{ opacity: 1 }, { opacity: 0 }] :
      [{ opacity: 0 }, { opacity: 1, offset: turns ? .055 : 1 }, { opacity: 1 }], {
      duration,
      easing: turns ? 'cubic-bezier(.26,.1,.25,1)' : 'ease-out',
      fill: 'forwards',
    });
    transition = animation;
    draw();
    wake();
    return animation;
  }

  function currentSet() {
    // Small screens already display a separate swipe strip inside the article.
    if (!wide.matches) return overview;
    const open = bullets?.querySelector<HTMLDetailsElement>('details[open]');
    return templates.get(open?.dataset.bullet) ?? overview;
  }

  async function selectGallery() {
    const next = currentSet();
    if (next === requested) return;
    requested = next;

    offset += reelOffset();
    transition?.cancel();
    transition = undefined;
    turns = 0;
    draw();

    if (next === selected) {
      if (rollingSingle) { rollingSingle = false; layout(); }
      return;
    }
    if (!desktopMotion.matches || paused || !next.childElementCount) {
      replaceSet(next);
      return;
    }
    if (!gallery.hidden) {
      const outgoing = animateSet(true);
      try { await outgoing.finished; } catch { return; }
      if (transition !== outgoing) return;
      outgoing.cancel();
    }
    replaceSet(next);
    const incoming = animateSet(false);
    try { await incoming.finished; } catch { return; }
    if (transition !== incoming) return;
    offset += reelOffset();
    turns = 0;
    incoming.cancel();
    transition = undefined;
    if (rollingSingle) {
      rollingSingle = false;
      layout();
    }
    draw();
  }

  function queueScroll(distance: number) {
    // Take over from the current visible frame when the visitor scrolls.
    if (turns && transition) {
      offset += reelOffset();
      turns = 0;
      transition.cancel();
      transition = undefined;
    }
    resumeAt = performance.now() + 1500;
    pending = Math.max(-viewport.clientHeight, Math.min(viewport.clientHeight, pending + distance));
    wake();
  }

  viewport.addEventListener('wheel', (event) => {
    if (!desktopMotion.matches || rollingSingle || !period || !event.cancelable || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    queueScroll(event.deltaY * unit);
  }, { passive: false });

  viewport.addEventListener('keydown', (event) => {
    if (!period || rollingSingle || event.altKey || event.ctrlKey || event.metaKey) return;
    const page = viewport.clientHeight * .85;
    const amounts: Record<string, number> = { ArrowDown: 48, ArrowUp: -48, PageDown: page, PageUp: -page, ' ': event.shiftKey ? -page : page };
    if (!amounts[event.key]) return;
    event.preventDefault();
    queueScroll(amounts[event.key]);
  });

  viewport.addEventListener('touchstart', () => { resumeAt = performance.now() + 3500; }, { passive:true });
  pauseButton?.addEventListener('click', () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Resume gallery' : 'Pause gallery';
    if (paused && turns) queueScroll(0);
    resumeAt = pending = 0;
    wake();
  });

  function syncMode() {
    transition?.cancel();
    transition = undefined;
    turns = 0;
    requested = currentSet();
    if (requested !== selected) replaceSet(requested);
    rollingSingle = false;
    layout();
  }
  desktopMotion.addEventListener('change', syncMode);
  wide.addEventListener('change', syncMode);
  bullets?.addEventListener('toggle', () => { void selectGallery(); }, true);
  layout();
  void selectGallery();
}
