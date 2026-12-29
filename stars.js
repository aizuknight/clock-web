// Stereographic projection toward the equator. Project catalogue stars
// forward and sample diffuse light in the reverse direction on the same sky.
function makeStars({starCatalog, milkyWay, createCanvas, loadImage}, onReady) {
  const pi = Math.PI;
  const {sin, cos} = Math;
  const bytes = atob(starCatalog);
  const word = i => bytes.charCodeAt(i) + 256 * bytes.charCodeAt(i+1);
  const stars = [];
  for (let i = 0; i < bytes.length; i += 6) {
    const ra = word(i) * 2*pi / 65535;
    const dec = word(i+2) * pi / 65535 - pi/2;
    const magnitude = bytes.charCodeAt(i+4) / 24 - 2;
    const bv = bytes.charCodeAt(i+5) / 75 - .5;
    const color = bv < 0 ? '#a8cbff' : bv < .5 ? '#d3e5ff' : bv < .86 ? '#fff8ec' : '#ffcf9f';
    const radius = .47 + 1.24 * Math.exp(-.48 * (magnitude + .7));
    stars.push({x: cos(ra)*cos(dec), y: sin(ra)*cos(dec), z: sin(dec), magnitude, color, radius});
  }

  const haze = createCanvas();
  const ctx = haze.getContext('2d', {willReadFrequently: true});
  let mapWidth, mapHeight, atlas, pixels, longitude, row, lastDec, lastDirection, lastAngle;
  loadImage(milkyWay, image => {
    haze.width = mapWidth = image.width;
    haze.height = mapHeight = image.height;
    ctx.drawImage(image, 0, 0);
    atlas = ctx.getImageData(0, 0, mapWidth, mapHeight).data;
    onReady();
  });

  function projectGalaxy(width, height, direction, dec, sidereal) {
    const scale = Math.min(1, 720 / width, 430 / height);
    const w = Math.ceil(width * scale), h = Math.ceil(height * scale);
    if (w !== haze.width || h !== haze.height || dec !== lastDec || direction !== lastDirection) {
      lastDec = dec;
      lastDirection = direction;
      haze.width = w;
      haze.height = h;
      pixels = ctx.createImageData(w, h);
      longitude = new Float32Array(w*h);
      row = new Int32Array(w*h);
      const c = cos(dec), s = sin(dec);
      for (let i = 0; i < row.length; i++) {
        const x = (i%w + .5 - w/2) / (1.52*h);
        const y = (h/2 - Math.floor(i/w) - .5) / (1.52*h);
        const k = 2 / (1 + x*x + y*y);
        const a = (k-1)*c - direction*k*y*s;
        const b = -direction*k*x;
        const z = (k-1)*s + direction*k*y*c;
        longitude[i] = (.5 - Math.atan2(b, a)/(2*pi)) * mapWidth;
        const v = Math.floor((.5 - Math.asin(z)/pi) * mapHeight);
        row[i] = Math.min(mapHeight-1, v) * mapWidth;
        pixels.data[4*i+3] = 255 * Math.min(1, (1 - Math.floor(i/w)/h)*1.65);
      }
    } else {
      // The diffuse map moves a fraction of a texel per sky tick. Measure
      // from the last projection, including when sidereal time wraps.
      const delta = Math.abs(sidereal - lastAngle) % (2*pi);
      if (Math.min(delta, 2*pi - delta) * h < .5) return;
    }
    lastAngle = sidereal;
    const offset = (1 - sidereal/(2*pi)) * mapWidth;
    for (let i = 0; i < row.length; i++) {
      const u = longitude[i] + offset;
      const column = Math.floor(u);
      const x = column % mapWidth;
      const j = 4 * (row[i] + x);
      const k = x === mapWidth-1 ? 4*row[i] : j+4;
      const t = u - column;
      pixels.data[i*4] = atlas[j] + t*(atlas[k]-atlas[j]);
      pixels.data[i*4+1] = atlas[j+1] + t*(atlas[k+1]-atlas[j+1]);
      pixels.data[i*4+2] = atlas[j+2] + t*(atlas[k+2]-atlas[j+2]);
    }
    ctx.putImageData(pixels, 0, 0);
  }

  return function draw(sky, width, height, state, still) {
    const {night, grey, fog, moon, latitude, sidereal} = state;
    const moonlight = moon.lit * Math.max(0, Math.min(1, moon.altitude/16));
    const alpha = night * (1-grey) * (1-fog);
    if (alpha < .001) return;
    const direction = latitude < 0 ? -1 : 1;
    const dec = latitude - direction * 54 * pi/180;
    sky.save();
    sky.globalCompositeOperation = 'screen';
    if (atlas) {
      projectGalaxy(width, height, direction, dec, sidereal);
      sky.globalAlpha = alpha * (.50 - .47*moonlight);
      sky.drawImage(haze, 0, 0, width, height);
    }
    const c = cos(dec), s = sin(dec), ct = cos(sidereal), st = sin(sidereal);
    // A twinkle is dimmed here, then again by the overcast canvas. Avoid
    // animating 16 DOM elements below 2% peak contrast. Keep the stars.
    const twinkle = !still && alpha * .54 * .78 * (1-grey) >= .02;
    const glints = [];
    const size = Math.min(width,height);
    const scale = Math.min(1.5, Math.max(.9, size / 805));
    for (const {x, y, z, magnitude, color, radius} of stars) {
      const along = x*ct + y*st;
      const f = 1.52*height / (1 + along*c + z*s);
      const px = width/2 + direction*f*(x*st - y*ct);
      const py = height/2 - direction*f*(z*c - along*s);
      if (px<0 || px>width || py<0 || py>height) continue;
      const separation = Math.hypot(px - moon.x*width, py - moon.y*height) / size;
      const glare = moonlight * (1.53 + 5.5 * Math.exp(-separation*6));
      const exposure = Math.min(1, (1 - py / height) * 1.7) * Math.max(0, Math.min(1, (7.8 - magnitude - glare)/3.55));
      if (exposure < .035 || (separation < .075 && moon.lit > .002)) continue;
      const r = scale * radius;
      sky.globalAlpha = alpha * exposure;
      sky.fillStyle = color;
      sky.beginPath();
      sky.arc(px, py, r, 0, 2*pi);
      sky.fill();
      if (magnitude < 2.9) {
        const light = sky.createRadialGradient(px, py, 0, px, py, 7*r);
        light.addColorStop(0, color + 'b0');
        light.addColorStop(.22, color + '35');
        light.addColorStop(.55, color + '0b');
        light.addColorStop(1, color + '00');
        sky.fillStyle = light;
        sky.fillRect(px-7*r, py-7*r, 14*r, 14*r);
        if (twinkle && glints.length < 16) glints.push([px, py, r*.64*exposure]);
      }
    }
    sky.restore();
    if (glints.length) return {glints, opacity: alpha * .54};
  };
}

// Only the twinkling points need DOM elements. Keep their CSS animations
// running independently of catalogue projection and canvas painting.
function makeGlints(container) {
  const glints = Array.from({length: 16}, (_, i) => {
    const dot = document.createElement('i');
    dot.style.animationDuration = (1.6 + i * 1.93 % 2.7) + 's';
    dot.style.animationDelay = -i * 1.3 + 's';
    container.appendChild(dot);
    return dot;
  });
  return lights => {
    if (container.hidden) container.hidden = false;
    container.style.opacity = lights.opacity;
    glints.forEach((dot, i) => {
      const point = lights.glints[i];
      dot.hidden = !point;
      if (point) dot.style.transform = 'translate(' + point[0] + 'px,' + point[1] + 'px) scale(' + point[2] + ')';
    });
  };
}
