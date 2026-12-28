// Count actual pattern paints and track compositor motion without a browser.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'clouds.js'), 'utf8');

function fixture(wind) {
  const paints = [], motions = new Map(), frames = [];
  const gradient = () => ({addColorStop() {}});
  const document = {
    getElementById(id) {
      const canvas = {
        id, style:{opacity:''},
        getContext() { return ctx; },
        animate(frames, {duration}) {
          const dx = parseFloat(frames[1].transform.split('(')[1]);
          const left = parseFloat(canvas.style.left);
          const extra = parseFloat(canvas.style.width.split('+')[1]);
          assert.ok(left + Math.max(0, dx) <= 0 && left + extra + Math.min(0, dx) >= 0);
          const motion = {duration, dx, x:ctx.origin + left, span:ctx.span, cancel() { motions.delete(id); }};
          motions.set(id, motion);
          return motion;
        }
      };
      const ctx = {
        canvas, save() {}, restore() {}, clearRect() {}, fillRect() {},
        createLinearGradient:gradient, createRadialGradient:gradient,
        createPattern(image) {
          return {setTransform(matrix) {
            paints.push(id);
            ctx.origin = matrix[4];
            ctx.span = matrix[0] * image.width;
          }};
        }
      };
      return canvas;
    }
  };
  const makeClouds = vm.runInNewContext(source + '\nmakeClouds', {
    document, DOMMatrix: function (m) { return m; },
    requestAnimationFrame(fn) { frames.push(fn); },
    loadSkyImage(src, ready) { ready({width:4096, height:800}); }
  });
  const clamp = n => Math.max(0, Math.min(1, n));
  const draw = makeClouds({
    requestPaint() {}, resizeCanvas() {}, clamp,
    smooth:(a,b,x) => clamp((x-a)/(b-a)),
    blend:(a,b,t) => a.map((v,i) => v + (b[i]-v)*t),
    css:color => color.join(',')
  });
  const weather = {low:.6, mid:.8, high:.7, grey:.4, cloud:.8, night:0, day:1,
    fog:0, rain:.3, snow:0, storm:0, freezing:0, crosswind:wind,
    sun:{x:.3, y:.4, altitude:40}, moon:{x:.6, y:.1, altitude:-20, lit:.8}};
  function tick(time, still=false, width=1920, revision=1, progress=1) {
    paints.length = 0;
    const covered = draw(weather, width, 1080, time, still, revision, progress);
    if (frames.length) assert.equal(paints.length, 0);
    for (const fn of frames.splice(0)) fn(time + 16);
    return {paints:[...paints], covered};
  }
  return {tick, motions, weather};
}

test('rain under six moving cloud layers never batches periodic lighting work or stops the wind', () => {
  for (const wind of [-1, 1]) {
    const {tick, motions} = fixture(wind);
    tick(0); // decode
    assert.equal(tick(0).paints.length, 6);
    const repainted = new Set();
    for (let time=4000; time<=3600000; time+=4000) {
      const before = new Map(motions);
      const {paints} = tick(time);
      assert.ok(paints.length <= 1);
      assert.equal(motions.size, 6);
      for (const [id, motion] of before) {
        const elapsed = time + 16 - motion.startTime;
        assert.ok(elapsed < motion.duration, id + ' stopped');
        if (!paints.includes(id)) continue;
        repainted.add(id);
        // Wrapping is allowed only by whole panoramas, in either direction.
        const end = motion.x + motion.dx * elapsed / motion.duration;
        const turns = (motions.get(id).x - end) / motion.span;
        assert.ok(Math.abs(turns - Math.round(turns)) < 1e-6, id + ' jumped');
      }
    }
    assert.equal(repainted.size, 6);
  }
});

test('reduced motion, resize and changes of weather invalidate the right cached layers', () => {
  const {tick, motions, weather} = fixture(.6);
  tick(0);
  tick(1);
  tick(2000, true);
  assert.equal(motions.size, 0);
  assert.deepEqual(tick(10000, true).paints, []);
  assert.equal(tick(12000, true, 800).paints.length, 6);
  tick(13000);
  assert.equal(motions.size, 6);
  weather.grey = 1;
  const {paints, covered} = tick(14000, false, 1920, 2);
  assert.equal(covered, true);
  assert.deepEqual(paints, ['cover','mist']);
  assert.equal(motions.size, 2);
});

test('an opaque cover cannot hide the sky until its image has loaded', () => {
  const {tick, weather} = fixture(.6);
  weather.grey = 1;
  assert.ok(!tick(0).covered);
  assert.ok(tick(10).covered);
});

test('a forecast fade prepares at most one new texture per paint', () => {
  const {tick, motions} = fixture(.6);
  for (let time=0; time<7500; time+=80) {
    const {paints} = tick(time, false, 1920, 1, time / 7500);
    assert.ok(paints.length <= 1);
  }
  assert.equal(motions.size, 6);
  assert.deepEqual(tick(7500).paints, []);
});
