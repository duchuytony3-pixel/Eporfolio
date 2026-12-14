import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';

const surface = document.querySelector<HTMLCanvasElement>('#liquid-blob');
const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle');
const root = document.documentElement;
let lastThemeChange = -Infinity;
function isDarkMode() {
  return root.dataset.theme === 'dark';
}
themeToggle?.addEventListener('click', () => {
  lastThemeChange = performance.now();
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
  const headVelocity = [0, 0];
  const target = [0, 0];
  const previousTarget = [0, 0];
  const controlPoints = 14;
  const brushPoints = controlPoints * 2 - 1;
  const path = Array<number>(controlPoints * 2).fill(0);
  const brushPath = Array<number>(brushPoints * 2).fill(0);
  const brushSamples = Array<number>(brushPoints * 4).fill(0);
  const brushBounds = [0, 0, 0, 0];
  const brushScale = .8;
  const photos = Array.from(document.querySelectorAll<HTMLImageElement>('.project-color'));
  const heading = document.querySelector<HTMLElement>('#headline');
  const titleSurface = document.createElement('canvas');
  const titleContext = titleSurface.getContext('2d');
  const titlePadding = 20;
  const themeDuration = parseFloat(getComputedStyle(root).getPropertyValue('--theme-duration')) || 0;
  const titleTexture = new Texture(gl, { flipY: false, generateMipmaps: false, minFilter: gl.LINEAR });
  // Repeated cards use the same GPU texture when the reel wraps.
  const bySource = new Map<string, Texture>();
  const textures = new Map(photos.map((photo) => {
    const src = photo.currentSrc || photo.src;
    const cached = bySource.get(src);
    if (cached) return [photo, cached] as const;
    const texture = new Texture(gl, { flipY: false, generateMipmaps: false, minFilter: gl.LINEAR });
    if (photo.complete && photo.naturalWidth) texture.image = photo;
    else photo.addEventListener('load', () => { texture.image = photo; wake(); }, { once: true });
    bySource.set(src, texture);
    return [photo, texture] as const;
  }));
  const uniforms = {
    brushSamples: { value: brushSamples },
    brushBounds: { value: brushBounds },
    viewport: { value: [innerWidth, innerHeight] },
    photoClip: { value: [-1, -1, -1, -1] },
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
      uniform vec4 brushSamples[${brushPoints}];
      uniform vec4 brushBounds;
      uniform vec2 viewport;
      uniform vec4 photoClip;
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
        float feather = min(2.0 * brushScale, radius * .8);
        return 1.0 - smoothstep(radius - feather, radius + feather, length(offset));
      }

      void main() {
        vec2 pixel = vec2(vUv.x, 1.0 - vUv.y) * viewport;
        if (any(lessThan(pixel, brushBounds.xy)) || any(greaterThan(pixel, brushBounds.zw))) discard;
        bool inPhoto = all(greaterThanEqual(pixel, photoClip.xy)) &&
          all(lessThanEqual(pixel, photoClip.zw));
        bool inTitle = all(greaterThanEqual(pixel, titleBounds.xy)) &&
          all(lessThanEqual(pixel, titleBounds.zw));
        if (darkMode > .5 && !inPhoto && !inTitle) discard;
        vec2 fromPointer = pixel - brushSamples[0].xy;
        // The first segment's rounded cap has the same radius as its body.
        const float brushRadius = 48.0 * brushScale;
        float coverage = 0.0;
        float ageWeight = 0.0;
        float weightedAge = 0.0;
        for (int i = 0; i < ${brushPoints - 1}; i++) {
          vec4 start = brushSamples[i];
          vec4 end = brushSamples[i + 1];
          vec2 segment = end.xy - start.xy;
          float span = max(dot(segment, segment), .25);
          vec2 offset = pixel - start.xy;
          float along = clamp(dot(offset, segment) / span, 0.0, 1.0);
          float age = (float(i) + along) / ${(brushPoints - 1).toFixed(1)};
          vec2 local = offset - segment * along;
          float distanceToPath = dot(local, local);
          if (distanceToPath > (brushRadius + 2.0) * (brushRadius + 2.0)) continue;
          // Blend the fade across neighbouring segments instead of switching at their edges.
          float proximity = 1.0 / (1.0 + distanceToPath * .035);
          float weight = sqrt(span) * proximity * proximity * proximity;
          ageWeight += weight;
          weightedAge += age * weight;
          vec2 crosswise = mix(start.zw, end.zw, along);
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
          coverage = max(coverage, max(mainStroke, bristles * split));
        }
        // Fade the finished stroke along the path so overlapping segments share one gradient.
        float trailAge = weightedAge / max(ageWeight, .000001);
        float edge = coverage * (1.0 - smoothstep(.52, 1.0, trailAge));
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
  let previousFrame = 0;
  let lastMove = -Infinity;

  function updateBrushPath() {
    brushPath[0] = path[0];
    brushPath[1] = path[1];
    // Sample each rounded bend between the midpoints of consecutive control points.
    for (let index = 2; index < path.length - 2; index += 2) {
      const sample = index * 2 - 2;
      for (let axis = 0; axis < 2; axis++) {
        const previous = path[index - 2 + axis];
        const current = path[index + axis];
        const next = path[index + 2 + axis];
        brushPath[sample + axis] = (previous + current) * .5;
        brushPath[sample + 2 + axis] = (previous + 6 * current + next) * .125;
      }
    }
    for (let axis = 0; axis < 2; axis++) {
      const last = path[path.length - 2 + axis];
      brushPath[brushPath.length - 4 + axis] = (path[path.length - 4 + axis] + last) * .5;
      brushPath[brushPath.length - 2 + axis] = last;
    }

    brushBounds[0] = brushBounds[2] = path[0];
    brushBounds[1] = brushBounds[3] = path[1];
    for (let index = 2; index < brushPath.length; index += 2) {
      const x = path[0] + (brushPath[index] - path[0]) * brushScale;
      const y = path[1] + (brushPath[index + 1] - path[1]) * brushScale;
      brushPath[index] = x;
      brushPath[index + 1] = y;
      brushBounds[0] = Math.min(brushBounds[0], x);
      brushBounds[1] = Math.min(brushBounds[1], y);
      brushBounds[2] = Math.max(brushBounds[2], x);
      brushBounds[3] = Math.max(brushBounds[3], y);
    }
    // Use the same normal on either side of each join, so the bristles bend together.
    for (let index = 0; index < brushPath.length; index += 2) {
      const before = Math.max(0, index - 2);
      const after = Math.min(brushPath.length - 2, index + 2);
      const dx = brushPath[after] - brushPath[before];
      const dy = brushPath[after + 1] - brushPath[before + 1];
      const length = Math.max(.5, Math.hypot(dx, dy));
      brushSamples[index * 2] = brushPath[index];
      brushSamples[index * 2 + 1] = brushPath[index + 1];
      brushSamples[index * 2 + 2] = -dy / length;
      brushSamples[index * 2 + 3] = dx / length;
    }
    const padding = 42;
    brushBounds[0] -= padding;
    brushBounds[1] -= padding;
    brushBounds[2] += padding;
    brushBounds[3] += padding;
  }

  function advanceTrail(elapsed: number) {
    // Smaller steps keep the same bend when frames arrive at different rates.
    const steps = Math.max(1, Math.ceil(elapsed / 4.17));
    const step = elapsed / steps;
    const response = 1 / 19;
    const damping = Math.exp(-step * response);
    for (let tick = 0; tick < steps; tick++) {
      for (let axis = 0; axis < 2; axis++) {
        const sample = previousTarget[axis] + (target[axis] - previousTarget[axis]) * (tick + 1) / steps;
        const offset = center[axis] - sample;
        const velocity = headVelocity[axis] + offset * response;
        center[axis] = sample + (offset + velocity * step) * damping;
        headVelocity[axis] = (headVelocity[axis] - velocity * step * response) * damping;
        path[axis] = center[axis];
      }
      for (let index = 2; index < path.length; index += 2) {
        const dx = path[index - 2] - path[index];
        const dy = path[index - 1] - path[index + 1];
        const stretch = 1 - Math.exp(-Math.hypot(dx, dy) / 90);
        const follow = 1 - Math.exp(-step * (1 + 3.1 * stretch * stretch) / 49);
        path[index] += dx * follow;
        path[index + 1] += dy * follow;
      }
    }
  }

  const reel = document.querySelector<HTMLElement>('[data-work]');
  const reelPhotos = new Set(photos.filter(photo => reel?.contains(photo)));

  function updatePhotoMask() {
    // The fixed canvas must respect the reel's overflow clip, including loop copies.
    uniforms.photoClip.value = [-1, -1, -1, -1];
    const clip = reel?.getBoundingClientRect();
    uniforms.photoBounds.value = [-1, -1, -1, -1];
    let selected: { photo: HTMLImageElement; box: DOMRect; visible: number[] } | undefined;
    let closest = Infinity;
    for (const photo of photos) {
      if (!photo.naturalWidth) continue;
      const bounds = reelPhotos.has(photo) ? clip : undefined;
      if (bounds && (bounds.bottom <= 0 || bounds.top >= innerHeight)) continue;
      const box = photo.parentElement!.getBoundingClientRect();
      const left = Math.max(0, box.left, bounds?.left ?? 0);
      const top = Math.max(0, box.top, bounds?.top ?? 0);
      const right = Math.min(innerWidth, box.right, bounds?.right ?? innerWidth);
      const bottom = Math.min(innerHeight, box.bottom, bounds?.bottom ?? innerHeight);
      if (left >= right || top >= bottom) continue;
      for (let index = 0; index < brushPath.length; index += 4) {
        const x = brushPath[index];
        const y = brushPath[index + 1];
        const dx = Math.max(left - x, x - right, 0);
        const dy = Math.max(top - y, y - bottom, 0);
        const distance = Math.hypot(dx, dy);
        // Prefer the image closest to the head when the trail spans two covers.
        const score = distance + index * .5;
        if (distance < 100 * brushScale && score < closest) {
          closest = score;
          selected = { photo, box, visible: [left, top, right, bottom] };
        }
      }
    }
    if (!selected) return;
    const { photo, box } = selected;
    uniforms.photoClip.value = selected.visible;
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
    const elapsed = previousFrame ? Math.max(0, Math.min(50, timestamp - previousFrame)) : 1000 / 60;
    previousFrame = timestamp;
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
    const idle = Math.min(1, Math.max(0, (timestamp - lastMove - 55) / 370));
    const opacityTarget = 1 - idle * idle * (3 - 2 * idle);
    advanceTrail(elapsed);
    previousTarget[0] = target[0];
    previousTarget[1] = target[1];
    updateBrushPath();
    const fadeTime = opacityTarget > uniforms.opacity.value ? 48 : 80;
    uniforms.opacity.value += (opacityTarget - uniforms.opacity.value) * (1 - Math.exp(-elapsed / fadeTime));
    updatePhotoMask();
    // Clear the previous stroke but shade only the current brush rectangle.
    const sx = gl.drawingBufferWidth / innerWidth;
    const sy = gl.drawingBufferHeight / innerHeight;
    const left = Math.floor(brushBounds[0] * sx);
    const bottom = Math.floor((innerHeight - brushBounds[3]) * sy);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, bottom, Math.ceil(brushBounds[2] * sx) - left,
      Math.ceil((innerHeight - brushBounds[1]) * sy) - bottom);
    renderer.render({ scene, clear: false });
    gl.disable(gl.SCISSOR_TEST);

    if (opacityTarget || uniforms.opacity.value > .01) wake();
    else {
      canvas.hidden = true;
      previousFrame = 0;
    }
  }
  function wake() {
    if (!frame && !document.hidden && motion.matches) frame = requestAnimationFrame(render);
  }
  function hide() {
    lastMove = -Infinity;
    wake();
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    previousFrame = 0;
    canvas.hidden = true;
    uniforms.opacity.value = 0;
    lastMove = -Infinity;
  }

  resize();
  document.fonts.ready.then(() => { resize(); wake(); });
  photos.forEach((photo) => photo.parentElement?.classList.add('webgl-ready'));
  window.addEventListener('scroll', () => { if (!canvas.hidden) wake(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { resize(); wake(); });
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !motion.matches || document.hidden) return;
    if (canvas.hidden) {
      previousTarget[0] = center[0] = event.clientX;
      previousTarget[1] = center[1] = event.clientY;
      headVelocity[0] = headVelocity[1] = 0;
      for (let index = 0; index < path.length; index += 2) {
        path[index] = event.clientX;
        path[index + 1] = event.clientY;
      }
      canvas.hidden = false;
    }
    target[0] = event.clientX;
    target[1] = event.clientY;
    lastMove = performance.now();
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

