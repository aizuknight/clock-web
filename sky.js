// Decode sky assets off the render path. If a layer is unavailable, leave
// the independent clock and the remaining layers running.
function loadSkyImage(src, onReady) {
  const image = new Image();
  image.decoding = 'async';
  image.onload = async () => {
    if (image.decode) {
      try { await image.decode(); } catch { return; }
    }
    onReady(image);
  };
  image.src = src;
}

(async () => {
  const byId = id => document.getElementById(id);
  const sky = byId('light').getContext('2d', {alpha: false});
  const particles = byId('particles').getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const fair = weatherEffects({weather_code: 1, cloud_cover: 30});
  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = n => Math.min(1, Math.max(0, n));
  function smooth(start, end, x) {
    const t = clamp((x - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  // Compress the upper sky and keep the brightest part of the arc clear
  // of the clock. Use the same framing for the Moon and Sun.
  function heavens(now, position) {
    const coords = skyPosition(now, position);
    const reach = mix(.38, .456, smooth(.54, 1.45, width / height));
    for (const body of [coords.sun, coords.moon]) {
      const side = Math.sin(body.hour) * (coords.latitude < 0 ? -1 : 1);
      const y = 1.037 * Math.exp(-Math.max(-2, body.altitude)/20) - .037;
      body.y = .116 + Math.log1p(Math.exp((y - .116) * 38))/38;
      const edge = smooth(.17, .35, body.y) * smooth(.87, .63, body.y);
      body.x = .5 + mix(.29 * side, reach * Math.tanh(side * 3), edge);
    }
    return coords;
  }

  const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  const css = color => 'rgb(' + color.join(' ') + ')';

  // Altitude samples of a spherical atmosphere with Rayleigh, aerosol and
  // ozone extinction, ground reflection and five orders of scattering.
  const solarHeights = [
    -18,-15,-12,-10,-9,-8,-7,-6,-5,-4,-3.5,-3,-2.5,-2,-1.5,-1,-.5,0,.5,1,
    1.5,2,2.5,3,4,5,6,7,8,9,10,11,12,14,16,18,20,22,24,26,28,30,32,34,36,
    38,40,42,45,48,51,54,57,60,63,66,70,74,78,82,86,89
  ];
  let air;
  loadSkyImage('sky/air.webp', image => {
    air = image;
    requestPaint();
  });

  function atmosphere({sun, day, grey, fog}) {
    if (air) {
      const index = solarHeights.findIndex(a => a > sun.altitude);
      const upper = index < 0 ? solarHeights.length - 1 : Math.max(1, index);
      const a = solarHeights[upper-1], b = solarHeights[upper];
      const blend = clamp((sun.altitude-a)/(b-a));
      const h = air.naturalHeight / solarHeights.length;
      const w = air.naturalWidth;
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
  }

  function glow(ctx, x, y, radius, color, stops, opacity = 1) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    for (const [t, a] of stops) g.addColorStop(t, 'rgba(' + color + ',' + a * opacity + ')');
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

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
    if (alpha < .01) return;
    if (!moonDisk) moonDisk = makeMoon(requestPaint);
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

  let width, height, size, scale;
  function resizeCanvas(ctx, w, h, maxDensity = 2, maxPixels = 3400000) {
    const resolution = Math.min(scale, maxDensity, Math.sqrt(maxPixels / (w * h)));
    const pixelWidth = Math.round(w * resolution), pixelHeight = Math.round(h * resolution);
    if (ctx.canvas.width !== pixelWidth || ctx.canvas.height !== pixelHeight) {
      ctx.canvas.width = pixelWidth;
      ctx.canvas.height = pixelHeight;
    }
    ctx.setTransform(pixelWidth / w, 0, 0, pixelHeight / h, 0, 0);
  }

  const drawClouds = makeClouds({requestPaint, resizeCanvas, smooth, blend, css, clamp});

  const drawPrecipitation = makePrecipitation(particles, glow);
  let frame, lastFrame = 0, scene, hadParticles = false;
  function precipitation(time) {
    const active = Math.max(scene.rain, scene.snow, scene.storm, scene.hail) > .001;
    const moving = !reducedMotion.matches && active;
    frame = moving ? requestAnimationFrame(precipitation) : 0;
    if (!active) {
      if (hadParticles) particles.clearRect(0, 0, width, height);
      hadParticles = false;
      return;
    }
    if (moving && time - lastFrame < 32) return;
    hadParticles = true;
    lastFrame = time;
    drawPrecipitation(time, width, height, scene, !moving);
  }

  let location = null, previousLocation = null, locatedAt = -Infinity;
  let weather = fair, previous = fair, target = fair, changedAt = -Infinity;
  let timer, pending;
  function requestPaint() {
    if (!pending && !document.hidden) pending = requestAnimationFrame(paint);
  }

  function cover({low, mid, rain, snow, fog, cloud}) {
    return Math.max(smooth(.56, .94, Math.max(low, mid * .85)), .27 * smooth(.6, 1, cloud),
      smooth(0, .7, Math.max(rain, snow)), fog);
  }

  function paint(time) {
    pending = 0;
    clearTimeout(timer);
    if (document.hidden) return;
    const now = Date.now();
    const position = heavens(now, location);
    const travel = smooth(0, 4500, time - locatedAt);
    if (travel < 1) {
      const before = heavens(now, previousLocation);
      for (const body of ['sun', 'moon']) {
        for (const key of ['x', 'y', 'altitude']) {
          position[body][key] = mix(before[body][key], position[body][key], travel);
        }
      }
      const moon = position.moon;
      const delta = moon.roll - before.moon.roll;
      moon.roll = before.moon.roll + travel * Math.atan2(Math.sin(delta), Math.cos(delta));
      moon.lit = mix(before.moon.lit, moon.lit, travel);
      moon.distance = mix(before.moon.distance, moon.distance, travel);
      const view = blend(before.moon.view, moon.view, travel);
      const length = Math.hypot(...view);
      moon.view = view.map(n => n / length);
    } else {
      previousLocation = null;
    }
    const progress = smooth(0, 7500, time - changedAt);
    weather = {};
    for (const key in fair) weather[key] = mix(previous[key], target[key], progress);
    const altitude = position.sun.altitude;
    const day = smooth(-9, 8, altitude);
    const night = smooth(-2, -13, altitude);
    const direction = position.latitude < 0 ? -1 : 1;
    const state = {...position, ...weather, day, night, grey: cover(weather),
      crosswind: weather.crosswind * direction};
    document.body.style.color = css(blend([255, 255, 255], [180, 193, 215], night));
    document.body.style.setProperty('--shade', .15 + .17 * day + .1 * day * weather.cloud);

    const covered = drawClouds({...state, ...target, grey: cover(target), crosswind: target.crosswind * direction},
      width, height, time, reducedMotion.matches, changedAt, progress);
    if (covered) {
      byId('glints').hidden = true;
    } else {
      // Fine details in the distant sky are obscured by falling rain or snow.
      resizeCanvas(sky, width, height, 2, target.rain || target.snow ? 1280 * 720 : 3400000);
      atmosphere(state);
      if (!drawStars && night) drawStars = makeStars(byId('glints'), requestPaint);
      if (drawStars) drawStars(sky, width, height, state, reducedMotion.matches);
      drawMoon(state);
      drawSun(state);
    }
    scene = state;
    if (!frame) precipitation(time);
    const interval = altitude > -4 && altitude < 18 ? 1000 : 4000;
    timer = setTimeout(requestPaint, travel < 1 || progress < 1 ? 80 : interval);
  }

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    size = Math.min(width, height);
    scale = Math.min(2, window.devicePixelRatio);
    // The precipitation canvas is cleared and composited up to 30 times/s.
    resizeCanvas(particles, width, height, 1, 1280 * 720);
    requestPaint();
  }
  window.addEventListener('resize', resize);
  reducedMotion.addEventListener('change', () => {
    // Include layers that are halfway through fading out.
    for (const canvas of document.querySelectorAll('#sky canvas')) {
      for (const animation of canvas.getAnimations?.() || []) {
        animation.playbackRate = reducedMotion.matches ? 0 : 1;
      }
    }
    requestPaint();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return requestPaint();
    clearTimeout(timer);
    cancelAnimationFrame(pending);
    cancelAnimationFrame(frame);
    pending = frame = 0;
  });
  resize();
  const panel = await weatherPanel();
  window.watchWeather(next => {
    panel.showPoint(next);
    if (location?.latitude === next?.latitude && location?.longitude === next?.longitude) return;
    previousLocation = location;
    location = next;
    locatedAt = performance.now();
    requestPaint();
  }, report => {
    // Link the existing date to the source only when live weather is in use.
    const date = byId('date-line');
    if (report) {
      date.href = 'https://open-meteo.com/';
      date.setAttribute('aria-description', 'Weather data by Open-Meteo (CC BY 4.0), visualized as a sky.');
    } else {
      date.removeAttribute('href');
      date.removeAttribute('aria-description');
    }
    const next = report || fair;
    if (Object.keys(fair).every(key => next[key] === target[key])) return;
    previous = weather;
    target = next;
    changedAt = performance.now();
    requestPaint();
  }, panel);
})();
