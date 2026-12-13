const work = document.querySelector<HTMLElement>('[data-work]');
const originals = work?.querySelector<HTMLElement>('.work-group:not([data-work-copy])');
const desktop = matchMedia('(min-width: 761px)');

if (work && originals && work.querySelector('[data-work-copy]')) {
  let cycle = 0;

  const layout = () => {
    if (!desktop.matches) {
      if (!cycle) return;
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

    const focusedProject = Array.from(originals.querySelectorAll('article')).find(
      (article) => '#' + article.id === location.hash,
    );
    const position = cycle ? work.scrollTop / cycle : 1;
    const projectOffset = focusedProject
      ? focusedProject.getBoundingClientRect().top - originals.getBoundingClientRect().top
      : 0;
    work.style.setProperty('--work-cycle', nextCycle + 'px');
    work.scrollTop = cycle ? position * nextCycle : nextCycle + projectOffset;
    cycle = nextCycle;
  };

  work.addEventListener('scroll', () => {
    if (!cycle) return;
    const end = work.scrollHeight - work.clientHeight;
    if (work.scrollTop < 2) work.scrollTop += cycle;
    else if (work.scrollTop > end - 2) work.scrollTop -= cycle;
  }, { passive: true });

  new ResizeObserver(layout).observe(originals);
  desktop.addEventListener('change', layout);
  layout();
}
