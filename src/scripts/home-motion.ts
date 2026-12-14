import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const header = document.querySelector('header')!;
const links = Array.from(header.querySelectorAll<HTMLAnchorElement>('nav a[href^="#"]'));
const sections = links.map(link => document.querySelector<HTMLElement>(link.hash)!);
let offset = 0;
let activeLink = -1;
function highlight() {
  const bottom = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  let active = 0;
  sections.forEach((section, i) => {
    if (bottom || section.getBoundingClientRect().top <= offset + 3) active = i;
  });
  if (active === activeLink) return;
  activeLink = active;
  links.forEach((link, i) => {
    if (i === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
function measure() {
  offset = header.offsetHeight + 16;
  document.body.style.setProperty('--nav-offset', offset + 'px');
  highlight();
}
measure();
new ResizeObserver(measure).observe(header);
window.addEventListener('scroll', highlight, { passive: true });

if (!reducedMotion.matches) {
  gsap.registerPlugin(ScrollTrigger);

  const lenis = new Lenis({ smoothWheel: true, lerp: .078 });
  header.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const section = document.querySelector<HTMLElement>(link.hash);
      if (!section) return;
      event.preventDefault();
      const destination = section.id === 'content' ? 0 :
        window.scrollY + section.getBoundingClientRect().top - offset;
      if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      section.focus({ preventScroll: true });
      lenis.scrollTo(destination, {
        duration: .95,
        easing: (t: number) => 1 - Math.pow(1 - t, 4),
      });
    });
  });
  const tick = (seconds: number) => lenis.raf(seconds * 1000);
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(tick);

  const loader = document.querySelector<HTMLElement>('#loader');
  const count = loader?.querySelector('span');

  function reveal() {
    loader?.remove();
    gsap.from('.hero h1, .hero .index', {
      y: 22,
      opacity: 0,
      duration: 0.6,
      stagger: 0.12,
      ease: 'power2.out',
      clearProps: 'opacity,transform',
    });
  }

  if (loader && count && !sessionStorage.getItem('portfolio-loaded')) {
    loader.hidden = false;
    const progress = { value: 0 };
    gsap.to(progress, {
      value: 100,
      duration: 0.65,
      ease: 'power1.out',
      onUpdate: () => { count.textContent = Math.round(progress.value) + '%'; },
      onComplete: () => {
        sessionStorage.setItem('portfolio-loaded', '1');
        gsap.to(loader, { opacity: 0, delay: 0.15, duration: 0.25, onComplete: reveal });
      },
    });
  } else {
    loader?.remove();
  }

  gsap.utils.toArray<HTMLElement>('.work article').forEach((article) => {
    if (window.matchMedia('(min-width: 761px)').matches || article.closest('[data-work-copy]') ||
        article.getBoundingClientRect().top < window.innerHeight) return;
    gsap.from(article, {
      y: 20,
      opacity: 0,
      duration: 0.55,
      ease: 'power2.out',
      clearProps: 'opacity,transform',
      scrollTrigger: { trigger: article, start: 'top 94%', once: true },
    });
  });
}

