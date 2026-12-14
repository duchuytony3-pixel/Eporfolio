const gallery = document.querySelector<HTMLElement>('[data-project-gallery]');
const viewport = gallery?.querySelector<HTMLElement>('[data-gallery-viewport]');
const track = viewport?.querySelector<HTMLElement>('[data-gallery-track]');
const initialSet = track?.querySelector<HTMLElement>('[data-gallery-set]');
const bullets = document.querySelector<HTMLElement>('[data-project-bullets]');

if (gallery && viewport && track && initialSet) {
  attachGallery(gallery, viewport, track, initialSet);
}

function attachGallery(gallery: HTMLElement, viewport: HTMLElement, track: HTMLElement, initialSet: HTMLElement) {
  const desktopMotion = matchMedia('(prefers-reduced-motion: no-preference)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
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
  const reelOffset = () => period * turns * (transition?.effect?.getComputedTiming().progress ?? 0);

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
    if (now >= resumeAt && visible) offset -= elapsed * .024;
    pending -= step;
    draw();
    if (visible || pending || transition?.playState === 'running') wake();
    else lastFrame = 0;
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = lastFrame = pending = 0;
  }

  function layout() {
    const nextPeriod = desktopMotion.matches && photos.childElementCount > 0 && !gallery.hidden
      ? photos.getBoundingClientRect().height : 0;

    if (!nextPeriod) {
      if (!period) return;
      stop();
      period = 0;
      track.replaceChildren(photos);
      track.style.removeProperty('transform');
      viewport.removeAttribute('data-looping');
      viewport.scrollTop = offset;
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
    viewport.setAttribute('data-looping', '');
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
    const sharp = { translate: '0 0', filter: 'blur(0)', opacity: 1 };
    const soft = { translate: period ? '0 0' : `0 ${outgoing ? 54 : -64}px`, filter: 'blur(6px)', opacity: 0 };
    turns = -1;
    const animation = track.animate(outgoing ? [sharp, soft] : [soft, sharp], {
      duration: outgoing ? 155 : 335,
      easing: outgoing ? 'cubic-bezier(.52,.05,.76,.58)' : 'cubic-bezier(.18,.68,.26,1)',
      fill: outgoing ? 'forwards' : 'none',
    });
    transition = animation;
    wake();
    return animation;
  }

  async function selectGallery() {
    const open = bullets?.querySelector<HTMLDetailsElement>('details[open]');
    const next = templates.get(open?.dataset.bullet) ?? overview;
    if (next === requested) return;
    requested = next;

    offset += reelOffset();
    transition?.cancel();
    transition = undefined;
    turns = 0;
    draw();

    if (next === selected) return;
    if (reducedMotion.matches || !next.childElementCount) {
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
    animateSet(false);
  }

  function queueScroll(distance: number) {
    resumeAt = performance.now() + 1500;
    pending = Math.max(-viewport.clientHeight, Math.min(viewport.clientHeight, pending + distance));
    wake();
  }

  viewport.addEventListener('wheel', (event) => {
    if (!matchMedia("(min-width: 48rem) and (pointer:fine)").matches || !period || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    queueScroll(event.deltaY * unit);
  }, { passive: false });

  viewport.addEventListener('keydown', (event) => {
    if (!period || event.altKey || event.ctrlKey || event.metaKey) return;
    const page = viewport.clientHeight * .85;
    const amounts: Record<string, number> = { ArrowDown: 48, ArrowUp: -48, PageDown: page, PageUp: -page, ' ': event.shiftKey ? -page : page };
    if (!amounts[event.key]) return;
    event.preventDefault();
    queueScroll(amounts[event.key]);
  });

  viewport.addEventListener('touchstart', () => { resumeAt = performance.now() + 3500; }, { passive:true });
  desktopMotion.addEventListener('change', layout);
  bullets?.addEventListener('toggle', () => { void selectGallery(); }, true);
  layout();
  void selectGallery();
}
