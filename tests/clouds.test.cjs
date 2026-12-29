// Count actual pattern paints and track compositor motion without a browser.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'clouds.js'), 'utf8');

function fixture(wind, renderer) {
  const paints = [], motions = new Map(), frames = [];
  const gradient = () => ({addColorStop() {}});
  const document = {
    getElementById(id) {
      const canvas = {
        id, style:{opacity:''},
        getContext() { return ctx; },
        cloneNode() { return document.getElementById(id); },
        removeAttribute(key) { delete this[key]; },
        before() {}, remove() {},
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
        drawImage({matrix}) {
          assert.equal(this.globalCompositeOperation, 'copy');
          this.origin = matrix[4];
          this.span = matrix[0] * 4096;
        },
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
    requestPaint() {}, resizeCanvas() {}, clamp, renderer,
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

test('ordinary snow does not animate four layers hidden behind the cloud deck', () => {
  const {tick, motions, weather} = fixture(.6);
  Object.assign(weather, {night:1, day:0, rain:0, snow:.5, grey:.801749});
  tick(0);
  assert.deepEqual(tick(10).paints, ['cover', 'mist']);
  assert.equal(motions.size, 2);
});

test('panoramas are released only after a snow fade and reloaded when the deck clears', () => {
  const images = new Set();
  const {tick, weather} = fixture(.6, {
    addCloud(id) { images.add(id); },
    removeCloud(id) { images.delete(id); }
  });
  tick(0);
  tick(1);
  assert.equal(images.size, 6);
  weather.grey = .802;
  tick(100, false, 1920, 2, .5);
  assert.equal(images.size, 6);
  tick(8000, false, 1920, 2);
  assert.deepEqual([...images], ['cover', 'mist']);
  weather.grey = .4;
  tick(9000, false, 1920, 3);
  const {paints} = tick(9100, false, 1920, 3);
  assert.deepEqual(paints, ['cirrus', 'distant', 'high', 'bank']);
  assert.equal(images.size, 6);
});

test('a delayed cloud bitmap keeps the wind in phase and is discarded after a resize', () => {
  const pending = [];
  let closed = 0;
  const renderer = {
    addCloud() {},
    relight(job, ready) {
      pending.push({id: job.id, finish: () => ready({matrix: job.matrix, close() { closed++; }})});
      return true;
    }
  };
  const {tick, motions} = fixture(-.8, renderer);
  tick(0);
  tick(1);
  const before = new Map(motions);
  assert.deepEqual(tick(24001).paints, []);
  const [job] = pending;
  const old = before.get(job.id);
  assert.equal(motions.get(job.id), old);
  job.finish();
  const next = motions.get(job.id);
  assert.notEqual(next, old);
  const x = motion => motion.x + motion.dx * (24500 - motion.startTime) / motion.duration;
  const turns = (x(next) - x(old)) / old.span;
  assert.ok(Math.abs(turns - Math.round(turns)) < 1e-6);
  tick(28001);
  tick(28200, false, 800);
  const resized = motions.get(pending[1].id);
  pending[1].finish();
  assert.equal(motions.get(pending[1].id), resized);
  assert.equal(closed, 2);
});
