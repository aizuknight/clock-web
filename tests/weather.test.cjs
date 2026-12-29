// Exercise each documented Open-Meteo code with no measured amounts.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = file => readFileSync(join(__dirname, '..', file), 'utf8');
const {weatherCodes, weatherEffects} = vm.runInNewContext(
  source('weather.js') + '\n;({weatherCodes, weatherEffects})', {window: {}});
const codes = [0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,97,99];
const effects = code => weatherEffects({weather_code:code});

test('every Open-Meteo weather code has a name and a complete numeric animation state', () => {
  const labels = new Set();
  for (const code of codes) {
    const name = weatherCodes[code].name;
    assert.match(name, /[ぁ-ん一-龯]/);
    labels.add(name);
    const state = effects(code);
    assert.deepEqual(Object.keys(state), Object.keys(effects(0)));
    for (const [key,n] of Object.entries(state)) {
      assert.ok(Number.isFinite(n) && n >= 0 && n <= 1, code + ' ' + key);
    }
  }
  assert.equal(labels.size, codes.length);
});

test('rain, ice, snow, showers and thunderstorms keep distinct effects, even at zero precipitation', () => {
  const expected = {
    fog: [45,48],
    rain: [51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,97,99],
    drizzle: [51,53,55,56,57],
    freezing: [48,56,57,66,67],
    snow: [71,73,75,77,85,86],
    grains: [77],
    showers: [80,81,82,85,86],
    storm: [95,96,97,99],
    hail: [96,99]
  };
  for (const [key,list] of Object.entries(expected)) {
    assert.deepEqual(codes.filter(code => effects(code)[key] > 0), list, key);
  }
  for (const [key, ...sequence] of [
    ['cloud',0,1,2,3], ['rain',51,53,55], ['rain',56,57], ['rain',61,63,65],
    ['rain',66,67], ['snow',71,73,75], ['rain',80,81,82], ['snow',85,86],
    ['storm',95,97], ['hail',96,99]
  ]) {
    const values = sequence.map(code => effects(code)[key]);
    assert.ok(values.every((v,i) => !i || v > values[i-1]), key + ' ' + sequence);
  }
});

test('mixed precipitation and unrecognized codes still use measured conditions', () => {
  const mixed = weatherEffects({weather_code:71, rain:.15, snowfall:.1});
  assert.ok(mixed.rain && mixed.snow);
  const unknown = weatherEffects({weather_code:123, cloud_cover:86, showers:.1, visibility:250});
  assert.ok(unknown.rain && unknown.fog && unknown.cloud === .86);
  assert.equal(unknown.storm, 0);
});

test('all conditions draw finite particles, with separate hail and a bounded storm cost', () => {
  const brush = {createLinearGradient: () => ({addColorStop() {}}), fillRect() {}};
  const document = {createElement: () => ({getContext: () => brush})};
  const make = vm.runInNewContext(source('precipitation.js') + '\nmakePrecipitation', {document});
  const sprites = [];
  const ctx = {
    clearRect() { sprites.length = 0; },
    save() {}, restore() {}, transform() {},
    drawImage(image, x, y, w, h) {
      assert.ok([x,y,w,h,this.globalAlpha].every(Number.isFinite));
      assert.ok(w > 0 && h > 0 && this.globalAlpha >= 0 && this.globalAlpha <= 1);
      sprites.push(image.width + 'x' + image.height);
    }
  };
  const draw = make(ctx, () => {});
  let time = 0;
  for (const code of codes) {
    const state = effects(code);
    for (const still of [false, true]) {
      draw(time += 34, 1920, 1080, state, still);
      assert.equal(sprites.includes('24x144'), !!state.rain);
      assert.equal(sprites.includes('24x24'), !!(state.hail || state.grains));
      assert.equal(sprites.includes('48x48'), !!state.snow && !state.grains);
      assert.ok(sprites.length <= 1750);
    }
  }
});

test('snow uses the same immutable sprites on successive frames and culls offscreen flakes', () => {
  const brush = {createLinearGradient: () => ({addColorStop() {}}), fillRect() {}};
  const images = new Set();
  class OffscreenCanvas {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return brush; }
    transferToImageBitmap() {
      const image = {width:this.width, height:this.height};
      images.add(image);
      return image;
    }
  }
  // Alternate between the center of the scene and the padded border.
  let sample = 0;
  const math = Object.create(Math);
  math.random = () => sample++ % 10 === 0 ? 0 : .5;
  const make = vm.runInNewContext(source('precipitation.js') + '\nmakePrecipitation', {OffscreenCanvas, Math:math});
  let count;
  const draw = make({
    clearRect() { count = 0; },
    drawImage(image, x, y, w, h) {
      assert.ok(images.has(image));
      assert.equal(image.width, 48);
      assert.ok(x+w > 0 && x < 1920);
      count++;
    }
  }, () => {});
  const size = images.size;
  const snow = effects(73);
  for (const time of [100,134,168]) {
    draw(time, 1920, 1080, snow, false);
    assert.ok(count > 0 && count < 465);
    assert.equal(images.size, size);
  }
});
