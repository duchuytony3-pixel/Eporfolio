const viewport = document.querySelector<HTMLElement>('[data-gallery-viewport]');
const track = viewport?.querySelector<HTMLElement>('[data-gallery-track]');
const photos = track?.querySelector<HTMLElement>('[data-gallery-set]');
const button = document.querySelector<HTMLButtonElement>('[data-gallery-control]');
const gallery = viewport?.closest<HTMLElement>('[data-project-gallery]');
const bullets = document.querySelector<HTMLElement>('[data-project-bullets]');
const steadySpeed = 9;
const entranceDelay = 390;
const slowdownDuration = 1350;

if (viewport && track && photos && button && gallery) {
  startGallery(viewport, track, photos, button, gallery);
}

function startGallery(viewport: HTMLElement, track: HTMLElement, photos: HTMLElement, button: HTMLButtonElement, gallery: HTMLElement) {
  const motion = matchMedia('(min-width: 48rem) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const copies: HTMLElement[] = [];
  const overview = photos.cloneNode(true) as HTMLElement;
  let currentSet = overview;
  let requestedSet = overview;
  let spin: Animation | undefined;
  let spinTurns = 0;
  let launchAt = 0;
  let autoElapsed = slowdownDuration;
  let period = 0;
  let offset = 0;
  let pending = 0;
  let frame = 0;
  let lastFrame = 0;
  let resumeAt = 0;
  let paused = false;

  function reelOffset() {
    return period * spinTurns * (spin?.effect?.getComputedTiming().progress ?? 0);
  }

  function moveTrack() {
    offset = ((offset % period) + period) % period;
    const position = (offset + reelOffset()) % period;
    track.style.transform = `translate3d(0, ${-position}px, 0)`;
  }

  function wake() {
    if (!frame && period && !document.hidden) {
      frame = requestAnimationFrame(tick);
    }
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = lastFrame = 0;
  }

  function tick(now: number) {
    frame = 0;
    const elapsed = lastFrame ? Math.min(now - lastFrame, 50) : 0;
    lastFrame = now;
    const step = pending * (1 - Math.exp(-elapsed / 110));
    pending -= step;
    offset += step;
    if (!paused && now >= resumeAt && now >= launchAt) {
      const progress = Math.min(1, autoElapsed / slowdownDuration);
      const acceleration = Math.min(1, (autoElapsed + elapsed) / 100);
      const peakSpeed = Math.max(550, viewport.clientHeight * 1.65);
      const speed = steadySpeed + (peakSpeed - steadySpeed) * acceleration * (1 - progress) ** 3;
      offset += speed * elapsed / 1000;
      autoElapsed += elapsed;
    }
    moveTrack();
    if (!paused || Math.abs(pending) > .2 || spin?.playState === 'running') wake();
    else lastFrame = 0;
  }

  function layout() {
    if (!motion.matches) {
      if (!period) return;
      stop();
      period = pending = 0;
      copies.splice(0).forEach((copy) => copy.remove());
      track.style.removeProperty('transform');
      viewport.removeAttribute('data-looping');
      button.hidden = true;
      viewport.scrollTop = offset;
      return;
    }

    if (gallery.hidden) return;
    const nextPeriod = photos.getBoundingClientRect().height;
    if (!nextPeriod || !viewport.clientHeight ||
        !Array.from(photos.querySelectorAll('img')).some((image) => image.naturalWidth)) return;
    if (!period) {
      offset = viewport.scrollTop;
      viewport.scrollTop = 0;
      viewport.setAttribute('data-looping', '');
      button.hidden = false;
    } else if (nextPeriod !== period) {
      offset *= nextPeriod / period;
    }
    period = nextPeriod;

    // One extra set takes over at the seam. Short galleries need more copies to fill the pane.
    const needed = Math.ceil(viewport.clientHeight / period);
    while (copies.length < needed) {
      const copy = photos.cloneNode(true) as HTMLElement;
      copy.setAttribute('aria-hidden', 'true');
      copy.inert = true;
      copies.push(copy);
      track.append(copy);
    }
    copies.splice(needed).forEach((copy) => copy.remove());
    moveTrack();
    if (!paused || spin?.playState === 'running') wake();
  }

  function showSet(set: HTMLElement) {
    stop();
    observer.unobserve(photos);
    photos.removeEventListener('load', layout, true);
    period = offset = pending = resumeAt = 0;
    autoElapsed = slowdownDuration;
    copies.length = 0;
    photos = set.cloneNode(true) as HTMLElement;
    currentSet = set;
    track.replaceChildren(photos);
    track.style.removeProperty('transform');
    viewport.removeAttribute('data-looping');
    viewport.scrollTop = 0;
    button.hidden = true;
    gallery.hidden = !photos.childElementCount;
    photos.addEventListener('load', layout, true);
    observer.observe(photos);
    layout();
  }

  function spinTrack(outgoing: boolean) {
    const distance = Math.max(160, viewport.clientHeight * .65);
    const sharp = { translate: '0 0', filter: 'blur(0)', opacity: 1 };
    const blurred = {
      translate: motion.matches ? '0 0' : `0 ${outgoing ? -distance : distance}px`,
      filter: 'blur(32px)',
      opacity: 0,
    };
    spinTurns = outgoing ? 4 : 5;
    spin = track.animate(outgoing ? [sharp, blurred] : [blurred, sharp], {
      duration: outgoing ? 330 : 770,
      easing: outgoing ? 'cubic-bezier(.52,.05,.76,.58)' : 'cubic-bezier(.18,.60,.34,1)',
      fill: outgoing ? 'forwards' : 'none',
    });
    wake();
    return spin;
  }

  async function switchSet(set: HTMLElement) {
    if (set === requestedSet) return;
    requestedSet = set;
    offset += reelOffset();
    spin?.cancel();
    spin = undefined;
    spinTurns = 0;
    if (set === currentSet) {
      if (period) moveTrack();
      return;
    }

    if (!gallery.hidden && !reduceMotion.matches && set.childElementCount) {
      const outgoing = spinTrack(true);
      try { await outgoing.finished; } catch { return; }
      if (spin !== outgoing) return;
      spinTurns = 0;
      showSet(set);
      outgoing.cancel();
      spinTrack(false);
    } else {
      showSet(set);
    }
  }

  function queueScroll(distance: number) {
    pending = Math.max(-period * 2, Math.min(period * 2, pending + distance));
    resumeAt = performance.now() + 1200;
    autoElapsed = slowdownDuration;
    wake();
  }

  viewport.addEventListener('wheel', (event) => {
    if (!period || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const multiplier = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    queueScroll(event.deltaY * multiplier);
  }, { passive: false });

  viewport.addEventListener('keydown', (event) => {
    if (!period || event.altKey || event.ctrlKey || event.metaKey) return;
    const page = viewport.clientHeight * .85;
    const distances: Record<string, number> = {
      ArrowDown: 48,
      ArrowUp: -48,
      PageDown: page,
      PageUp: -page,
      ' ': event.shiftKey ? -page : page,
    };
    const distance = distances[event.key];
    if (!distance) return;
    event.preventDefault();
    queueScroll(distance);
  });

  button.addEventListener('click', () => {
    paused = !paused;
    button.textContent = paused ? 'Resume auto-scroll' : 'Pause auto-scroll';
    if (paused) {
      pending = 0;
      autoElapsed = slowdownDuration;
      if (spin?.playState !== 'running') stop();
    }
    else wake();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (!paused || Math.abs(pending) > .2 || spin?.playState === 'running') wake();
  });
  function scheduleEntrance() {
    const entering = document.documentElement.dataset.projectEntering;
    if (entering === undefined || launchAt) return;
    launchAt = Number(entering) + entranceDelay;
    autoElapsed = 0;
  }
  window.addEventListener('pagereveal', scheduleEntrance);
  scheduleEntrance();
  const observer = new ResizeObserver(layout);
  observer.observe(photos);
  observer.observe(viewport);
  photos.addEventListener('load', layout, true);
  motion.addEventListener('change', layout);
  const sets = new Map(
    Array.from(gallery.querySelectorAll<HTMLTemplateElement>('template[data-bullet-gallery]'), (template) => [
      template.dataset.bulletGallery,
      template.content.querySelector<HTMLElement>('[data-gallery-set]'),
    ] as const),
  );
  bullets?.addEventListener('toggle', () => {
    const open = bullets.querySelector<HTMLDetailsElement>('details[open]');
    void switchSet(sets.get(open?.dataset.bullet) ?? overview);
  }, true);
  layout();
}
