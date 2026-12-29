// A layer stores cloud opacity in alpha and relative irradiance in grey.
// Light its sunlit surfaces and shaded base separately, then restore opacity.
function paintCloud(ctx, pattern, job, {smooth, blend, css, clamp}) {
  const {id, state, matrix, w, h, width, height, margin} = job;
  // The closest layer is a translucent volume. Let the wind shear rain
  // curtains and keep the densest mist near the horizon.
  function scatter(ctx, w, h, state) {
    const {fog, snow, rain, storm, day, freezing} = state;
    const veil = blend([35, 50, 72], [210, 223, 236], day);
    const heavy = blend([0, 5, 17], [30, 48, 73], day);
    const cream = blend([61, 78, 102], [236, 241, 243], day);
    const ice = blend([76, 104, 137], [218, 239, 255], day);
    const backlight = blend(blend(veil, cream, Math.max(snow, fog)), ice, freezing);
    const top = blend(backlight, heavy, Math.max(.83*rain, storm));
    const mist = ctx.createLinearGradient(0, 0, 0, h);
    mist.addColorStop(0, 'rgba(' + top.join(',') + ',0)');
    mist.addColorStop(.49, 'rgba(' + top.join(',') + ',.42)');
    mist.addColorStop(1, css(backlight));
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    const haze = ctx.createLinearGradient(0, h*.52, 0, h);
    haze.addColorStop(0, 'rgba(' + backlight.join(',') + ',0)');
    haze.addColorStop(1, 'rgba(' + backlight.join(',') + ',.62)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, h);
  }

  function illuminate(ctx, w, h, x, y, size, id, state) {
    const {sun, moon, day, grey, rain, storm, fog, snow} = state;
    const upper = id === 'cirrus' || id === 'high';
    const deck = id === 'cover';
    // High clouds stay in sunlight a few minutes after the lower clouds.
    const light = smooth(upper ? -11 : -8, upper ? -1 : .5, sun.altitude);
    const gold = smooth(16, 1, sun.altitude);
    const dusk = smooth(1, -6, sun.altitude);
    const lunar = moon.lit * smooth(-1, 15, moon.altitude) * (1 - grey);
    const gloom = clamp(rain * .54 + storm * .63);
    const diffuse = blend([5, 11, 24], [105, 128, 158], day);
    const bright = blend([16, 24, 37], [137, 138, 138], day);
    const warm = blend([220, 151, 90], [241, 95, 79], dusk);
    const sunlit = blend([157, 128, 107], warm, gold);
    const moonlit = blend([8, 14, 26], [27, 44, 68], lunar);
    const direct = blend(blend(moonlit, sunlit, light), bright, grey);
    const stormLight = blend(direct, [26, 31, 37], gloom * .48);
    const lamp = ctx.createRadialGradient(x, y, 0, x, y, 1.5*size);
    const near = blend(stormLight, [255, 225, 179], .35 * light * (1 - grey));
    const far = blend(stormLight, [6, 11, 22], .22 * gold * (1 - grey));
    lamp.addColorStop(0, css(near));
    lamp.addColorStop(.36, css(stormLight));
    lamp.addColorStop(1, css(far));
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, w, h);

    const shade = blend([87, 115, 153], [88, 73, 102], gold);
    const dark = blend([3, 8, 18], [13, 23, 46], lunar);
    const occluded = blend([4, 10, 19], [31, 52, 74], day);
    const base = blend(blend(blend(dark, shade, day), diffuse, grey), occluded, gloom);
    const haze = blend([19, 34, 57], [194, 213, 227], day);
    const fogLight = blend(blend([43, 57, 75], [183, 198, 212], day),
      blend([64, 92, 126], [197, 225, 249], day), state.freezing);
    const ambient = ctx.createLinearGradient(0, 0, 0, h);
    ambient.addColorStop(0, css(base));
    ambient.addColorStop(.65, css(blend(base, haze, deck ? .18 : .025)));
    ambient.addColorStop(1, css(blend(base, haze, deck ? .64 : .17)));
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = ambient;
    ctx.fillRect(0, 0, w, h);

    // Forward scattering along the line of sight to the light source.
    const bloom = ctx.createRadialGradient(x, y, 0, x, y, size * .84);
    const tint = blend([38, 55, 89], blend([98, 87, 69], [180, 98, 34], gold), light);
    const strength = (1 - grey * .79) * (.08 + .92 * Math.max(light, lunar));
    for (const [radius, alpha] of [[0, 1], [.13, .62], [.4, .28], [1, 0]]) {
      bloom.addColorStop(radius, 'rgba(' + tint.join(',') + ',' + alpha * strength + ')');
    }
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.max(fog * .84, snow * .41, state.freezing * .34);
    ctx.fillStyle = css(fogLight);
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  ctx.save();
  pattern.setTransform(new DOMMatrix(matrix));
  if (id === 'mist') ctx.clearRect(0, 0, w, h);
  else {
    ctx.fillStyle = '#ababab';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  const {sun, moon} = state;
  const fall = smooth(-7, -12, sun.altitude);
  const x = sun.x + (moon.x - sun.x) * fall, y = sun.y + (moon.y - sun.y) * fall;
  if (id === 'mist') scatter(ctx, w, h, state);
  else illuminate(ctx, w, h, margin + width*x, h + height*(y - 1),
    Math.min(width, height), id, state);
  if (id !== 'cover' && id !== 'mist') {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function makeClouds(tools) {
  const {requestPaint, resizeCanvas, smooth, renderer} = tools;
  const layers = {};
  for (const [id, name, center, speed] of [
    ['cirrus', 'cirrus', .374, .00045],
    ['distant', 'distant', .837, .00023],
    ['high', 'broken', .306, .00083],
    ['bank', 'cumulus', .510, .00132],
    ['cover', 'overcast', .487, .00094],
    ['mist', 'mist', .167, .00215]
  ]) {
    const canvas = document.getElementById(id);
    const ctx = canvas.getContext('2d');
    // Start partway round the panorama, even on a freshly opened clock.
    const offset = Date.now() / 1000 * speed * (id === 'cirrus' ? .43 : .2) % 1;
    const layer = {canvas, ctx, center, speed, offset, name, velocity: 0};
    layers[id] = layer;
  }

  // Re-light at most one moving layer per normal sky tick (up to 4 s).
  // Allow every layer a turn and another 8 s for an outgoing weather fade.
  const allLayers = Object.values(layers);
  const relightAfter = 24;
  const driftSeconds = relightAfter + 4 * allLayers.length + 8;

  // A weather change fades two already-lit layers. Keep the outgoing
  // canvas moving while its replacement appears, without allocating or
  // relighting a viewport-sized buffer on every frame of the transition.
  function transition(layer, revision, progress, opacity, fraction, grey) {
    if (layer.revision !== revision) {
      layer.revision = revision;
      layer.outgoing?.remove();
      layer.outgoing = null;
      const old = layer.canvas;
      layer.alpha = Number(old.style.opacity);
      const different = Math.abs(fraction - layer.fraction) > .01 ||
        Math.abs(grey - layer.grey) > .1 || old.id === 'cover' || old.id === 'mist';
      if (progress < 1 && layer.alpha && opacity && different) {
        const next = old.cloneNode(false);
        old.removeAttribute('id');
        old.before(next);
        layer.canvas = next;
        layer.ctx = next.getContext('2d');
        layer.outgoing = old;
        layer.motion = null;
      }
      layer.fraction = fraction;
      layer.grey = grey;
      layer.dirty = true;
    }
    if (progress >= 1) {
      layer.outgoing?.remove();
      layer.outgoing = null;
      layer.canvas.style.opacity = opacity;
    } else {
      const old = layer.alpha * (1 - progress);
      const next = opacity * progress;
      if (layer.outgoing) {
        layer.outgoing.style.opacity = old;
        // Maintain the total opacity of two superimposed overcast skies.
        layer.canvas.style.opacity = layer.canvas.id === 'cover' ? next / Math.max(1e-6, 1-old) : next;
      } else {
        layer.canvas.style.opacity = old + next;
      }
    }
  }

  function paintLayer(layer, opacity, fraction, state, width, height, time, still, periodic = false) {
    const {canvas, ctx, image, pattern, center, speed} = layer;
    const id = canvas.id;
    const elapsed = Math.max(0, (time - (layer.time ?? time)) / 1000);
    const offset = (layer.offset + layer.velocity * Math.min(elapsed, driftSeconds)) % 1;
    const h = Math.ceil(height * fraction);
    const span = Math.max(width * 2.45, h * image.width / image.height);
    // Translate a small overscan on the compositor between lighting updates.
    // Wrap at exactly one panorama, so even hours of wind never reverse it.
    const flow = state.crosswind + (id === 'cirrus' ? .23 : 0);
    const velocity = still ? 0 : speed * flow;
    // Only paint the strip that will scroll into view, on the upwind side.
    const dx = driftSeconds * span * velocity;
    const margin = Math.max(0, Math.ceil(dx)) + 4;
    const extra = Math.ceil(Math.abs(dx)) + 8;
    const w = width + extra;
    const origin = margin + width/2 + span * (offset - center);
    const shear = id === 'mist' ? flow * .39 * state.rain : 0;
    const matrix = [span/image.width, 0, shear*h/image.height, h/image.height, origin - shear*h/2, 0];
    const job = {id, state, matrix, w, h, width, height, margin};

    function startMotion() {
      Object.assign(layer, {width, height, still, time, offset, velocity, altitude: state.sun.altitude, dirty: false});
      layer.motion?.cancel();
      if (velocity && canvas.animate) {
        layer.motion = canvas.animate([{transform: 'translateX(0)'},
          {transform: 'translateX(' + dx + 'px)'}], {duration: driftSeconds * 1000, fill: 'forwards'});
        layer.motion.startTime = time;
      }
      // Catch up one layer at a time after a long tab suspension.
      if (periodic && velocity && elapsed >= driftSeconds) requestPaint();
    }

    if (periodic && renderer && velocity === layer.velocity) {
      const last = layer.time;
      // Keep the old animation running until its replacement is ready.
      // Anchor the new transform to the time used to sample the panorama.
      job.pixelWidth = canvas.width;
      job.pixelHeight = canvas.height;
      layer.pending = renderer.relight(job, bitmap => {
        layer.pending = false;
        if (!bitmap) return;
        if (!document.hidden && layer.visible && !layer.dirty && layer.time === last && layer.canvas === canvas) {
          ctx.save();
          ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(bitmap, 0, 0, w, h);
          ctx.restore();
          startMotion();
        }
        bitmap.close();
      });
      if (layer.pending) return;
    }

    // An outgoing layer also has to follow a rotation during a fade.
    canvas.style.width = 'calc(100% + ' + extra + 'px)';
    canvas.style.left = -margin + 'px';
    canvas.style.height = 100*h/height + '%';
    const detail = id === 'cirrus' || id === 'mist' ? .75 : 1.15;
    // Cloud detail that is barely visible through overcast costs just as much
    // to blend as an opaque sky. Bound the work per lighting update.
    const pixels = 260000 + 540000 * opacity;
    resizeCanvas(ctx, w, h, Math.min(image.width/span, image.height/h) * detail, pixels);
    paintCloud(ctx, pattern, job, tools);
    startMotion();
    // A forecast can hide a panorama before it finishes decoding. Only
    // send the worker images that have actually appeared on the clock.
    if (renderer && !layer.registered) {
      layer.registered = true;
      renderer.addCloud(id, image);
    }
  }

  return (state, width, height, time, still, revision, progress) => {
    // Oldest first, so a delayed timer cannot starve the last layer.
    let relight;
    for (const layer of allLayers) {
      if (!layer.visible || layer.pending || (relight && relight.time <= layer.time)) continue;
      const interval = layer.velocity ? relightAfter : 120;
      if (time - layer.time >= interval * 1000 || Math.abs(state.sun.altitude - layer.altitude) >= .12) {
        relight = layer;
      }
    }
    const {low, mid, high, grey, cloud, night, fog, rain, snow, storm} = state;
    // The overcast layer attenuates these clouds by another (1 - grey).
    // Finish the fade by ordinary snowfall (grey ≈ .802), where each
    // of the four moving layers would contribute less than 1%.
    const air = (1 - grey) * smooth(.8, .7, grey);
    const build = smooth(0, .8, low);
    const deck = Math.max(mid, .6*high);
    let painted = false;
    function layer(name, opacity, fraction) {
      const item = layers[name];
      if (!item.pattern) {
        if (opacity >= .003 && !item.loading) {
          item.loading = true;
          loadSkyImage('sky/' + item.name + '.webp', image => {
            item.image = image;
            item.pattern = item.ctx.createPattern(image, 'repeat-x');
            requestPaint();
          });
        }
        return;
      }
      transition(item, revision, progress, opacity, fraction, grey);
      item.visible = opacity >= .003;
      if (!item.visible) {
        if (progress === 1) {
          // Release both copies of a panorama once it has faded out.
          // A clear sky can otherwise leave several large textures behind
          // the snow deck for the entire night.
          item.motion?.cancel();
          if (item.registered) renderer.removeCloud(name);
          item.motion = item.pattern = item.image = null;
          item.loading = item.registered = false;
          item.dirty = true;
          item.canvas.width = item.canvas.height = 1;
        }
        return;
      }
      if (item.dirty || width !== item.width || height !== item.height || still !== item.still) {
        // A forecast can invalidate all six textures. Spread them across
        // the fade's frequent paints, leaving the old layers in motion.
        if (painted && progress < 1) return;
        paintLayer(item, opacity, fraction, state, width, height, time, still);
        painted = true;
      } else if (item === relight) {
        // Keep steady-state lighting off the frame that paints the sky.
        const last = item.time;
        requestAnimationFrame(next => {
          if (!document.hidden && item.visible && !item.pending && !item.dirty && item.time === last) {
            paintLayer(item, opacity, fraction, state, width, height, next, still, true);
          }
        });
      }
    }
    layer('cirrus', (.09 + .9*smooth(0, .66, high)) * air, 1.057);
    layer('distant', (.13 + .87*smooth(.02, .32, cloud)) * air * (1-.26*night),
      .12 + .28*smooth(0, .69, cloud));
    layer('high', smooth(.25, .6, deck) * air, 1.095);
    layer('bank', smooth(.04, .28, low) * air, .166 + .68*build);
    layer('cover', grey, 1.035);
    layer('mist', Math.max(fog, .57*rain, .51*snow, .85*storm, .34*state.freezing), 1.01 - .29*fog);
    // Only skip the sky once the opaque cover has actually loaded and faded in.
    return grey === 1 && progress === 1 && layers.cover.visible;
  };
}
