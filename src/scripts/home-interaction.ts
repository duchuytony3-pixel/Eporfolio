const contact = document.querySelector<HTMLElement>('[data-copy-email]');
const status = document.querySelector<HTMLElement>('#copy-status');
let feedbackTimer: number;

contact?.addEventListener('click', async (event) => {
  const email = contact.dataset.copyEmail;
  if (!email || !navigator.clipboard) return;

  event.preventDefault();
  try {
    await navigator.clipboard.writeText(email);
    if (status) status.textContent = 'Email copied!';
    window.clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => {
      if (status) status.textContent = '';
    }, 2000);
  } catch {
    window.location.hash = 'contact';
  }
});

const desktopPointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const preview = document.querySelector<HTMLElement>('#project-preview');
const previews = new Map(
  Array.from(preview?.querySelectorAll<HTMLElement>('[data-preview-for]') ?? [], (panel) =>
    [panel.dataset.previewFor, panel] as const,
  ),
);
let hoveredProject: HTMLElement | undefined;
let focusedProject: HTMLElement | undefined;
let currentPreview: HTMLElement | undefined;
let openIndexItem: HTMLElement | undefined;

function projectAt(target: EventTarget | null) {
  if (target instanceof Element) {
    return target.closest<HTMLElement>('[data-project-preview]') ?? undefined;
  }
}

function updatePreview() {
  if (!preview) return;
  const anchor = desktopPointer.matches ? hoveredProject ?? focusedProject : undefined;
  const next = anchor && previews.get(anchor.dataset.projectPreview);
  const indexItem = next && anchor?.hasAttribute('data-index-item') ? anchor : undefined;
  if (indexItem !== openIndexItem) {
    openIndexItem?.removeAttribute('data-index-open');
    indexItem?.setAttribute('data-index-open', '');
    openIndexItem = indexItem;
  }
  if (!anchor || !next || indexItem) {
    preview.removeAttribute('data-visible');
    return;
  }

  const gap = 8;
  const rect = anchor.getBoundingClientRect();
  const viewport = document.documentElement;
  const top = rect.bottom + gap;
  const available = viewport.clientHeight - top - gap;
  if (rect.bottom <= 0 || available <= 0) {
    preview.removeAttribute('data-visible');
    return;
  }
  const left = Math.max(gap, Math.min(rect.left, viewport.clientWidth - preview.offsetWidth - gap));
  preview.style.setProperty('--preview-top', `${top}px`);
  preview.style.setProperty('--preview-left', `${left}px`);
  preview.style.setProperty('--preview-space', `${available}px`);

  if (next !== currentPreview) {
    currentPreview?.removeAttribute('data-current');
    next.setAttribute('data-current', '');
    currentPreview = next;
  }
  preview.setAttribute('data-visible', '');
}

document.addEventListener('pointerover', (event) => {
  if (event.pointerType !== 'mouse') return;
  hoveredProject = projectAt(event.target);
  updatePreview();
});

document.documentElement.addEventListener('pointerleave', () => {
  hoveredProject = undefined;
  updatePreview();
});

document.addEventListener('focusin', (event) => {
  if (event.target instanceof Element && event.target.matches(':focus-visible')) {
    focusedProject = projectAt(event.target);
    hoveredProject = undefined;
    updatePreview();
  }
});

document.addEventListener('focusout', () => {
  focusedProject = undefined;
  updatePreview();
});

function resetPreview() {
  hoveredProject = undefined;
  focusedProject = undefined;
  updatePreview();
}

window.addEventListener('blur', resetPreview);
window.addEventListener('pagehide', resetPreview);
window.addEventListener('scroll', updatePreview, { passive: true });
window.addEventListener('resize', updatePreview);
desktopPointer.addEventListener('change', resetPreview);

