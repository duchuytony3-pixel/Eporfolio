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

const desktopMotion = window.matchMedia(
  '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)',
);
const cursor = document.querySelector<HTMLElement>('#portfolio-cursor');
const preview = document.querySelector<HTMLElement>('#project-preview');
const previewImage = preview?.querySelector('img');
const previewLabel = preview?.querySelector('span');
let activeProject: HTMLElement | null = null;

function hidePointerEffects() {
  if (cursor) cursor.hidden = true;
  if (preview) preview.hidden = true;
  activeProject = null;
}

document.addEventListener('pointermove', (event) => {
  if (!desktopMotion.matches || event.pointerType !== 'mouse' || !cursor || !preview ||
      !previewImage || !previewLabel || !(event.target instanceof Element)) return;

  cursor.hidden = false;
  cursor.style.translate = (event.clientX - 4) + 'px ' + (event.clientY - 4) + 'px';
  cursor.classList.toggle('interactive', !!event.target.closest('a, button'));

  const project = event.target.closest<HTMLElement>('[data-project-title]');
  if (project !== activeProject) {
    activeProject = project;
    preview.hidden = !project;
    const image = project?.dataset.projectImage;
    previewImage.hidden = !image;
    previewLabel.hidden = !!image;
    if (image) previewImage.src = image;
    previewLabel.textContent = project?.dataset.projectTitle ?? '';
  }
  if (project) {
    const width = preview.offsetWidth;
    const height = preview.offsetHeight;
    const x = Math.max(8, Math.min(event.clientX + 22, innerWidth - width - 8));
    const y = Math.max(8, Math.min(event.clientY + 18, innerHeight - height - 8));
    preview.style.translate = x + 'px ' + y + 'px';
  }
});

document.documentElement.addEventListener('pointerleave', hidePointerEffects);
window.addEventListener('blur', hidePointerEffects);
desktopMotion.addEventListener('change', hidePointerEffects);

