const gallery = document.querySelector<HTMLElement>('[data-project-gallery]');
const viewport = gallery?.querySelector<HTMLElement>('[data-gallery-viewport]');
const track = viewport?.querySelector<HTMLElement>('[data-gallery-track]');
const overview = track?.querySelector<HTMLElement>('[data-gallery-set]');
const bullets = document.querySelector<HTMLElement>('[data-project-bullets]');

if (gallery && viewport && track && overview && bullets) {
  const sectionGalleries = new Map(
    Array.from(gallery.querySelectorAll<HTMLTemplateElement>('template[data-bullet-gallery]'), (template) => [
      template.dataset.bulletGallery,
      template.content.querySelector<HTMLElement>('[data-gallery-set]'),
    ] as const),
  );
  let currentSet = overview;

  const selectGallery = () => {
    const activeSection = bullets.querySelector<HTMLDetailsElement>('details[open]');
    const nextSet = sectionGalleries.get(activeSection?.dataset.bullet) ?? overview;
    if (nextSet === currentSet) return;

    currentSet = nextSet;
    track.replaceChildren(nextSet.cloneNode(true));
    viewport.scrollTop = 0;
    gallery.hidden = !nextSet.childElementCount;
  };

  bullets.addEventListener('toggle', selectGallery, true);
  selectGallery();
}
