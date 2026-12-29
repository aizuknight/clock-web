// Reuse a handful of soft sprites. A drop is a vertically integrated
// reflection over the exposure time, with defocus nearest to the viewer.
function makePrecipitation(ctx, glow) {
  // Immutable sources avoid a canvas snapshot on every drawImage call
  // when hundreds of flakes share the same four sprites.
  const canSnapshot = typeof OffscreenCanvas === 'function' && OffscreenCanvas.prototype.transferToImageBitmap;
  function sprite(w, h) {
    if (canSnapshot) return new OffscreenCanvas(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }
  const snapshot = canvas => canSnapshot ? canvas.transferToImageBitmap() : canvas;

  function streak(blur) {
    const canvas = sprite(24, 144);
    const brush = canvas.getContext('2d');
    const width = brush.createLinearGradient(0, 0, 24, 0);
    for (let i=0; i<=24; i++) {
      const opacity = Math.exp(-(((i-12)/(3.4+blur*3)) ** 2));
      width.addColorStop(i/24, 'rgba(224,239,255,' + opacity + ')');
    }
    brush.fillStyle = width;
    brush.fillRect(0, 0, 24, 144);
    brush.globalCompositeOperation = 'destination-in';
    const trail = brush.createLinearGradient(0, 0, 0, 144);
    for (const [x, value] of [[0,0],[.09,.32],[.36,.78],[.84,1],[.96,.72],[1,0]]) {
      trail.addColorStop(x, 'rgba(255,255,255,' + value + ')');
    }
    brush.fillStyle = trail;
    brush.fillRect(0, 0, 24, 144);
    return snapshot(canvas);
  }

  function flake(seed, blurred) {
    const canvas = sprite(48, 48);
    const brush = canvas.getContext('2d');
    const white = '247,251,255';
    if (blurred) {
      glow(brush, 24, 24, 24, white, [[0,.94],[.4,.71],[.68,.31],[.88,.06],[1,0]]);
    } else {
      glow(brush, 24, 24, 23, white, [[0,.91],[.34,.71],[.7,.16],[1,0]]);
      // Several ice crystals cluster into an irregular flake.
      for (let i=1; i<=8; i++) {
        const t = i*2.4 + seed;
        const d = 6 + 5*Math.sin(t*5);
        glow(brush, 24 + d*Math.cos(t), 24 + d*Math.sin(t), 9 + 3*Math.sin(2*t),
          white, [[0,1],[.31,.84],[1,0]]);
      }
    }
    return snapshot(canvas);
  }
  const sharp = streak(0), soft = streak(1);
  const crystals = [flake(1), flake(3), flake(7), flake(0, true)];
  const hailstone = sprite(24, 24);
  glow(hailstone.getContext('2d'), 12, 12, 12, '235,247,255', [[0,1],[.56,.87],[.8,.38],[1,0]]);
  const pellet = snapshot(hailstone);
  const random = Math.random;
  const populate = count => Array.from({length: count}, () => ({
    x: random(), y: random(), depth: random(), phase: random()*Math.PI*2,
    variation: random()
  }));
  const rain = populate(1750), snow = populate(930), hail = populate(260);
  // Each particle keeps its depth, shape and base speed for its lifetime.
  for (const p of rain) {
    const d = p.depth, defocus = d ** 19;
    p.speed = (1110 + 456*p.variation) / (3.6 - d * 3.06);
    p.width = 1.2 + d*1.9 + 6.5*defocus;
    p.opacity = (.16 + .26*p.variation + .16*d) * (1 - .76*defocus);
  }
  for (const p of snow) {
    p.speed = (29 + 112*p.depth*p.depth) * (.6 + .68*p.variation);
    p.radius = 1.6 + p.depth*p.depth*4.8 + p.depth**24*15;
  }
  let elapsed = 0, last, nextFlash = 4 + random()*10, flashX = random(), flashY = .05 + .31*random();
  return function draw(time, width, height, state, still) {
    const dt = still || !last ? 0 : Math.min(.066, (time-last)/1000);
    elapsed += dt;
    last = time;
    const t = elapsed;
    const density = Math.min(1, (width * height / 1180000) ** .68);
    const scale = Math.max(.7, Math.min(1.5, height / 850));
    const wind = state.crosswind * (1 + .14*Math.sin(.95*t) + .08*Math.sin(.4*t));
    // Showers pass in waves. Keep a steady exposure for reduced motion.
    const shower = still ? 1 : 1 - state.showers * (.32 + .22*Math.sin(.55*t) + .1*Math.sin(1.17*t));
    ctx.clearRect(0, 0, width, height);

    if (state.storm && !still) {
      // Slow, diffuse in-cloud illumination, separated by long, irregular gaps.
      if (t > nextFlash + 1) {
        nextFlash = t + 10 + random()*23;
        flashX = random();
        flashY = .05 + .31*random();
      }
      if (t > nextFlash - .7) {
        const flash = Math.exp(-((t-nextFlash) ** 2)*16);
        glow(ctx, width * flashX, height * flashY, Math.min(width, height)*.83, '199,213,255',
          [[0,.61],[.24,.37],[.5,.12],[1,0]], flash * state.storm);
      }
    }

    if (state.rain > .001) {
      const angle = wind * .47;
      const count = Math.round(rain.length * density * state.rain * (1 - .32*state.hail));
      const speed = scale * (1 - .62*state.drizzle);
      const thickness = 1 - .25*state.drizzle;
      const exposure = .017 + .015*state.rain;
      const opacity = (.71 + .29*state.rain) * shower;
      ctx.save();
      ctx.transform(1, 0, angle, 1, 0, 0);
      for (let i=0; i<count; i++) {
        const p = rain[i];
        const velocity = speed * p.speed;
        p.y += dt * velocity / (height + 160);
        if (p.y > 1) {
          p.y %= 1;
          p.x = random();
        }
        p.x = (p.x + 1 + dt*angle*velocity/(width + 80)) % 1;
        const y = p.y*(height+160) - 80;
        const x = p.x*(width+80) - 40 - y*angle;
        const length = velocity * exposure;
        const w = p.width * thickness;
        ctx.globalAlpha = p.opacity * opacity;
        ctx.drawImage(p.depth > .92 ? soft : sharp, x - w/2, y - length/2, w, length);
      }
      ctx.restore();
    }

    // Hail falls faster and straighter than snow, even in strong winds.
    const stones = Math.round(hail.length * density * state.hail);
    for (let i=0; i<stones; i++) {
      const p = hail[i], d = p.depth;
      const fall = dt * scale * (720 + 1050*d);
      p.y += fall / (height + 40);
      if (p.y > 1) {
        p.y %= 1;
        p.x = random();
      }
      p.x = (p.x + 1 + .22*wind*fall/(width + 40)) % 1;
      const x = p.x*(width+40) - 20, y = p.y*(height+40) - 20;
      const r = scale * (1.3 + 3.2*d*d) * (.7 + .3*state.hail);
      ctx.globalAlpha = .46 + .48*d;
      ctx.drawImage(pellet, x-r, y-1.4*r, 2*r, 2.8*r);
    }

    const count = Math.round(snow.length * density * state.snow);
    const grains = state.grains;
    for (let i=0; i<count; i++) {
      const p = snow[i], d = p.depth;
      const wobble = (1 - .85*grains) * Math.sin(t*(.62+p.variation) + p.phase);
      const fall = scale * p.speed * (1 + .65*grains);
      const drift = 1.24*wind*fall + (9 + d*33)*wobble + 6*Math.cos(t + p.phase);
      p.y += dt * fall * (1 + .16*wobble) / (height+100);
      if (p.y>1) {
        p.y %= 1;
        p.x = random();
      }
      p.x = (p.x + 1 + dt*drift/(width+100)) % 1;
      const x = p.x*(width+100) - 50, y = p.y*(height+100) - 50;
      const r = scale * (p.radius + grains * (1.2 + 1.6*d - p.radius));
      // Keep simulating the border so flakes drift in naturally. Their
      // vertical radius never exceeds r, even at maximum tilt.
      if (x < -r || x > width+r || y < -r || y > height+r) continue;
      const tilt = .73 + .26 * Math.sin(p.phase + t*(.8+p.variation*2));
      const blur = d>.92;
      ctx.globalAlpha = shower * (blur ? .39 : (.36 + .64*d) * (.89 + .11*wobble));
      ctx.drawImage(grains > .5 ? pellet : crystals[blur ? 3 : i%3], x-r, y-r*tilt, 2*r, 2*r*tilt);
    }
    ctx.globalAlpha = 1;
  };
}

// This loop runs independently of sky painting, including while the Moon
// is being shaded or the next cloud texture is being prepared.
function particleLoop(canvas) {
  const ctx = canvas.getContext('2d');
  const {resizeCanvas, glow} = skyTools();
  const draw = makePrecipitation(ctx, glow);
  const interval = 1000 / 30;
  let scene, frame, due;

  function animate(time) {
    frame = requestAnimationFrame(animate);
    if (time + 1 < due) return;
    // Keep a late refresh from delaying all following frames. Carry at
    // most half a frame forward and never draw a backlog after a stall.
    const late = Math.max(0, time - due);
    due = time + interval - Math.min(late, interval / 2);
    draw(time, scene.width, scene.height, scene.state, false);
  }

  return next => {
    if (frame && (!next || next.still)) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    if (!next) {
      if (scene) ctx.clearRect(0, 0, scene.width, scene.height);
      scene = null;
      return;
    }
    const {width, height, scale, state, still} = next;
    if (!scene || width !== scene.width || height !== scene.height || scale !== scene.scale) {
      resizeCanvas(ctx, width, height, Math.min(scale, 1), 1280 * 720);
    }
    scene = next;
    if (still) draw(performance.now(), width, height, state, true);
    else if (!frame) {
      due = performance.now();
      animate(due);
    }
  };
}

function precipitationWorker() {
  let update;
  self.onmessage = ({data}) => {
    if (data?.canvas) update = particleLoop(data.canvas);
    else update(data);
  };
}

function makeParticleLayer(canvas, requestPaint) {
  let worker, update;
  return scene => {
    // A dry clock needs neither a second worker nor a particle buffer.
    if (!worker && !update) {
      if (!scene) return;
      worker = startCanvasWorker(canvas, {
        entry: precipitationWorker, helpers: [makePrecipitation, particleLoop], requestPaint,
        fallback(replacement) {
          worker = null;
          update = particleLoop(replacement);
        }
      });
    }
    if (worker) worker.postMessage(scene);
    else update(scene);
  };
}
