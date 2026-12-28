const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = ['municipalities.js','city-search.js','weather-panel.js']
  .map(file => readFileSync(join(__dirname, '..', file), 'utf8')).join('\n');
const {localCities, municipalities} = vm.runInNewContext(source + '\n;({localCities,municipalities})');
const labels = query => Array.from(localCities(query), point => point.city);

test('the offline index covers every prefecture and uses rounded coordinates', () => {
  const entries = Object.values(municipalities).flat();
  assert.equal(Object.keys(municipalities).length, 47);
  assert.equal(entries.length, 1741);
  assert.equal(entries.filter(([name]) => name.endsWith('市')).length, 792);
  for (const [name, kana, lat, lon] of entries) {
    assert.ok(name && kana && lat > 20 && lat < 46 && lon > 122 && lon < 154);
    assert.equal(lat, Math.round(lat*100)/100);
    assert.equal(lon, Math.round(lon*100)/100);
  }
});

test('domestic searches accept municipality names, omitted suffixes, kana and prefectures', () => {
  assert.deepEqual(labels('府中市'), ['東京都 府中市','広島県 府中市']);
  assert.deepEqual(labels('伊達市'), ['北海道 伊達市','福島県 伊達市']);
  assert.deepEqual(labels('福島県　伊達市'), ['福島県 伊達市']);
  assert.equal(labels('横浜')[0], '神奈川県 横浜市');
  assert.deepEqual(labels('仙台市'), labels('せんだい'));
  assert.deepEqual(labels('アイヅワカマツ'), ['福島県 会津若松市']);
  assert.deepEqual(labels('つくば'), ['茨城県 つくば市']);
  assert.deepEqual(labels('津'), ['三重県 津市']);
  assert.deepEqual(labels('四日市'), ['三重県 四日市市']);
  assert.deepEqual(labels(' '), []);
  assert.deepEqual(labels('Paris'), []);
});

test('online geocoding encodes the query and offers valid, disambiguated, rounded places', async () => {
  const geocode = vm.runInNewContext(source + '\ngeocodeCity', {
    URLSearchParams,
    async fetch(url, options) {
      const target = new URL(url);
      assert.equal(target.origin, 'https://geocoding-api.open-meteo.com');
      assert.equal(target.searchParams.get('name'), 'A & B');
      assert.equal(target.searchParams.get('language'), 'ja');
      assert.equal(options.referrerPolicy, 'no-referrer');
      return {ok:true, json:async () => ({results:[
        {name:'Paris', country:'France', latitude:48.85341, longitude:2.3488},
        {name:'Paris', admin1:'Texas', country_code:'US', latitude:33.66, longitude:-95.55},
        {name:'Unknown', latitude:91, longitude:0},
        {name:'Park', feature_code:'PRK', latitude:48.86, longitude:2.3}
      ]})};
    }
  });
  const matches = await geocode('A & B');
  assert.deepEqual(Array.from(matches, m => ({...m})), [
    {city:'Paris、France', latitude:48.85, longitude:2.35},
    {city:'Paris、Texas、US', latitude:33.66, longitude:-95.55}
  ]);
});
