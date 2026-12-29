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
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const fair = weatherEffects({weather_code: 1, cloud_cover: 30});
  const {mix, clamp, smooth, blend, css, resizeCanvas} = skyTools();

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

  let width, height, scale;
  const renderer = makeSkyRenderer(byId('light'), byId('glints'), requestPaint);
  const drawClouds = makeClouds({renderer, requestPaint, smooth, blend, css, clamp,
    resizeCanvas: (ctx, w, h, density, pixels) => resizeCanvas(ctx, w, h, Math.min(scale, density), pixels)});

  const particles = makeParticleLayer(byId('particles'), requestPaint);
  let scene, particlesDirty = true;

  let location = null, previousLocation = null, locatedAt = -Infinity;
  let weather = fair, previous = fair, target = fair, changedAt = -Infinity;
  let timer, pending, nightSky;
  function requestPaint() {
    // Asset loads, visibility changes, a resize or a new forecast must
    // invalidate the cached sky even when the clock has barely advanced.
    nightSky = null;
    particlesDirty = true;
    schedulePaint();
  }

  function schedulePaint() {
    if (!pending && !document.hidden) pending = requestAnimationFrame(paint);
  }

  function cover({low, mid, rain, snow, fog, cloud}) {
    return Math.max(smooth(.56, .94, Math.max(low, mid * .85)), .27 * smooth(.6, 1, cloud),
      smooth(0, .7, Math.max(rain, snow)), fog);
  }

  function background(state, covered, changing) {
    // At night the atmosphere lookup stops changing below -18 degrees.
    // Through precipitation, keep the existing bitmap until the stars
    // or a visible Moon move half a pixel at the actual canvas resolution.
    const wet = target.rain || target.snow;
    let maxPixels = wet ? 1280 * 720 : 3400000;
    // Resampling a stationary sky on every snow frame is costly on a
    // software compositor. Cache it at display resolution up to full HD
    // once the worker is done with the frequent draws during the fade.
    if (wet && !changing && renderer.threaded && width * height * scale * scale <= 1920 * 1080) {
      maxPixels = 1920 * 1080;
    }
    const cacheable = wet && !changing && !covered && state.sun.altitude <= -18;
    if (cacheable && nightSky) {
      const density = Math.min(scale, Math.sqrt(maxPixels / (width * height)));
      const angle = Math.abs(state.sidereal - nightSky.sidereal) % (2*Math.PI);
      const stars = height * Math.min(angle, 2*Math.PI - angle);
      const a = state.moon, b = nightSky.moon;
      const moon = Math.max(a.altitude, b.altitude) < -.6 ? 0 :
        Math.hypot((a.x-b.x)*width, (a.y-b.y)*height);
      if (Math.max(stars, moon) * density < .5) return;
    }
    nightSky = cacheable ? state : null;
    renderer.render(covered ? null : {state, width, height, scale, still: reducedMotion.matches, maxPixels});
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
    if (scene?.night !== night) {
      document.body.style.color = css(blend([255, 255, 255], [180, 193, 215], night));
    }
    if (!scene || scene.day !== day || scene.cloud !== weather.cloud) {
      document.body.style.setProperty('--shade', .15 + .17 * day + .1 * day * weather.cloud);
    }

    const covered = drawClouds({...state, ...target, grey: cover(target), crosswind: target.crosswind * direction},
      width, height, time, reducedMotion.matches, changedAt, progress);
    const changing = travel < 1 || progress < 1;
    background(state, covered, changing);
    scene = state;
    // Ordinary sky ticks never restart or reschedule the snow animation.
    if (particlesDirty || changing) {
      const active = Math.max(state.rain, state.snow, state.storm, state.hail) > .001;
      particles(active ? {state: {...weather, crosswind: state.crosswind},
        width, height, scale, still: reducedMotion.matches} : null);
      particlesDirty = changing;
    }
    const interval = altitude > -4 && altitude < 18 ? 1000 : 4000;
    timer = setTimeout(schedulePaint, changing ? 80 : interval);
  }

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    scale = Math.min(2, window.devicePixelRatio);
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
    particles(null);
    pending = 0;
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
