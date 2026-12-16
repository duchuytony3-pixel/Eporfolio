const work = document.querySelector<HTMLElement>('[data-work]');
const originals = work?.querySelector<HTMLElement>('.work-group:not([data-work-copy])');
const desktop = matchMedia('(min-width: 761px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

if (work && originals && work.querySelector('[data-work-copy]')) {
  let cycle = 0;
  let frame = 0;
  let lastFrame = 0;
  let position = 0;
  let target = 0;
  let velocity = 0;
  let interacted = false;

  const stopEasing = () => {
    cancelAnimationFrame(frame);
    frame = lastFrame = velocity = 0;
  };

  const easeWheel = (now: number) => {
    const elapsed = lastFrame ? Math.min(now - lastFrame, 34) : 16;
    lastFrame = now;
    const remaining = target - position;
    // Critically damped spring, integrated over real frame time.
    const rate = 1 / 69;
    const decay = Math.exp(-elapsed * rate);
    const impulse = velocity - rate * remaining;
    const settled = Math.abs(remaining) < .25 && Math.abs(velocity) < .005;
    position = settled ? target : target + (impulse * elapsed - remaining) * decay;
    velocity = settled ? 0 : (velocity - rate * impulse * elapsed) * decay;

    // Recenter on the matching card in the next copy before an edge can clip the motion.
    const shift = Math.floor(position / cycle - 0.5) * cycle;
    position -= shift;
    target -= shift;
    work.scrollTop = position;

    if (settled) {
      frame = lastFrame = 0;
    } else {
      frame = requestAnimationFrame(easeWheel);
    }
  };

  const layout = () => {
    if (!desktop.matches) {
      if (!cycle) return;
      stopEasing();
      work.removeAttribute('data-looping');
      work.removeAttribute('data-lenis-prevent');
      work.removeAttribute('tabindex');
      work.style.removeProperty('--work-cycle');
      work.scrollTop = 0;
      cycle = 0;
      interacted = false;
      return;
    }

    work.setAttribute('data-looping', '');
    work.setAttribute('data-lenis-prevent', '');
    work.tabIndex = 0;

    const nextCycle = originals.getBoundingClientRect().height;
    if (!nextCycle || nextCycle === cycle) return;
    stopEasing();

    const focusedProject = Array.from(originals.querySelectorAll('article')).find(
      (article) => '#' + article.id === location.hash,
    );
    // The browser may already have clamped scrollTop to the resized scroll
    // range. Keep the first card aligned until the visitor actually scrolls.
    const cycleFraction = cycle && interacted ? work.scrollTop / cycle : 1;
    const projectOffset = focusedProject
      ? focusedProject.getBoundingClientRect().top - originals.getBoundingClientRect().top
      : 0;
    work.style.setProperty('--work-cycle', nextCycle + 'px');
    work.scrollTop = cycle && interacted ? cycleFraction * nextCycle : nextCycle + projectOffset;
    cycle = nextCycle;
  };

  work.addEventListener('wheel', (event) => {
    if (cycle && !event.ctrlKey && event.deltaY) interacted = true;
    if (!cycle || reducedMotion.matches || event.defaultPrevented || !event.cancelable ||
        event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

    event.preventDefault();
    if (!frame) position = target = work.scrollTop;

    const viewportHeight = work.clientHeight;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    const limit = viewportHeight * 1.5;
    if (velocity * event.deltaY < 0) {
      target = position;
      velocity = 0;
    }
    const movement = target - position + event.deltaY * unit;
    target = position + Math.max(-limit, Math.min(movement, limit));

    if (!frame) frame = requestAnimationFrame(easeWheel);
  }, { passive: false });

  const takeControl = () => {
    if (cycle) interacted = true;
    stopEasing();
  };
  work.addEventListener('keydown', takeControl);
  work.addEventListener('pointerdown', takeControl);
  reducedMotion.addEventListener('change', stopEasing);

  work.addEventListener('scroll', () => {
    if (!cycle || frame) return;
    const end = work.scrollHeight - work.clientHeight;
    if (work.scrollTop < 2) work.scrollTop += cycle;
    else if (work.scrollTop > end - 2) work.scrollTop -= cycle;
  }, { passive: true });

  new ResizeObserver(layout).observe(originals);
  desktop.addEventListener('change', layout);
  layout();
}
