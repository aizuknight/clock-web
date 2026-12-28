// Open-Meteo's WMO interpretation codes (https://open-meteo.com/en/docs).
// Use the code as a floor when an amount rounds to zero in a short interval.
const weatherCodes = {
  0:  {name:'快晴', cloud:0},
  1:  {name:'晴れ', cloud:.25},
  2:  {name:'一部曇り', cloud:.6},
  3:  {name:'曇り', cloud:1},
  45: {name:'霧', fog:.8},
  48: {name:'霧氷を伴う霧', fog:.9, freezing:1},
  51: {name:'弱い霧雨', rain:.1, drizzle:1},
  53: {name:'霧雨', rain:.2, drizzle:1},
  55: {name:'強い霧雨', rain:.3, drizzle:1},
  56: {name:'弱い着氷性の霧雨', rain:.15, drizzle:1, freezing:1},
  57: {name:'強い着氷性の霧雨', rain:.3, drizzle:1, freezing:1},
  61: {name:'弱い雨', rain:.3},
  63: {name:'雨', rain:.55},
  65: {name:'強い雨', rain:.9},
  66: {name:'弱い着氷性の雨', rain:.3, freezing:1},
  67: {name:'強い着氷性の雨', rain:.8, freezing:1},
  71: {name:'弱い雪', snow:.25},
  73: {name:'雪', snow:.5},
  75: {name:'強い雪', snow:.9},
  77: {name:'霧雪', snow:.2, grains:1},
  80: {name:'弱いにわか雨', rain:.35, showers:1},
  81: {name:'にわか雨', rain:.6, showers:1},
  82: {name:'激しいにわか雨', rain:1, showers:1},
  85: {name:'弱いにわか雪', snow:.35, showers:1},
  86: {name:'強いにわか雪', snow:.8, showers:1},
  95: {name:'雷雨', rain:.55, storm:.6},
  96: {name:'ひょうを伴う雷雨', rain:.75, storm:.8, hail:.35},
  97: {name:'強い雷雨', rain:1, storm:1},
  99: {name:'激しいひょうを伴う雷雨', rain:1, storm:1, hail:1}
};

// Visual intensities in [0, 1] and signed crosswind in [-1, 1].
function weatherEffects(current) {
  const clamp = n => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  const code = current.weather_code;
  if (!Number.isInteger(code)) throw new Error('Missing weather code');

  const {rain: rainfall = 0, snow: snowfall = 0, storm = 0, fog = 0, cloud = .8,
    drizzle = 0, freezing = 0, grains = 0, showers = 0, hail = 0} = weatherCodes[code] || {};
  const perHour = 3600 / (current.interval || 900);
  const liquid = (current.rain || 0) + (current.showers || 0);
  const rain = liquid || (snowfall || current.snowfall ? 0 : current.precipitation || 0);
  const wet = rainfall || snowfall || rain || current.snowfall;
  const cover = current.cloud_cover == null ? cloud : current.cloud_cover / 100;
  const wind = clamp((current.wind_speed_10m ?? 3) / 12);
  const direction = current.wind_direction_10m;
  return {
    cloud: clamp(Math.max(cover, storm, wet ? .65 : 0)),
    low: clamp((current.cloud_cover_low ?? cover * 94) / 100),
    mid: clamp((current.cloud_cover_mid ?? cover * 74) / 100),
    high: clamp((current.cloud_cover_high ?? cover * 66) / 100),
    rain: clamp(Math.max(rainfall, Math.sqrt(rain * perHour / 10))),
    snow: clamp(Math.max(snowfall, Math.sqrt((current.snowfall || 0) * perHour / 3))),
    fog: clamp(Math.max(fog, 1 - (current.visibility ?? 10000) / 3000)),
    storm, drizzle, freezing, grains, showers, hail,
    wind,
    crosswind: wind * (Number.isFinite(direction) ? Math.sin(direction * Math.PI / 180) : .8)
  };
}

