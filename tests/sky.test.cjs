// Drive the real sky timer and precipitation animation on independent clocks.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = file => readFileSync(join(__dirname, '..', file), 'utf8');

async function scene(hour, code, threaded = false) {
  const canvas = {getContext: () => ({canvas, setTransform() {}, clearRect() {}})};
  const date = {setAttribute() {}, removeAttribute() {}};
  const events = {}, frames = new Map(), skies = [], flakes = [], updates = [];
  let now = 0, id = 0, forecast, timer, invalidate;
  const base = Date.UTC(2026, 11, 29, hour - 9);
  const listen = (name, fn) => { events[name] = fn; };
  const motion = {matches:false, addEventListener:listen};
  const context = vm.createContext({
    Date: class extends Date { static now() { return base + now; } },
    performance: {now: () => now},
    document: {
      body:{style:{setProperty() {}}},
      getElementById: name => name === 'date-line' ? date : canvas,
      querySelectorAll: () => [], addEventListener:listen
    },
    window:{innerWidth:1280, innerHeight:720, devicePixelRatio:1, addEventListener:listen},
    matchMedia: () => motion,
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); },
    setTimeout(fn, delay) { timer = {fn, delay}; return ++id; },
    clearTimeout() { timer = null; },
    weatherPanel: async () => ({showPoint() {}}),
    makeClouds: () => (state, w, h, time, still, revision, progress) => state.grey === 1 && progress === 1
  });
  for (const file of ['weather.js', 'astronomy.js', 'precipitation.js', 'sky-renderer.js']) {
    vm.runInContext(source(file), context);
  }
  context.makePrecipitation = () => (time, w, h, state) => flakes.push(state.snow);
  const createLayer = context.makeParticleLayer;
  context.makeParticleLayer = (...args) => {
    const update = createLayer(...args);
    return config => {
      updates.push(config);
      update(config);
    };
  };
  context.makeSkyRenderer = (canvas, container, request) => {
    invalidate = request;
    return {threaded, render: frame => skies.push(frame)};
  };
  context.window.watchWeather = (locate, report) => {
    locate({latitude:35.7, longitude:139.7});
    forecast = weather_code => report(context.weatherEffects({weather_code, cloud_cover:80}));
    forecast(code);
  };
  await vm.runInContext(source('sky.js'), context);
  function frame(time) {
    now = time;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(fn => fn(time));
  }
  function tick(time, delay = 4000) {
    assert.equal(timer.delay, delay);
    timer.fn();
    frame(time);
  }
  frame(8000); // The initial location and forecast fades have completed.
  return {frame, tick, forecast, events, motion, invalidate, skies, flakes, updates, context};
}

test('snow keeps moving while stable night ticks reuse the sky until subpixel motion accumulates', async () => {
  for (const code of [71, 73, 77, 85]) {
    const {frame, tick, skies, flakes, updates, invalidate} = await scene(20, code);
    assert.equal(skies.length, 1);
    assert.equal(skies[0].maxPixels, 1280 * 720);
    frame(8034);
    tick(12000);
    tick(16000);
    assert.equal(skies.length, 1);
    assert.equal(flakes.length, 4);
    assert.ok(flakes.every(value => value > 0));
    tick(20000);
    assert.equal(skies.length, 2);
    assert.equal(updates.length, 1, 'neither cached ticks nor a fresh star projection touch the snow loop');
    invalidate(); // Asynchronous map decode
    frame(20016);
    assert.equal(skies.length, 3);
  }
});

test('night cache respects resize, reduced motion, visibility and changes of weather', async () => {
  const {frame, tick, skies, events, motion, context, forecast, flakes} = await scene(20, 73);
  context.window.innerWidth = 700;
  events.resize();
  frame(8100);
  assert.equal(skies.at(-1).width, 700);
  motion.matches = true;
  events.change();
  frame(8200);
  assert.equal(skies.at(-1).still, true);
  context.document.hidden = true;
  events.visibilitychange();
  const count = flakes.length;
  frame(23000);
  assert.equal(flakes.length, count);
  context.document.hidden = false;
  events.visibilitychange();
  frame(23100);
  assert.equal(skies.length, 4);
  forecast(75);
  frame(25000);
  assert.ok(skies.at(-1).state.snow > .5);
  tick(32000, 80);
  assert.equal(skies.at(-1), null);
  tick(36000);
  assert.equal(skies.at(-1), null);
  forecast(71);
  frame(44000);
  assert.equal(skies.at(-1).state.snow, .25);
});

