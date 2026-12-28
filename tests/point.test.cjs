const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = file => readFileSync(join(__dirname, '..', file), 'utf8');
const point = vm.runInNewContext(source('weather-panel.js') + '\nfixedPoint');

test('fixed locations require two valid decimal degrees and are rounded before use', () => {
  assert.deepEqual({...point('-33.8662', '151.2099')}, {latitude:-33.87, longitude:151.21});
  assert.deepEqual({...point('0', '0')}, {latitude:0, longitude:0});
  for (const [lat,lon] of [['', ''], [null, '1'], ['-91','-6'], ['0', '180.1'], ['90.001','0'],
    ['0','2e1'], ['35.7',''], ['+1','NaN'], ['0',null]]) assert.equal(point(lat,lon), null);
});

function fixture(errorCode) {
  const requests = [], reports = [], messages = [], positions = [];
  let fixes = 0, queries = 0;
  const env = {
    window: {addEventListener() {}}, document: {addEventListener() {}},
    navigator: {
      permissions: {query: async () => { queries++; return {state:'granted'}; }},
      geolocation: {getCurrentPosition(ok, bad) { fixes++; bad({code:errorCode}); }}
    },
    setInterval() {}, setTimeout, clearTimeout, AbortController,
    async fetch(url) {
      requests.push(new URL(url));
      return {ok:true, json:async () => ({current:{weather_code:65,cloud_cover:92}})};
    }
  };
  vm.runInNewContext(source('weather.js'), env);
  return async options => {
    await env.window.watchWeather(p=>positions.push(p),r=>reports.push(r),
      {...options,status:s=>messages.push(s)});
    await new Promise(resolve=>setImmediate(resolve));
    return {fixes,queries,positions,reports,messages,requests};
  };
}

test('explicit fixed mode never probes location permissions and still receives real weather fields', async () => {
  const state = await fixture()({fixed:point('35.68123','139.7555')});
  assert.equal(state.fixes + state.queries,0);
  assert.equal(state.requests.length,1);
  const query = state.requests[0].searchParams;
  assert.equal(query.get('latitude'),'35.68');
  assert.equal(query.get('longitude'),'139.76');
  assert.equal(state.positions.at(-1).latitude,35.68);
  assert.ok(state.reports.at(-1).rain > .8);
  assert.match(state.messages.at(-1), /92%/);
});

test('an invalid fixed point never silently initiates geolocation or weather requests', async () => {
  const state = await fixture()({invalid:true});
  assert.equal(state.fixes + state.queries + state.requests.length,0);
  assert.equal(state.reports.at(-1),null);
  assert.match(state.messages.at(-1),/正しくありません/);
});

test('the status distinguishes location errors, with no substitute city', async () => {
  for (const [code,pattern] of [[1,/許可/],[2,/（2）/],[3,/（3）/]]) {
    const state = await fixture(code)({});
    assert.equal(state.fixes,1);
    assert.equal(state.requests.length,0);
    assert.equal(state.reports.at(-1),null);
    assert.match(state.messages.at(-1),pattern);
  }
});

// Exercise the panel with a tiny origin-private file system. Writes become
// visible only on close, as in FileSystemFileHandle.createWritable().
function display(initial, hash = '', failWrite = false) {
  let data = initial, reloads = 0;
  const directory = {
    async getFileHandle(name, options) {
      assert.equal(name, 'clock-web-location.json');
      if (data === undefined) {
        if (!options?.create) throw Object.assign(new Error(), {name:'NotFoundError'});
        data = '';
      }
      return {
        async getFile() { return new Blob([data]); },
        async createWritable() {
          let contents;
          return {
            async write(value) {
              if (failWrite) throw new Error('Out of space');
              contents = value;
            },
            async close() { data = contents; }
          };
        }
      };
    },
    async removeEntry(name) {
      assert.equal(name, 'clock-web-location.json');
      data = undefined;
    }
  };
  const elements = {};
  for (const [,id] of source('index.html').matchAll(/id="([^"]+)"/g)) {
    elements[id] = {id, addEventListener() {}, setCustomValidity() {}, reportValidity() {}};
  }
  const location = {hash, reload() { reloads++; }};
  const env = {
    window:{location, addEventListener() {}}, URLSearchParams,
    document:{getElementById:id => elements[id]},
    navigator:{storage:{getDirectory:async () => directory}}
  };
  const panel = vm.runInNewContext(source('city-search.js') + '\n' + source('weather-panel.js') + '\nweatherPanel', env);
  return {
    panel, elements, location, data:() => data, reloads:() => reloads,
    submit:id => elements['place-form'].onsubmit({preventDefault() {}, submitter:elements[id]})
  };
}

test('only explicit saving creates the local file, rounded and reusable without GPS or a URL', async () => {
  const clock = display();
  const panel = await clock.panel();
  panel.showPoint({latitude:35.68,longitude:139.76});
  assert.equal(clock.data(), undefined);
  clock.elements.point.value = '３５．６８１２３、１３９．７５５５';
  await clock.submit('save-point');
  assert.deepEqual(JSON.parse(clock.data()), {latitude:35.68,longitude:139.76});
  assert.equal(clock.reloads(), 1);
  const reopened = display(clock.data());
  const {fixed, invalid} = await reopened.panel();
  const live = await fixture()({fixed, invalid});
  assert.equal(live.fixes + live.queries, 0);
  assert.equal(live.requests[0].searchParams.get('latitude'), '35.68');
  await reopened.elements['forget-point'].onclick();
  assert.equal(reopened.data(), undefined);
});

test('URL overrides, automatic location and invalid overrides preserve the saved city', async () => {
  const stored = JSON.stringify({latitude:34.5683,longitude:133.2364,city:'広島県 府中市'});
  const normal = display(stored);
  const {fixed} = await normal.panel();
  assert.deepEqual({...fixed}, {latitude:34.57,longitude:133.24,city:'広島県 府中市'});
  normal.elements.auto.onclick();
  assert.equal(normal.location.hash, 'auto');
  assert.equal(normal.data(), stored);
  const auto = await display(stored, '#auto').panel();
  assert.ok(!auto.fixed && !auto.invalid);
  const explicit = await display(stored, '#lat=0&lon=0').panel();
  assert.deepEqual({...explicit.fixed}, {latitude:0,longitude:0});
  const invalid = await display(stored, '#lat=0').panel();
  assert.ok(!invalid.fixed && invalid.invalid);
});

test('malformed saved files block GPS and weather until repaired or removed', async () => {
  for (const data of ['{','null','{}','{"latitude":"10","longitude":23}',
    '{"latitude":91,"longitude":25}', '{"latitude":0,"longitude":181}', ' '.repeat(4097)]) {
    const clock = display(data);
    const {fixed, invalid} = await clock.panel();
    assert.ok(invalid && !fixed);
    const live = await fixture()({fixed, invalid});
    assert.equal(live.fixes + live.queries + live.requests.length, 0);
    assert.equal(clock.elements['forget-point'].hidden, false);
    assert.equal(clock.data(), data);
  }
});

test('a failed save leaves the current point and any existing file intact', async () => {
  for (const data of [undefined, '{"latitude":35,"longitude":139}']) {
    const clock = display(data, '', true);
    await clock.panel();
    clock.elements.point.value = '12.34, 56.78';
    await clock.submit('save-point');
    assert.equal(clock.data(), data);
    assert.equal(clock.reloads(), 0);
    assert.match(clock.elements['file-status'].textContent, /保存できません/);
  }
});
