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