window.watchWeather = async function (onLocation, onWeather, options = {}) {
  const {fixed, invalid, status = () => {}} = options;
  if (invalid || (!fixed && (!navigator.geolocation || window.isSecureContext === false))) {
    status(invalid ? '固定地点の指定が正しくありません。緯度、経度の順で入力し直してください。' :
      'この環境では位置情報を利用できません。固定地点を指定できます。');
    return onWeather(null);
  }
  const minute = 60000;
  let permission, request, nextUpdate = 0, lastSuccess = null;

  function stop(reason = '位置情報が許可されていません。サイト設定の確認または固定地点の指定が必要です。') {
    status(reason);
    request?.abort();
    request = null;
    nextUpdate = Infinity;
    lastSuccess = null;
    onLocation(null);
    onWeather(null);
  }

  async function refresh() {
    const now = Date.now();
    if (document.hidden || request || now < nextUpdate) return;
    if (lastSuccess !== null && now - lastSuccess >= 60 * minute) {
      lastSuccess = null;
      onWeather(null);
    }

    const controller = new AbortController();
    request = controller;
    nextUpdate = now + 5 * minute;
    let timeout, phase = 'location';
    try {
      if (!fixed) status('Chromium で現在地を取得しています。');
      const {coords} = fixed ? {coords: fixed} : await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          maximumAge: 10 * minute, timeout: 10000, enableHighAccuracy: false
        });
      });
      if (controller.signal.aborted) return;
      // Round to roughly a kilometre before sharing or offering a point to save.
      const latitude = Math.round(coords.latitude * 100) / 100;
      const longitude = Math.round(coords.longitude * 100) / 100;
      onLocation({latitude, longitude});
      phase = 'weather';
      status((fixed ? '固定地点を使用します。' : '現在地を取得しました。') + '天気を取得しています。');
      timeout = setTimeout(() => controller.abort(), 10000);
      const response = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
        '&current=weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,' +
        'wind_speed_10m,wind_direction_10m,precipitation,rain,showers,snowfall,visibility&wind_speed_unit=ms',
        {signal: controller.signal, referrerPolicy: 'no-referrer', cache: 'no-store'}
      );
      if (!response.ok) throw Object.assign(new Error('Weather unavailable'), {http: response.status});
      phase = 'data';
      const {current} = await response.json();
      if (controller.signal.aborted) return;
      onWeather(weatherEffects(current));
      lastSuccess = Date.now();
      nextUpdate = lastSuccess + 15 * minute;
      const time = new Date(lastSuccess).toLocaleTimeString('ja-JP', {hour:'2-digit', minute:'2-digit'});
      const cloud = Number.isFinite(current.cloud_cover) ? ' 雲量 ' + current.cloud_cover + '%。' : '';
      const name = weatherCodes[current.weather_code]?.name ?? '天気コード ' + current.weather_code;
      status(name + '。' + cloud + ' ' + time + ' に天気を取得しました。約15分ごとに更新します。');
    } catch (error) {
      if (request !== controller) return;
      let reason;
      if (phase === 'location') {
        if (error.code === 1) return stop();
        reason = error.code === 3 ? '10秒以内に現在地を取得できませんでした（3）。' :
          error.code === 2 ? 'Chromium が現在地を取得できませんでした（2）。' :
          '現在地の取得に失敗しました。';
        if (permission?.state === 'prompt') return stop(reason);
      } else {
        const failure = controller.signal.aborted ? '天気の取得が10秒で時間切れになりました。' :
          error.http ? '天気サービスがエラーを返しました（HTTP ' + error.http + '）。' :
          phase === 'data' ? '天気データを読み取れませんでした。' :
          '天気サービスと通信できませんでした。';
        reason = (fixed ? '' : '現在地は取得できました。') + failure;
      }
      status(reason + (lastSuccess === null ? ' 標準の空を表示中です。' : ' 前回の天気を表示中です。'));
      if (lastSuccess === null) onWeather(null);
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = null;
    }
  }

  // Some browsers implement geolocation but not the Permissions API.
  try {
    if (!fixed) permission = await navigator.permissions?.query({name: 'geolocation'});
  } catch {}
  if (permission) {
    permission.onchange = () => {
      if (permission.state !== 'granted') return stop();
      if (!request) {
        nextUpdate = 0;
        refresh();
      }
    };
    if (permission.state === 'denied') stop();
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  setInterval(refresh, minute);
  refresh();
};
