// Prefer domestic matches, including kana and names with the suffix omitted.
// Keep every exact match so that e.g. both 府中市 remain selectable.
function localCities(name) {
  // Match typed pronunciations such as アイヅ and アイズ alike.
  const reading = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/づ/g, 'ず').replace(/ぢ/g, 'じ');
  const query = reading(name.normalize('NFKC').replace(/\s/g, ''));
  if (!query) return [];
  const cities = [], other = [], partial = [];
  for (const [pref, places] of Object.entries(municipalities)) {
    const term = query.startsWith(pref) ? query.slice(pref.length) : query;
    for (const [city, kana, latitude, longitude] of places) {
      const label = reading(city), sound = reading(kana);
      if (!label.startsWith(term) && !sound.startsWith(term) && !pref.startsWith(query)) continue;
      const place = {city: pref + ' ' + city, latitude, longitude};
      if (label === term || label.slice(0, -1) === term || sound === term ||
          sound.replace(/(し|く|まち|ちょう|むら|そん)$/, '') === term) {
        (city.endsWith('市') ? cities : other).push(place);
      } else {
        partial.push(place);
      }
    }
  }
  return cities.length || other.length ? cities.concat(other) : partial;
}

async function geocodeCity(name, signal) {
  const query = new URLSearchParams({name, language:'ja', count:10});
  const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + query,
    {signal, referrerPolicy:'no-referrer', cache:'no-store'});
  if (!response.ok) throw new Error('Geocoding unavailable');
  const {results = []} = await response.json();
  const places = [];
  for (const result of results) {
    if (result.feature_code && !/^(PPL|ADM)/.test(result.feature_code)) continue;
    if (typeof result.name !== 'string' || !result.name.trim()) continue;
    const label = [result.name, result.admin1, result.country || result.country_code]
      .filter(Boolean).join('、');
    const point = roundedPoint(result.latitude, result.longitude, label);
    if (point) places.push(point);
  }
  return places;
}

function citySearch(select) {
  const byId = id => document.getElementById(id);
  const form = byId('city-form');
  const input = byId('city');
  const status = byId('city-status');
  const results = byId('city-results');
  let request;

  function reset() {
    request?.abort();
    request = null;
    results.replaceChildren();
    status.textContent = '';
  }
  function toggle(open) {
    reset();
    form.hidden = !open;
    byId('place-form').hidden = open;
    byId('weather-status').hidden = open;
    if (byId('weather-panel').open) (open ? input : byId('find-city')).focus();
  }
  byId('find-city').onclick = () => toggle(true);
  byId('city-back').onclick = () => toggle(false);
  byId('weather-panel').addEventListener('close', () => toggle(false));
  input.oninput = reset;
  form.onsubmit = async event => {
    event.preventDefault();
    reset();
    const name = input.value.normalize('NFKC').trim();
    if (!name) {
      status.textContent = '市名を入力してください。';
      return;
    }
    let places = localCities(name);
    if (!places.length && name.length >= 2) {
      const controller = new AbortController();
      request = controller;
      const timer = setTimeout(() => controller.abort(), 10000);
      status.textContent = '市名を検索しています。';
      try {
        places = await geocodeCity(name, controller.signal);
        if (request !== controller) return;
      } catch {
        if (request === controller) status.textContent = '市名を検索できませんでした。緯度、経度でも指定できます。';
        return;
      } finally {
        clearTimeout(timer);
        if (request === controller) request = null;
      }
    }
    if (!places.length) {
      status.textContent = '候補が見つかりません。別の表記や英字をお試しください。';
      return;
    }
    status.textContent = places.length > 30 ? '先頭の30件を表示しています。市名を絞り込めます。' : '地点を選んでください。';
    for (const place of places.slice(0, 30)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = place.city + '（' + place.latitude + ', ' + place.longitude + '）';
      button.onclick = () => {
        toggle(false);
        select(place);
        byId('use-point').focus();
      };
      results.appendChild(button);
    }
  };
}
