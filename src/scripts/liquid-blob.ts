import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';

const surface = document.querySelector<HTMLCanvasElement>('#liquid-blob');
const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle');
const root = document.documentElement;
let lastThemeChange = -Infinity;
function isDarkMode() {
  return root.dataset.theme === 'dark';
}
themeToggle?.setAttribute('aria-pressed', String(isDarkMode()));
themeToggle?.addEventListener('click', () => {
  lastThemeChange = performance.now();
  const dark = !isDarkMode();
  if (dark) root.dataset.theme = 'dark';
  else delete root.dataset.theme;
  themeToggle.setAttribute('aria-pressed', String(dark));
  try { localStorage.setItem('portfolio-inverted', String(dark)); } catch {}
});

if (surface && motion.matches) {
  try {
    startBlob(surface);
  } catch {
    surface.hidden = true;
  }
}

function startBlob(canvas: HTMLCanvasElement) {
  const renderer = new Renderer({ canvas, alpha: true, premultipliedAlpha: false, dpr: Math.min(devicePixelRatio, 1.5) });
  const gl = renderer.gl;
  gl.clearColor(0, 0, 0, 0);

  const center = [0, 0];
  const target = [0, 0];
  const path = Array<number>(28).fill(0);
  const brushPath = path.slice();
  const brushScale = .8;
  const photos = Array.from(document.querySelectorAll<HTMLImageElement>('.project-color'));
  const heading = document.querySelector<HTMLElement>('#headline');
  const titleSurface = document.createElement('canvas');
  const titleContext = titleSurface.getContext('2d');
  const titlePadding = 20;
  const themeDuration = parseFloat(getComputedStyle(root).getPropertyValue('--theme-duration')) || 0;
  const titleTexture = new Texture(gl, { flipY: false, generateMipmaps: false, minFilter: gl.LINEAR });
  const textures = new Map(photos.map((photo) => {
    const texture = new Texture(gl, { flipY: false, generateMipmaps: false, minFilter: gl.LINEAR });
    if (photo.complete && photo.naturalWidth) texture.image = photo;
    else photo.addEventListener('load', () => { texture.image = photo; wake(); }, { once: true });
    return [photo, texture] as const;
  }));
  const uniforms = {
    brushPath: { value: brushPath },
    viewport: { value: [innerWidth, innerHeight] },
    photoBounds: { value: [-1, -1, -1, -1] },
    photoTexture: { value: new Texture(gl) },
    photoAspect: { value: 1 },
    titleBounds: { value: [-1, -1, -1, -1] },
    titleTexture: { value: titleTexture },
    opacity: { value: 0 },
    time: { value: 0 },
    darkMode: { value: 0 },
  };
  const program = new Program(gl, {
    transparent: true,
    depthTest: false,
    uniforms,
    vertex: `
      attribute vec2 position;
      attribute vec2 uv;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `,
    fragment: `
      precision highp float;
      varying vec2 vUv;
      uniform vec2 brushPath[14];
      uniform vec2 viewport;
      uniform vec4 photoBounds;
      uniform sampler2D photoTexture;
      uniform float photoAspect;
      uniform vec4 titleBounds;
      uniform sampler2D titleTexture;
      uniform float opacity;
      uniform float time;
      uniform float darkMode;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 cell = floor(p);
        vec2 weight = fract(p);
        weight = weight * weight * (3.0 - 2.0 * weight);
        return mix(
          mix(hash(cell), hash(cell + vec2(1.0, 0.0)), weight.x),
          mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), weight.x),
          weight.y
        );
      }

      const float brushScale = ${brushScale.toFixed(2)};

      float inkMask(vec2 offset, float radius) {
        return 1.0 - smoothstep(radius - brushScale, radius + brushScale, length(offset));
      }

      void main() {
        vec2 pixel = vec2(vUv.x, 1.0 - vUv.y) * viewport;
        bool inPhoto = all(greaterThanEqual(pixel, photoBounds.xy)) &&
          all(lessThanEqual(pixel, photoBounds.zw));
        bool inTitle = all(greaterThanEqual(pixel, titleBounds.xy)) &&
          all(lessThanEqual(pixel, titleBounds.zw));
        if (darkMode > .5 && !inPhoto && !inTitle) discard;
        vec2 fromPointer = pixel - brushPath[0];
        // The first segment's rounded cap has the same radius as its body.
        const float brushRadius = 48.0 * brushScale;
        float edge = 0.0;
        for (int i = 0; i < 13; i++) {
          if (edge >= 1.0) break;
          vec2 start = brushPath[i];
          vec2 segment = brushPath[i + 1] - start;
          float span = max(dot(segment, segment), .25);
          vec2 offset = pixel - start;
          float along = clamp(dot(offset, segment) / span, 0.0, 1.0);
          float age = (float(i) + along) / 13.0;
          vec2 local = offset - segment * along;
          if (dot(local, local) > (brushRadius + 2.0) * (brushRadius + 2.0)) continue;
          vec2 crosswise = vec2(-segment.y, segment.x) * inversesqrt(span);
          float taper = 1.0 - smoothstep(.12, 1.0, age);
          float width = brushRadius * mix(.035, .86, taper);
          float mainStroke = inkMask(local, width);

          // Separate bristles from the body as the brush lifts.
          float split = smoothstep(.12, .43, age);
          float strandWidth = mix(1.1, 3.3, taper) * brushScale;
          float spread = split * brushScale;
          float upper = inkMask(local - crosswise * (width * .80 + 11.0 * spread), strandWidth);
          float lower = inkMask(local + crosswise * (width * .78 + 8.0 * spread), strandWidth * .76);
          float outer = inkMask(local - crosswise * (width * .70 + 17.0 * spread), strandWidth * .46);
          float bristles = max(upper, max(lower * .90, outer * .72));
          float density = max(mainStroke, bristles * split) * (1.0 - smoothstep(.72, 1.0, age));
          edge = max(edge, density);
        }
        if (edge < .003) discard;
        vec2 flow = pixel * .047 + vec2(-time * .65, time * .9);
        vec2 drift = vec2(noise(flow) - .5, noise(flow + 8.0) - .5) * 12.0;
        float distanceFromPointer = length(fromPointer);
        vec2 direction = fromPointer / max(distanceFromPointer, 1.0);
        float wave = sin(distanceFromPointer * .15 - time * 9.0);
        if (inPhoto) {
          vec2 size = photoBounds.zw - photoBounds.xy;
          float aspect = size.x / size.y;
          vec2 crop = vec2(min(1.0, aspect / photoAspect), min(1.0, photoAspect / aspect));
          vec2 uv = ((pixel - photoBounds.xy) / size - .5) * crop + .5;
          if (darkMode > .5) {
            // Shift the sampling position without altering the image's colors.
            vec2 offset = (direction * wave * 3.5 + drift * .14) * edge * opacity;
            vec2 warpedUv = clamp(uv + offset / size * crop, .5 - crop * .5, .5 + crop * .5);
            gl_FragColor = vec4(texture2D(photoTexture, warpedUv).rgb, min(1.0, edge * 1.4) * opacity);
            return;
          }
          vec2 refraction = drift * .00008;
          vec3 color = texture2D(photoTexture, uv + refraction).rgb;
          float fringe = edge * (1.0 - edge);
          color.r = mix(color.r, texture2D(photoTexture, uv + vec2(.003, 0.0)).r, fringe);
          color.b = mix(color.b, texture2D(photoTexture, uv - vec2(.003, 0.0)).b, fringe);
          gl_FragColor = vec4(color, min(1.0, edge * 1.9) * opacity);
          return;
        }
        vec3 ink = vec3(0.0);
        if (inTitle) {
          vec2 size = titleBounds.zw - titleBounds.xy;
          vec2 titleUv = (pixel - titleBounds.xy) / size;
          float glyph = texture2D(titleTexture, titleUv).a;
          if (darkMode > .5) {
            // Repaint the nearby glyphs at shifted positions, including their background.
            vec2 displacement = (direction * wave * 11.0 + drift * .30) * edge * opacity;
            float bentGlyph = texture2D(titleTexture, titleUv + displacement / size).a;
            if (max(glyph, bentGlyph) < .003) discard;
            vec3 titleColor = mix(vec3(14.0 / 255.0), vec3(1.0), bentGlyph);
            gl_FragColor = vec4(titleColor, min(1.0, edge * 1.25) * opacity);
            return;
          }
          ink = mix(ink, vec3(1.0), glyph);
        }
        if (darkMode > .5) discard;
        gl_FragColor = vec4(ink, edge * opacity * .88);
      }
    `,
  });
  const scene = new Mesh(gl, { geometry: new Triangle(gl), program });
  let frame = 0;
  let opacityTarget = 0;
  let lastMove = 0;

  function updatePhotoMask() {
    uniforms.photoBounds.value = [-1, -1, -1, -1];
    let selected: { photo: HTMLImageElement; box: DOMRect } | undefined;
    let closest = Infinity;
    for (const photo of photos) {
      if (!photo.naturalWidth) continue;
      const box = photo.parentElement!.getBoundingClientRect();
      for (let index = 0; index < brushPath.length; index += 2) {
        const x = brushPath[index];
        const y = brushPath[index + 1];
        const dx = Math.max(box.left - x, x - box.right, 0);
        const dy = Math.max(box.top - y, y - box.bottom, 0);
        const distance = Math.hypot(dx, dy);
        // Prefer the image closest to the head when the trail spans two covers.
        const score = distance + index;
        if (distance < 100 * brushScale && score < closest) {
          closest = score;
          selected = { photo, box };
        }
      }
    }
    if (!selected) return;
    const { photo, box } = selected;
    uniforms.photoBounds.value = [box.left, box.top, box.right, box.bottom];
    uniforms.photoTexture.value = textures.get(photo)!;
    uniforms.photoAspect.value = photo.naturalWidth / photo.naturalHeight;
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    uniforms.viewport.value = [innerWidth, innerHeight];
    if (!heading || !titleContext) return;
    const box = heading.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const width = box.width + 2 * titlePadding;
    const height = box.height + 2 * titlePadding;
    titleSurface.width = Math.ceil(width * 2);
    titleSurface.height = Math.ceil(height * 2);
    titleContext.scale(titleSurface.width / width, titleSurface.height / height);
    const style = getComputedStyle(heading);
    titleContext.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    titleContext.letterSpacing = style.letterSpacing;
    titleContext.fillStyle = 'white';
    const baselineMarker = document.createElement('i');
    baselineMarker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    heading.querySelectorAll('span').forEach((line) => {
      line.append(baselineMarker);
      const baseline = baselineMarker.getBoundingClientRect().top - box.top;
      baselineMarker.remove();
      titleContext.fillText(line.textContent ?? '', titlePadding, titlePadding + baseline);
    });
    titleTexture.image = titleSurface;
    titleTexture.needsUpdate = true;
  }
  function render(timestamp: number) {
    frame = 0;
    uniforms.time.value = timestamp / 1000;
    uniforms.darkMode.value = Number(isDarkMode());
    uniforms.titleBounds.value = [-1, -1, -1, -1];
    if (heading && titleTexture.image && timestamp - lastThemeChange >= themeDuration && !heading.style.opacity) {
      const box = heading.getBoundingClientRect();
      uniforms.titleBounds.value = [
        box.left - titlePadding, box.top - titlePadding,
        box.right + titlePadding, box.bottom + titlePadding,
      ];
    }
    if (timestamp - lastMove > 180) opacityTarget = 0;
    center[0] += (target[0] - center[0]) * .62;
    center[1] += (target[1] - center[1]) * .62;
    path[0] = center[0];
    path[1] = center[1];
    for (let index = 2; index < path.length; index += 2) {
      const dx = path[index - 2] - path[index];
      const dy = path[index - 1] - path[index + 1];
      const blend = Math.max(.30, 1 - 52 / Math.max(1, Math.hypot(dx, dy)));
      path[index] += dx * blend;
      path[index + 1] += dy * blend;
    }
    brushPath[0] = path[0];
    brushPath[1] = path[1];
    for (let index = 2; index < path.length; index++) {
      const smoothed = index < path.length - 2
        ? path[index] * .64 + (path[index - 2] + path[index + 2]) * .18
        : path[index];
      const origin = brushPath[index % 2];
      brushPath[index] = origin + (smoothed - origin) * brushScale;
    }
    uniforms.opacity.value += (opacityTarget - uniforms.opacity.value) * (opacityTarget ? .23 : .055);
    updatePhotoMask();
    renderer.render({ scene });

    if (opacityTarget || uniforms.opacity.value > .01) wake();
    else if (!opacityTarget) canvas.hidden = true;
  }
  function wake() {
    if (!frame && !document.hidden && motion.matches) frame = requestAnimationFrame(render);
  }
  function hide() {
    opacityTarget = 0;
    wake();
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.hidden = true;
    uniforms.opacity.value = 0;
    opacityTarget = 0;
  }

  resize();
  document.fonts.ready.then(() => { resize(); wake(); });
  photos.forEach((photo) => photo.parentElement?.classList.add('webgl-ready'));
  window.addEventListener('scroll', () => { if (!canvas.hidden) wake(); }, { passive: true });
  window.addEventListener('resize', () => { resize(); wake(); });
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !motion.matches || document.hidden) return;
    if (canvas.hidden) {
      center[0] = event.clientX;
      center[1] = event.clientY;
      for (let index = 0; index < path.length; index += 2) {
        path[index] = event.clientX;
        path[index + 1] = event.clientY;
      }
      canvas.hidden = false;
    }
    target[0] = event.clientX;
    target[1] = event.clientY;
    lastMove = performance.now();
    opacityTarget = 1;
    wake();
  });
  document.documentElement.addEventListener('pointerleave', hide);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  motion.addEventListener('change', pause);
  canvas.addEventListener('webglcontextlost', () => {
    pause();
    photos.forEach((photo) => photo.parentElement?.classList.remove('webgl-ready'));
  });
}

