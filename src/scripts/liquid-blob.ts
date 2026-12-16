import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';

const surface = document.querySelector<HTMLCanvasElement>('#liquid-blob');
const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const root = document.documentElement;

if (surface) {
  const enable = () => {
    if (!motion.matches) return;
    motion.removeEventListener('change', enable);
    try {
      startBlob(surface);
    } catch {
      surface.hidden = true;
    }
  };
  motion.addEventListener('change', enable);
  enable();
}

function startBlob(canvas: HTMLCanvasElement) {
  const options = { alpha: true, depth: false, premultipliedAlpha: false };
  if (!canvas.getContext('webgl2', options) && !canvas.getContext('webgl', options)) return;
  const renderer = new Renderer({ canvas, ...options, dpr: Math.min(devicePixelRatio, 1.5) });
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
  const header = document.querySelector('body > header');
  const photos = Array.from(document.querySelectorAll<HTMLImageElement>('.cover .project-image'));
  const gallery = document.querySelector<HTMLElement>('[data-project-gallery]');
  const galleryWindow = gallery?.querySelector<HTMLElement>('[data-gallery-viewport]');
  // Repeated cards use the same GPU texture when the reel wraps.
  const bySource = new Map<string, Texture>();
  // file:// images have opaque origins. Leave those to the CSS hover effect.
  function canSample(src: string) {
    const url = new URL(src, location.href);
    return url.protocol === 'data:' || (url.protocol !== 'file:' && url.origin === location.origin);
  }
  // Rasterise only nearby text, keeping photographs on their own shader path.
  const glyphs = document.createElement('canvas');
  const ctx = glyphs.getContext('2d')!;
  const lettering = new Texture(gl, { flipY:false, generateMipmaps:false, minFilter:gl.LINEAR });
  const smoke = new Texture(gl, { flipY:false, generateMipmaps:false, minFilter:gl.LINEAR });
  const uniforms = {
    nativeInk: {value: 0},
    smoke: {value: smoke},
    smokeBox: {value: [-1,-1,-1,-1]},
    lettering: {value: lettering},
    textBox: {value: [-1,-1,-1,-1]},
    brushSamples: { value: brushSamples },
    brushBounds: { value: brushBounds },
    viewport: { value: [innerWidth, innerHeight] },
    photoClip: { value: [-1, -1, -1, -1] },
    photoBounds: { value: [-1, -1, -1, -1] },
    photoTexture: { value: new Texture(gl) },
    photoAspect: { value: 1 },
    opacity: { value: 0 },
    time: { value: 0 },
    darkMode: { value: 0 },
    galleryMode: { value: Number(!!gallery) },
  };
  const program = new Program(gl, {
    // Write straight alpha directly. The browser composites the canvas once.
    transparent: false,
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
      uniform float opacity;
      uniform float time;
      uniform sampler2D smoke;
      uniform float nativeInk;
      uniform vec4 smokeBox;
      uniform sampler2D lettering;
      uniform vec4 textBox;
      uniform float darkMode;
      uniform float galleryMode;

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
          if (photoAspect <= 0.0) discard;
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
          if (galleryMode > .5) {
            vec3 original = texture2D(photoTexture, uv).rgb;
            float gray = dot(original, vec3(.2126, .7152, .0722));
            gl_FragColor = vec4(vec3(gray), min(1.0, edge * 1.9) * opacity);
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
        vec3 ink = vec3(.14);
        float alpha = min(1.0, edge * 1.35) * opacity;
        if (nativeInk > .5) {
          // Exclusion on the monochrome section gives charcoal on white
          // and light strokes over the actual DOM glyphs and smoke detail.
          gl_FragColor = vec4(vec3(.86), alpha);
          return;
        }
        bool onSmoke = all(greaterThanEqual(pixel,smokeBox.xy)) && all(lessThan(pixel,smokeBox.zw));
        vec2 ripple = (direction * wave * 3.5 + drift * .14) * edge * opacity;
        if (onSmoke) {
          vec2 pos = pixel + (darkMode > .5 ? ripple : vec2(0.));
          vec4 texel = texture2D(smoke, (pos-smokeBox.xy)/(smokeBox.zw-smokeBox.xy));
          float detail = texel.a * max(0., 1. - 1.14 * dot(texel.rgb,vec3(.2126,.7152,.0722)));
          ink = darkMode > .5 ? vec3(mix(14./255.,1.,detail)) : mix(ink,vec3(1.),detail);
        }
        if (all(greaterThanEqual(pixel,textBox.xy)) && all(lessThan(pixel,textBox.zw))) {
          vec2 size = textBox.zw - textBox.xy;
          vec2 uv = (pixel - textBox.xy) / size;
          float glyph = texture2D(lettering, uv).a;
          if (darkMode > .5) {
            vec2 shift = (direction * wave * 3.5 + drift * .14) * edge * opacity;
            vec4 bent = texture2D(lettering, uv + shift / size);
            if (!onSmoke && max(glyph,bent.a) < .002) discard;
            gl_FragColor = vec4(mix(onSmoke ? ink : vec3(14.0/255.0), bent.rgb, bent.a), alpha);
            return;
          }
          ink = mix(ink, vec3(1.), glyph);
        } else if (!onSmoke && darkMode > .5) discard;
        gl_FragColor = vec4(ink, alpha);
      }
    `,
  });
  if (!gl.getProgramParameter(program.program, gl.LINK_STATUS)) return;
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
    const texture = galleryTexture(photo);
    if (texture) uniforms.photoTexture.value = texture;
    uniforms.photoAspect.value = texture ? photo.naturalWidth / photo.naturalHeight : 0;
  }

  // The gallery replaces and clones nodes when switching bullets. Cache by
  // source, not DOM node, and bound texture memory for large CMS images.
  const maxSide = Math.min(1440, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  function galleryTexture(photo: HTMLImageElement) {
    const src = photo.currentSrc || photo.src;
    const cached = bySource.get(src);
    if (cached) return cached;
    if (!photo.naturalWidth || !canSample(src)) return;
    const scale = Math.min(1, maxSide / Math.max(photo.naturalWidth, photo.naturalHeight));
    let pixels: HTMLImageElement | HTMLCanvasElement = photo;
    if (scale < 1) {
      const buffer = document.createElement('canvas');
      buffer.width = Math.max(1, Math.round(photo.naturalWidth * scale));
      buffer.height = Math.max(1, Math.round(photo.naturalHeight * scale));
      const ctx = buffer.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(photo, 0, 0, buffer.width, buffer.height);
      pixels = buffer;
    }
    const texture = new Texture(gl, { flipY: false, generateMipmaps: false, minFilter: gl.LINEAR });
    texture.image = pixels;
    if (bySource.size >= 8) {
      const oldest = bySource.keys().next().value;
      if (oldest !== undefined) {
        gl.deleteTexture(bySource.get(oldest)!.texture);
        bySource.delete(oldest);
      }
    }
    bySource.set(src, texture);
    return texture;
  }

  function paintGallery(sx: number, sy: number) {
    if (!galleryWindow) return;
    const view = galleryWindow.getBoundingClientRect();
    const left = Math.max(0, brushBounds[0], view.left);
    const top = Math.max(0, brushBounds[1], view.top);
    const right = Math.min(innerWidth, brushBounds[2], view.right);
    const bottom = Math.min(innerHeight, brushBounds[3], view.bottom);
    if (left >= right || top >= bottom) return;
    const images = galleryWindow.querySelectorAll<HTMLImageElement>('figure img');
    for (const photo of images) {
      const box = photo.getBoundingClientRect();
      const x = Math.floor(Math.max(left, box.left) * sx);
      const y = Math.floor(Math.max(top, box.top) * sy);
      const w = Math.ceil(Math.min(right, box.right) * sx) - x;
      const h = Math.ceil(Math.min(bottom, box.bottom) * sy) - y;
      if (w <= 0 || h <= 0) continue;
      // Replace the neutral trail only where a cover or gallery photo is visible.
      gl.scissor(x, gl.drawingBufferHeight - y - h, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const texture = galleryTexture(photo);
      if (!texture) continue;
      uniforms.photoClip.value = [x / sx, y / sy, (x + w) / sx, (y + h) / sy];
      uniforms.photoBounds.value = [box.left, box.top, box.right, box.bottom];
      uniforms.photoAspect.value = box.width / box.height;
      uniforms.photoTexture.value = texture;
      renderer.render({ scene, clear: false });
    }
  }

  let textNodes: HTMLElement[] = [];
  let dirty = true;
  new MutationObserver(() => { dirty = true; }).observe(document.body, {childList:true,subtree:true});
  const timeline = document.getElementById('timeline');
  function sampleText() {
    const section = timeline?.getBoundingClientRect();
    // On work pages composite against the real text, including summary markers.
    // Keep the photo pass separate so images are never colour-inverted.
    const view = galleryWindow?.getBoundingClientRect();
    const textOnly = view && (brushBounds[2] <= view.left || brushBounds[0] >= view.right ||
      brushBounds[3] <= view.top || brushBounds[1] >= view.bottom);
    const native = (textOnly || (!!section && section.bottom > brushBounds[1] && section.top < brushBounds[3])) && !uniforms.darkMode.value &&
      (!reel || reel.getBoundingClientRect().bottom <= brushBounds[1]);
    const blend = native ? 'exclusion' : 'normal';
    if (canvas.style.mixBlendMode !== blend) canvas.style.mixBlendMode = blend;
    uniforms.nativeInk.value = Number(native);
    if (native) return;
    uniforms.smokeBox.value = [-1,-1,-1,-1];
    const active = document.querySelector<HTMLImageElement>('.track:not([hidden]) img.smoke');
    if (active?.naturalWidth && canSample(active.currentSrc || active.src)) {
      const box = active.getBoundingClientRect();
      if (box.bottom > brushBounds[1] && box.top < brushBounds[3] && box.width) {
        if (smoke.image !== active) smoke.image = active;
        uniforms.smokeBox.value = [box.left,box.top,box.right,box.bottom];
      }
    }
    if (dirty) {
      textNodes = Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3,p,summary,a,button,label,small,li,figcaption,span,strong,select,em,b,h4,dt,dd,address'))
        .filter(el => !el.closest('header,dialog'));
      dirty = false;
    }
    const x = Math.floor(brushBounds[0])-6, y = Math.floor(brushBounds[1])-6;
    const w = Math.ceil(brushBounds[2]-x)+6, h = Math.ceil(brushBounds[3]-y)+6;
    uniforms.textBox.value = [-1,-1,-1,-1];
    let painted = false;
    function prepareGlyphs() {
      if (painted) return;
      if (glyphs.width !== w*2) glyphs.width = w*2;
      if (glyphs.height !== h*2) glyphs.height = h*2;
      ctx.setTransform(2, 0, 0, 2, -x*2, -y*2);
      ctx.clearRect(x, y, w, h);
      painted = true;
    }
    const range = document.createRange();
    for (const el of textNodes) {
      // Reading geometry can force layout of collapsed details in Chromium.
      // Only their summary participates in the visible document.
      const closed = el.closest('details:not([open])');
      if (closed && !closed.querySelector(':scope > summary')?.contains(el)) continue;
      if (el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right<x || r.left>x+w || r.bottom<y || r.top>y+h) continue;
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible' || style.opacity === '0') continue;
      // Match CSS clipping, including offscreen copies in the looping reel.
      let left=x, top=y, right=x+w, bottom=y+h;
      for (let parent=el.parentElement; parent && parent!==document.body; parent=parent.parentElement) {
        const css=getComputedStyle(parent);
        if (css.opacity==='0') { right=left; break; }
        if (css.overflowX==='visible' && css.overflowY==='visible') continue;
        const bounds=parent.getBoundingClientRect();
        if (css.overflowX!=='visible') {
          left=Math.max(left,bounds.left); right=Math.min(right,bounds.right);
        }
        if (css.overflowY!=='visible') {
          top=Math.max(top,bounds.top); bottom=Math.min(bottom,bounds.bottom);
        }
      }
      if (right<=left || bottom<=top || r.right<=left || r.left>=right || r.bottom<=top || r.top>=bottom) continue;
      if (el instanceof HTMLSelectElement) {
        prepareGlyphs();
        ctx.font = style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
        ctx.letterSpacing = style.letterSpacing;
        ctx.fillStyle = style.color;
        const m = ctx.measureText('Mg');
        ctx.fillText(el.selectedOptions[0]?.text ?? '',r.left+parseFloat(style.paddingLeft),
          (r.top+r.bottom+m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2);
        continue;
      }
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        const lines = range.getClientRects();
        const overlaps = (box: DOMRect) => box.width && box.right >= left && box.left <= right && box.bottom >= top && box.top <= bottom;
        if (!Array.from(lines).some(overlaps)) continue;
        prepareGlyphs();
        ctx.save(); ctx.beginPath(); ctx.rect(left,top,right-left,bottom-top); ctx.clip();
        ctx.font = style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
        ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
        ctx.fillStyle = style.color;
        const metrics = ctx.measureText('Mg');
        const baseline = (rect: DOMRect) => (rect.top+rect.bottom+metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2;
        if (lines.length === 1 && !/^\s/.test(node.textContent)) {
          ctx.fillText(node.textContent.trim(), lines[0].left, baseline(lines[0]));
        } else {
          // Each word has its own line coordinates. Measure it once per frame,
          // even if the stroke crosses several lines of the same paragraph.
          for (const match of node.textContent.matchAll(/\S+/g)) {
            range.setStart(node,match.index!); range.setEnd(node,match.index!+match[0].length);
            const box = range.getBoundingClientRect();
            if (overlaps(box)) ctx.fillText(match[0], box.left, baseline(box));
          }
        }
        ctx.restore();
      }
    }
    if (painted) {
      lettering.image = glyphs; lettering.needsUpdate = true;
      uniforms.textBox.value = [x,y,x+w,y+h];
    }
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    uniforms.viewport.value = [innerWidth, innerHeight];
  }

  function render(timestamp: number) {
    frame = 0;
    if (document.querySelector('dialog[open]')) return pause();
    const elapsed = previousFrame ? Math.max(0, Math.min(50, timestamp - previousFrame)) : 1000 / 60;
    previousFrame = timestamp;
    uniforms.time.value = timestamp / 1000;
    uniforms.darkMode.value = Number(root.dataset.theme === 'dark');
    const idle = Math.min(1, Math.max(0, (timestamp - lastMove - 55) / 370));
    const opacityTarget = 1 - idle * idle * (3 - 2 * idle);
    advanceTrail(elapsed);
    previousTarget[0] = target[0];
    previousTarget[1] = target[1];
    updateBrushPath();
    // Clip the entire trailing stroke, including previous pointer positions.
    // This also protects the project header when it isn't sticky.
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    if (brushBounds[3] <= headerBottom) return pause();
    brushBounds[1] = Math.max(brushBounds[1], headerBottom);
    const fadeTime = opacityTarget > uniforms.opacity.value ? 48 : 80;
    uniforms.opacity.value += (opacityTarget - uniforms.opacity.value) * (1 - Math.exp(-elapsed / fadeTime));
    sampleText();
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
    if (gallery) paintGallery(sx, sy);
    gl.disable(gl.SCISSOR_TEST);

    if (opacityTarget || uniforms.opacity.value > .01) wake();
    else {
      canvas.hidden = true;
      previousFrame = 0;
    }
  }
  let disabled = false;
  function disable() {
    disabled = true;
    pause();
    photos.forEach((photo) => photo.parentElement?.classList.remove('webgl-ready'));
  }
  function wake() {
    if (frame || disabled || canvas.hidden || document.hidden || !motion.matches) return;
    frame = requestAnimationFrame(time => {
      try { render(time); } catch { disable(); }
    });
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
  photos.forEach((photo) => {
    if (canSample(photo.currentSrc || photo.src)) photo.parentElement?.classList.add('webgl-ready');
  });
  window.addEventListener('scroll', () => { if (!canvas.hidden) wake(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (!disabled) { resize(); wake(); } });
  document.addEventListener('pointermove', (event) => {
    if (disabled || event.pointerType !== 'mouse' || !motion.matches || document.hidden) return;
    if (event.target instanceof Element && event.target.closest('header,dialog')) {
      if (!canvas.hidden) pause();
      return;
    }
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
  canvas.addEventListener('webglcontextlost', disable);
}

