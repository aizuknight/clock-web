// These helpers run on both sides of the sky worker.
function skyTools() {
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = n => Math.min(1, Math.max(0, n));
  function smooth(start, end, x) {
    const t = clamp((x - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  function glow(ctx, x, y, radius, color, stops, opacity = 1) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    for (const [t, a] of stops) g.addColorStop(t, 'rgba(' + color + ',' + a * opacity + ')');
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function resizeCanvas(ctx, w, h, maxDensity = 2, maxPixels = 3400000) {
    const resolution = Math.min(maxDensity, Math.sqrt(maxPixels / (w * h)));
    const pixelWidth = Math.round(w * resolution), pixelHeight = Math.round(h * resolution);
    if (ctx.canvas.width !== pixelWidth || ctx.canvas.height !== pixelHeight) {
      ctx.canvas.width = pixelWidth;
      ctx.canvas.height = pixelHeight;
    }
    ctx.setTransform(pixelWidth / w, 0, 0, pixelHeight / h, 0, 0);
  }

  const css = color => 'rgb(' + color.join(' ') + ')';
  return {mix, clamp, smooth, blend, css, glow, resizeCanvas};
}

function makeAtmosphere() {
  const {clamp, blend, css} = skyTools();
  // Altitude samples of a spherical atmosphere with Rayleigh, aerosol and
  // ozone extinction, ground reflection and five orders of scattering.
  const solarHeights = [
    -18,-15,-12,-10,-9,-8,-7,-6,-5,-4,-3.5,-3,-2.5,-2,-1.5,-1,-.5,0,.5,1,
    1.5,2,2.5,3,4,5,6,7,8,9,10,11,12,14,16,18,20,22,24,26,28,30,32,34,36,
    38,40,42,45,48,51,54,57,60,63,66,70,74,78,82,86,89
  ];
  return (sky, air, width, height, {sun, day, grey, fog}) => {
    if (air) {
      const index = solarHeights.findIndex(a => a > sun.altitude);
      const upper = index < 0 ? solarHeights.length - 1 : Math.max(1, index);
      const a = solarHeights[upper-1], b = solarHeights[upper];
      const blend = clamp((sun.altitude-a)/(b-a));
      const h = air.height / solarHeights.length;
      const w = air.width;
      const arc = Math.min(151, Math.max(60, 67 * width / height)) * (w-1) / 360;
      const start = w/2 - arc * sun.x;
      const draw = i => sky.drawImage(air, start, i*h+.5, arc, h-1, 0, 0, width, height);
      draw(upper-1);
      sky.globalAlpha = blend;
      draw(upper);
      sky.globalAlpha = 1;
    } else {
      sky.fillStyle = css(blend([8, 18, 42], [66, 137, 201], day));
      sky.fillRect(0, 0, width, height);
    }
    if (grey || fog) {
      sky.globalAlpha = Math.max(.86*grey, fog);
      sky.fillStyle = css(blend([15, 25, 43], [165, 184, 203], day));
      sky.fillRect(0, 0, width, height);
      sky.globalAlpha = 1;
    }
  };
}

function skyPainter(canvas, assets, requestPaint) {
  const sky = canvas.getContext('2d', {alpha: false});
  const {mix, smooth, blend, glow, resizeCanvas} = skyTools();
  const atmosphere = makeAtmosphere();
  let width, height, size;
  function drawSun({sun, grey, fog}) {
    const alpha = smooth(-.75, .22, sun.altitude) * (1 - grey) * (1 - fog);
    if (alpha <= 0) return;
    const x = sun.x * width, y = sun.y * height;
    const r = size * .022;
    const warm = smooth(12, 0, sun.altitude);
    const light = blend([255, 247, 216], [255, 136, 45], warm);
    sky.save();
    sky.globalCompositeOperation = 'screen';
    glow(sky, x, y, 24*r, light.join(','),
      [[0, 1], [.06, .62], [.14, .29], [.37, .095], [.64, .025], [1, 0]], alpha);
    glow(sky, x, y, 5*r, '255,251,220',
      [[0, 1], [.17, .94], [.23, .43], [.39, .15], [.7, .035], [1, 0]], alpha);
    glow(sky, x, y, r*1.4, '255,255,248',
      [[0, 1], [.67, 1], [.74, .47], [1, 0]], alpha);
    sky.restore();
  }

  let drawStars, moonDisk;
  function drawMoon({moon, grey, fog, sun}) {
    const twilight = smooth(8, -7, sun.altitude);
    const alpha = smooth(-.6, 2, moon.altitude) * (1 - grey) * (1 - fog) *
      smooth(.002, .032, moon.lit) * mix(.31 * moon.lit, 1, twilight);
    if (alpha < .01 || !assets.lunarSurface) return;
    if (!moonDisk) moonDisk = makeMoon(assets, requestPaint);
    const surface = moonDisk(moon);
    if (!surface) return;
    const x = moon.x * width, y = moon.y * height;
    const r = size * mix(.064, .053, smooth(.55, 1.3, width/height)) * (384400 / moon.distance);
    const low = smooth(18, 0, moon.altitude);
    const scatter = twilight * Math.pow(moon.lit, .8);
    sky.save();
    sky.translate(x, y);
    sky.scale(1, 1 - .06 * low);
    sky.rotate(moon.roll);
    sky.globalCompositeOperation = 'screen';
    sky.globalAlpha = alpha;
    const glint = r * (1 - moon.lit) * Math.sign(moon.light[1]) * .74;
    glow(sky, glint, 0, 11*r, blend([125,173,236], [219,130,66], low).join(','),
      [[0,.42], [.11,.28], [.18,.2], [.32,.11], [.55,.045], [.8,.008], [1,0]], scatter);
    glow(sky, glint, 0, 3.6*r, blend([206,224,255], [255,178,96], low).join(','),
      [[0,.27], [.28,.22], [.36,.13], [.5,.057], [.72,.014], [1,0]], scatter);
    sky.imageSmoothingQuality = 'high';
    sky.drawImage(surface, -r, -r, 2*r, 2*r);
    sky.restore();
  }

  return frame => {
    const {state, still, scale, maxPixels} = frame;
    width = frame.width;
    height = frame.height;
    size = Math.min(width, height);
    resizeCanvas(sky, width, height, scale, maxPixels);
    if (frame.separateAir) sky.clearRect(0, 0, width, height);
    else atmosphere(sky, assets.air, width, height, state);
    if (!drawStars && state.night && assets.starCatalog) drawStars = makeStars(assets, requestPaint);
    const lights = drawStars?.(sky, width, height, state, still);
    drawMoon(state);
    drawSun(state);
    return lights;
  };
}

// The maps are bundled data URLs. No network access or location is needed.
function skyWorker() {
  let draw, assets;
  const tools = skyTools();
  const patterns = new Map();
  const buffer = new OffscreenCanvas(1, 1);
  // Chromium can silently drop a repeating ImageBitmap wider than the GPU's
  // texture limit (5120–6144 px panoramas on a 4096 px Raspberry Pi GPU).
  // Rasterize the pattern in software here, then transfer only the lit crop.
  const ctx = buffer.getContext('2d', {willReadFrequently: true});
  self.onmessage = ({data}) => {
    if (data.canvas) {
      assets = {
        ...data.assets,
        createCanvas: () => new OffscreenCanvas(1, 1),
        async loadImage(src, ready) {
          let image;
          try {
            const response = await fetch(src);
            image = await createImageBitmap(await response.blob());
          } catch { return; }
          ready(image);
          image.close();
        }
      };
      draw = skyPainter(data.canvas, assets, () => postMessage({reload: true}));
    } else if (data.image) {
      if (data.id === 'air') assets.air = data.image;
      else patterns.set(data.id, ctx.createPattern(data.image, 'repeat-x'));
    } else if (data.remove) {
      patterns.delete(data.remove);
    } else if (data.cloud) {
      const job = data.cloud;
      buffer.width = job.pixelWidth;
      buffer.height = job.pixelHeight;
      ctx.setTransform(buffer.width/job.w, 0, 0, buffer.height/job.h, 0, 0);
      paintCloud(ctx, patterns.get(job.id), job, tools);
      const bitmap = buffer.transferToImageBitmap();
      postMessage({id: job.id, bitmap}, [bitmap]);
    } else {
      postMessage({lights: draw(data)});
    }
  };
}

// Use the same drawing functions for direct file opens, web servers and
// the main-thread fallback. Only the page's own functions enter the Blob.
function startCanvasWorker(canvas, {entry, helpers, initial, fallback, requestPaint}) {
  if (typeof Worker !== 'function' || !canvas.transferControlToOffscreen) {
    fallback(canvas);
    return null;
  }
  let worker, surface;
  function recover() {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
    // A transferred canvas cannot be reclaimed after a worker failure.
    if (surface) {
      const replacement = canvas.cloneNode(false);
      canvas.replaceWith(replacement);
      canvas = replacement;
    }
    fallback(canvas);
  }
  try {
    const source = [skyTools, ...helpers].map(fn => fn.toString()).join('\n') + '\n(' + entry + ')();';
    const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
    try { worker = new Worker(url, {name: entry.name}); } finally { URL.revokeObjectURL(url); }
    worker.onerror = worker.onmessageerror = () => {
      recover();
      requestPaint();
    };
    surface = canvas.transferControlToOffscreen();
    worker.postMessage({canvas: surface, ...initial}, [surface]);
    return worker;
  } catch {
    recover();
    return null;
  }
}

function makeSkyRenderer(canvas, container, requestPaint) {
  // A missing optional data file must not disable the other sky layers.
  const assets = {};
  if (typeof starCatalog === 'string' && typeof milkyWay === 'string') {
    Object.assign(assets, {starCatalog, milkyWay});
  }
  if (typeof lunarSurface === 'string') assets.lunarSurface = lunarSurface;
  const images = new Map(), pending = new Map();
  let worker, draw, show, busy, queued, current, underlay;
  function glints(lights) {
    if (!lights || !current || current.still || document.hidden) {
      if (!container.hidden) container.hidden = true;
      return;
    }
    if (!show) show = makeGlints(container);
    show(lights);
  }

  function fallback(replacement) {
    worker = null;
    images.clear();
    for (const done of pending.values()) done(null);
    pending.clear();
    queued = null;
    underlay?.canvas.remove();
    underlay = null;
    canvas = replacement;
    canvas.style.mixBlendMode = '';
    assets.createCanvas = () => document.createElement('canvas');
    assets.loadImage = loadSkyImage;
    draw = skyPainter(canvas, assets, requestPaint);
  }

  worker = startCanvasWorker(canvas, {
    entry: skyWorker, initial: {assets}, fallback, requestPaint,
    helpers: [airMass, makeMoon, makeStars, makeAtmosphere, skyPainter, paintCloud]
  });
  if (worker) {
    worker.onmessage = ({data}) => {
      if (data.reload) return requestPaint();
      if (data.bitmap) {
        const done = pending.get(data.id);
        if (!done) return data.bitmap.close();
        pending.delete(data.id);
        return done(data.bitmap);
      }
      busy = false;
      glints(data.lights);
      if (queued && !document.hidden) send(queued);
    };
  }

  async function addImage(id, image) {
    if (!worker) return false;
    const upload = {ready: false};
    images.set(id, upload);
    let bitmap;
    try {
      bitmap = await createImageBitmap(image);
      // A new forecast may have retired this panorama during decode.
      if (images.get(id) !== upload) {
        bitmap.close();
        return false;
      }
      worker.postMessage({id, image: bitmap}, [bitmap]);
      upload.ready = true;
      return true;
    } catch {
      bitmap?.close();
      return false;
    }
  }

  function removeCloud(id) {
    if (images.get(id)?.ready) worker.postMessage({remove: id});
    images.delete(id);
  }

  const atmosphere = makeAtmosphere();
  const {resizeCanvas} = skyTools();
  loadSkyImage('sky/air.webp', async image => {
    assets.air = image;
    const sent = await addImage('air', image);
    if (worker && !sent) {
      // Some file: origins forbid transferring local images. Keep the
      // 96-row atmosphere here and screen the worker's lights over it.
      const base = document.createElement('canvas');
      canvas.before(base);
      underlay = base.getContext('2d', {alpha: false});
      canvas.style.mixBlendMode = 'screen';
    }
    requestPaint();
  });

  function relight(job, done) {
    if (!images.get(job.id)?.ready) return false;
    pending.set(job.id, done);
    worker.postMessage({cloud: job});
    return true;
  }

  function send(frame) {
    queued = null;
    busy = true;
    worker.postMessage(frame);
  }

  function render(frame) {
    current = frame;
    if (!frame || frame.still) glints(null);
    if (!frame) {
      queued = null;
      return;
    }
    if (underlay) {
      resizeCanvas(underlay, frame.width, frame.height, 1, 384 * 216);
      atmosphere(underlay, assets.air, frame.width, frame.height, frame.state);
      frame.separateAir = true;
    }
    if (draw) glints(draw(frame));
    // Retain only the latest frame if a transition outruns the renderer.
    else if (busy) queued = frame;
    else send(frame);
  }
  return {render, relight, addCloud: addImage, removeCloud, get threaded() { return !!worker; }};
}
