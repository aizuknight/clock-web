// Run with node --test. These checks need no browser, network or location fix.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = file => readFileSync(join(__dirname, '..', file), 'utf8');
const sky = vm.runInNewContext(source('astronomy.js') + '\nskyPosition');
const effects = vm.runInNewContext(source('weather.js') + '\nweatherEffects', {window: {}});
const tokyo = {latitude: 35.7, longitude: 139.7};

test('the visible clock keeps its date, weekday, separators and zero padding across New Year', () => {
  const body = source('index.html').split('<body>')[1].split('</body>')[0];
  const html = body.split('<script>')[0];
  const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g), ([, id]) => [id, {}]));
  const text = () => html.replace(/<(a|span) id="([^"]+)"[^>]*>([^<]*)<\/\1>/g,
    (_, tag, id, fallback) => elements[id].textContent ?? fallback)
    .replace(/<[^>]+>/g, '').trim().replace(/\s+/g, ' ');
  let now = new Date(2026, 11, 31, 23, 59, 59, 752), callback;
  vm.runInNewContext(body.split('<script>')[1].split('</script>')[0], {
    document: {getElementById: id => elements[id], addEventListener() {}},
    Date: function () { return now; },
    clearTimeout() {},
    setTimeout(fn, ms) {
      assert.equal(ms, 1000 - now.getMilliseconds());
      callback = fn;
    }
  });
  assert.equal(text(), '2026.12.31 (Thu) 23:59:59');
  now = new Date(2027, 0, 1);
  callback();
  assert.equal(text(), '2027.01.01 (Fri) 00:00:00');
  // A normal tick should invalidate only the seconds and their shadow.
  const writes = [];
  for (const id of ['date-line', 'hh', 'mm', 'ss']) {
    let value = elements[id].textContent;
    Object.defineProperty(elements[id], 'textContent', {
      get() { return value; },
      set(next) { writes.push(id); value = next; }
    });
  }
  now = new Date(2027, 0, 1, 0, 0, 1);
  callback();
  assert.deepEqual(writes, ['ss']);
  assert.equal(text(), '2027.01.01 (Fri) 00:00:01');
});

test('the lunar phase and apparent diameter follow the ephemeris', () => {
  const dark = sky(Date.UTC(2026, 11, 9, 15, 30), tokyo).moon;
  const quarter = sky(Date.UTC(2026, 11, 17, 11), tokyo).moon;
  const full = sky(Date.UTC(2026, 11, 24, 14, 33), tokyo).moon;
  assert.ok(dark.lit < .01 && Math.abs(quarter.lit - .5) < .03 && full.lit > .99);
  assert.ok(full.altitude > 70 && full.distance < quarter.distance);
  for (const {light, view, roll} of [dark, quarter, full]) {
    assert.ok(Number.isFinite(roll));
    for (const axis of [view, light]) assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-6);
  }
});

test('polar seasons, the zenith and local longitude all affect sunlight', () => {
  const pole = {latitude: 89, longitude: 0};
  assert.ok(sky(Date.UTC(2026, 5, 21), pole).sun.altitude > 20);
  assert.ok(sky(Date.UTC(2026, 11, 21, 12), pole).sun.altitude < -20);
  const equinox = Date.UTC(2026, 2, 21, 3, 8);
  assert.ok(sky(equinox, {latitude: 0, longitude: 135}).sun.altitude > 89);
  assert.ok(sky(equinox, {latitude: 0, longitude: -45}).sun.altitude < -89);
});

test('weather resolves cloud heights, wind, rain, snow, fog and thunder independently', () => {
  const clouds = effects({weather_code: 2, cloud_cover: 50, cloud_cover_high: 45,
    cloud_cover_low: 0, cloud_cover_mid: 10, wind_direction_10m: 270, wind_speed_10m: 6});
  assert.deepEqual([clouds.high, clouds.mid, clouds.low, clouds.crosswind], [.45, .1, 0, -.5]);
  const snow = effects({weather_code: 75, precipitation: .5, snowfall: .28});
  assert.ok(snow.snow > .8 && snow.rain === 0);
  const rain = effects({weather_code: 65, rain: 2.5, interval: 900});
  assert.ok(rain.rain === 1 && rain.snow === 0);
  assert.ok(effects({weather_code: 45, visibility: 100}).fog > .95);
  assert.ok(effects({weather_code: 99}).storm === 1);
  assert.throws(() => effects({weather_code: null}));
});

test('no weather request after geolocation denial or revocation', async () => {
  const permission = {state: 'denied'};
  const calls = [], reports = [];
  let refresh;
  const env = {
    window: {addEventListener() {}},
    document: {addEventListener() {}},
    navigator: {
      permissions: {query: async () => permission},
      geolocation: {getCurrentPosition(fn) { fn({coords: {latitude: 35.65866, longitude: 139.7454}}); }}
    },
    setInterval(fn) { refresh = fn; },
    setTimeout, clearTimeout, AbortController,
    async fetch(address) {
      calls.push(new URL(address));
      return {ok: true, json: async () => ({current: {weather_code: 0}})};
    }
  };
  vm.runInNewContext(source('weather.js'), env);
  await env.window.watchWeather(() => {}, report => reports.push(report));
  await refresh();
  assert.equal(calls.length, 0);
  permission.state = 'granted';
  permission.onchange();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.get('latitude'), '35.66');
  assert.equal(calls[0].searchParams.get('longitude'), '139.75');
  assert.equal(reports.at(-1).cloud, 0);
  permission.state = 'denied';
  permission.onchange();
  await refresh();
  assert.equal(reports.at(-1), null);
  assert.equal(calls.length, 1);
});
