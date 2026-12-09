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
let hoveredProject: string | undefined;
let focusedProject: string | undefined;
let currentPreview: HTMLElement | undefined;

function projectAt(target: EventTarget | null) {
  if (target instanceof Element) {
    return target.closest<HTMLElement>('[data-project-preview]')?.dataset.projectPreview;
  }
}

function updatePreview() {
  const next = desktopPointer.matches ? previews.get(hoveredProject ?? focusedProject) : undefined;
  if (next && next !== currentPreview) {
    currentPreview?.removeAttribute('data-current');
    next.setAttribute('data-current', '');
    currentPreview = next;
  }
  preview?.toggleAttribute('data-visible', Boolean(next));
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
desktopPointer.addEventListener('change', resetPreview);

