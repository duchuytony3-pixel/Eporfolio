import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

if (!reducedMotion.matches) {
  gsap.registerPlugin(ScrollTrigger);

  const lenis = new Lenis({ smoothWheel: true });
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