test('snow maintains its 30 Hz target at 50 and 60 Hz without replaying missed frames', async () => {
  for (const hz of [50, 60]) {
    const {frame, flakes} = await scene(20, 73);
    for (let i = 1; i <= hz; i++) frame(8000 + i * 1000 / hz);
    assert.equal(flakes.length, 1 + 30);
    frame(24000);
    frame(24008);
    assert.equal(flakes.length, 32);
    frame(24017);
    assert.equal(flakes.length, 33);
  }
});

test('a settled worker sky avoids repeated upscaling on full HD displays and bounds larger canvases', async () => {
  const {context, events, frame, tick, skies, forecast} = await scene(3, 73, true);
  Object.assign(context.window, {innerWidth:1920, innerHeight:1080});
  events.resize();
  frame(8100);
  assert.equal(skies.at(-1).maxPixels, 1920 * 1080);
  forecast(71);
  frame(9000);
  assert.equal(skies.at(-1).maxPixels, 1280 * 720);
  tick(17000, 80);
  assert.equal(skies.at(-1).maxPixels, 1920 * 1080);
  context.window.devicePixelRatio = 2;
  events.resize();
  frame(17100);
  assert.equal(skies.at(-1).maxPixels, 1280 * 720);
});

test('daylight and a fully opaque snow deck retain their separate rendering paths', async () => {
  const day = await scene(12, 73);
  day.tick(12000);
  assert.equal(day.skies.length, 2);
  for (const code of [75, 86]) {
    const night = await scene(20, code);
    night.tick(12000);
    assert.ok(night.skies.every(frame => frame === null));
    assert.equal(night.flakes.length, 2);
  }
});

test('the precipitation worker starts on demand and a failure resumes the same animation on the page', () => {
  const messages = [], frames = new Map();
  let worker, replacements = 0, draws = 0, clears = 0, id = 0;
  const replacement = {
    getContext: () => ({canvas:replacement, setTransform() {}, clearRect() { clears++; }})
  };
  const canvas = {
    transferControlToOffscreen: () => ({}),
    cloneNode: () => replacement,
    replaceWith(next) { assert.equal(next, replacement); replacements++; }
  };
  const env = vm.createContext({
    Blob, URL, performance:{now: () => 100},
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); },
    Worker: class {
      constructor() { worker = this; }
      postMessage(data) { messages.push(data); }
      terminate() {}
    }
  });
  for (const file of ['precipitation.js', 'sky-renderer.js']) vm.runInContext(source(file), env);
  env.makePrecipitation = () => () => { draws++; };
  const scene = {width:1920, height:1080, scale:2, state:{snow:.5}, still:false};
  const update = env.makeParticleLayer(canvas, () => update(scene));
  update(null);
  assert.equal(worker, undefined);
  update(scene);
  update(null);
  update(scene);
  assert.ok(messages[0].canvas);
  assert.deepEqual(messages.slice(1), [scene, null, scene]);
  assert.equal(draws, 0);
  worker.onerror();
  assert.equal(replacements, 1);
  assert.deepEqual([replacement.width, replacement.height], [1280,720]);
  assert.equal(draws, 1);
  update(scene);
  assert.equal(frames.size, 1);
  update({...scene, still:true});
  assert.equal(frames.size, 0);
  assert.equal(draws, 2);
  update(null);
  assert.equal(clears, 1);
});

function workerFixture() {
  const frames = [], messages = [], counts = {replaced:0, repaints:0};
  let worker;
  const canvas = {
    style:{}, transferControlToOffscreen: () => ({}),
    cloneNode() { return this; }, replaceWith() { counts.replaced++; },
    getContext() { return {canvas, setTransform() {}, fillRect() {}}; }
  };
  const env = vm.createContext({
    starCatalog:'', milkyWay:'', lunarSurface:'', loadSkyImage() {},
    document:{hidden:false}, Blob, URL, createImageBitmap:async image => image,
    Worker: class {
      constructor() { worker = this; }
      postMessage(data) {
        messages.push(data);
        if (data.state) frames.push(data.width);
      }
      terminate() {}
    }
  });
  for (const file of ['astronomy.js', 'stars.js', 'moon.js', 'clouds.js', 'sky-renderer.js']) {
    vm.runInContext(source(file), env);
  }
  const renderer = env.makeSkyRenderer(canvas, {}, () => counts.repaints++);
  return {renderer, worker, canvas, env, counts, frames, messages};
}

