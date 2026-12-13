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

  const stopEasing = () => {
    cancelAnimationFrame(frame);
    frame = lastFrame = 0;
  };

  const easeWheel = (now: number) => {
    const elapsed = lastFrame ? Math.min(now - lastFrame, 34) : 16;
    lastFrame = now;
    const remaining = target - position;
    const settled = Math.abs(remaining) <= 0.35;
    position += settled ? remaining : remaining * (1 - Math.exp(-elapsed / 82));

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
    const cycleFraction = cycle ? work.scrollTop / cycle : 1;
    const projectOffset = focusedProject
      ? focusedProject.getBoundingClientRect().top - originals.getBoundingClientRect().top
      : 0;
    work.style.setProperty('--work-cycle', nextCycle + 'px');
    work.scrollTop = cycle ? cycleFraction * nextCycle : nextCycle + projectOffset;
    cycle = nextCycle;
  };

  work.addEventListener('wheel', (event) => {
    if (!cycle || reducedMotion.matches || event.defaultPrevented || !event.cancelable ||
        event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

    event.preventDefault();
    if (!frame) position = target = work.scrollTop;

    const viewportHeight = work.clientHeight;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    const limit = viewportHeight * 1.5;
    const movement = target - position + event.deltaY * unit;
    target = position + Math.max(-limit, Math.min(movement, limit));

    if (!frame) frame = requestAnimationFrame(easeWheel);
  }, { passive: false });

  work.addEventListener('keydown', stopEasing);
  work.addEventListener('pointerdown', stopEasing);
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