test('the sky worker coalesces queued frames, drops hidden work and recovers from failure', () => {
  const {renderer, worker, canvas, env, counts, frames} = workerFixture();
  assert.equal(renderer.threaded, true);
  const draw = width => renderer.render({width, height:720, scale:1,
    state:{sun:{altitude:-1}, moon:{altitude:-12, lit:.2}, night:0, day:1, grey:0, fog:0}});
  const finish = () => worker.onmessage({data:{}});
  draw(800);
  draw(900);
  draw(1000);
  assert.deepEqual(frames, [800]);
  finish();
  assert.deepEqual(frames, [800,1000]);
  draw(1100);
  renderer.render(null);
  finish();
  assert.equal(frames.length, 2);
  draw(1200);
  draw(1300);
  env.document.hidden = true;
  finish();
  assert.equal(frames.length, 3);
  env.document.hidden = false;
  worker.onerror();
  assert.equal(renderer.threaded, false);
  assert.deepEqual(counts, {replaced:1, repaints:1});
  draw(1400);
  assert.equal(canvas.width, 1400);
  assert.equal(frames.length, 3);
});

test('wide cloud patterns use a software buffer without disabling GPU rendering for the sky', () => {
  const {env} = workerFixture();
  let patternOptions;
  env.self = {};
  env.OffscreenCanvas = class {
    getContext(type, options) {
      assert.equal(type, '2d');
      this.options = options;
      return {createPattern() { patternOptions = options; }};
    }
  };
  env.skyWorker();
  const canvas = new env.OffscreenCanvas();
  env.self.onmessage({data:{canvas}});
  env.self.onmessage({data:{id:'cover', image:{width:5120, height:1038}}});
  assert.equal(patternOptions?.willReadFrequently, true);
  assert.ok(!canvas.options?.willReadFrequently);
});

test('late cloud decodes cannot restore a retired panorama, and worker failures release pending jobs', async () => {
  const {renderer, worker, messages} = workerFixture();
  const job = {id:'cover'};
  let closed = 0, result;
  const upload = renderer.addCloud(job.id, {close() { closed++; }});
  renderer.removeCloud(job.id);
  assert.equal(await upload, false);
  assert.equal(closed, 1);
  assert.equal(messages.length, 1); // Only the initial surface.
  assert.equal(await renderer.addCloud(job.id, {}), true);
  renderer.removeCloud(job.id);
  assert.equal(messages.at(-1).remove, job.id);
  assert.equal(renderer.relight(job, () => {}), false);
  await renderer.addCloud(job.id, {});
  assert.equal(renderer.relight(job, image => { result = image; }), true);
  worker.onerror();
  assert.equal(result, null);
  assert.equal(renderer.relight(job, () => {}), false);
});

test('the Milky Way cache handles sidereal wrap and invalidates on resize or latitude change', () => {
  const makeStars = vm.runInNewContext(source('stars.js') + '\nmakeStars', {atob});
  let projections = 0;
  const ctx = {
    drawImage() {}, getImageData: () => ({data:new Uint8ClampedArray(8*4*4)}),
    createImageData: (w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
    putImageData() { projections++; }
  };
  const draw = makeStars({
    starCatalog:'', createCanvas: () => ({getContext: () => ctx}),
    loadImage: (src, ready) => ready({width:8, height:4})
  }, () => {});
  const sky = {save() {}, restore() {}, drawImage() {}};
  function paint(sidereal, height = 100, latitude = .6) {
    draw(sky, 200, height, {night:1, grey:0, fog:0, moon:{lit:0, altitude:-20}, latitude, sidereal}, true);
  }
  paint(2*Math.PI - .001);
  paint(.001);
  paint(.003);
  assert.equal(projections, 1);
  paint(.005);
  assert.equal(projections, 2);
  paint(.005, 150);
  paint(.005, 150, -.6);
  assert.equal(projections, 4);
});

test('thick snow cover suppresses dim twinkles without dropping the underlying stars', () => {
  const makeStars = vm.runInNewContext(source('stars.js') + '\nmakeStars', {atob});
  let stars = 0;
  const draw = makeStars({
    // One bright star facing the observer.
    starCatalog:Buffer.from([0,0,0,128,48,16]).toString('base64'),
    createCanvas: () => ({getContext: () => ({})}), loadImage() {}
  }, () => {});
  const sky = {
    save() {}, restore() {}, beginPath() {}, arc() {}, fillRect() {},
    fill() { stars++; }, createRadialGradient() { return {addColorStop() {}}; }
  };
  const state = {night:1, grey:0, fog:0, moon:{x:0,y:1,lit:0,altitude:-20}, latitude:54*Math.PI/180, sidereal:0};
  assert.equal(draw(sky, 800, 600, state, false).glints.length, 1);
  assert.equal(draw(sky, 800, 600, state, true), undefined);
  state.grey = .802;
  assert.equal(draw(sky, 800, 600, state, false), undefined);
  assert.equal(stars, 3);
});
