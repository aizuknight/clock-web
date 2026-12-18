// Visual intensities in [0, 1] and signed crosswind in [-1, 1].
// Open-Meteo reports precipitation per sampling
// interval. Use hourly rates and WMO codes (even when amounts round to zero).
function weatherEffects(current) {
  const clamp = n => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  const code = current.weather_code;
  if (!Number.isInteger(code)) throw new Error('Missing weather code');

  const perHour = 3600 / (current.interval || 900);
  const snowfall = {71: .25, 73: .5, 75: .9, 77: .2, 85: .35, 86: .8}[code] || 0;
  const rainfall = {
    51: .1, 53: .2, 55: .3, 56: .15, 57: .3, 61: .3, 63: .55, 65: .9,
    66: .3, 67: .8, 80: .35, 81: .6, 82: 1, 95: .55, 96: .75, 99: 1
  }[code] || 0;
  const storm = {95: .6, 96: .8, 99: 1}[code] || 0;
  const liquid = (current.rain || 0) + (current.showers || 0);
  const rain = liquid || (snowfall || current.snowfall ? 0 : current.precipitation || 0);
  const wet = rainfall || snowfall || rain || current.snowfall;
  const cover = (current.cloud_cover ?? [0, 25, 60, 100][code] ?? 80) / 100;
  const wind = clamp((current.wind_speed_10m ?? 3) / 12);
  const direction = current.wind_direction_10m;
  return {
    cloud: clamp(Math.max(cover, storm, wet ? .65 : 0)),
    low: clamp((current.cloud_cover_low ?? cover * 94) / 100),
    mid: clamp((current.cloud_cover_mid ?? cover * 74) / 100),
    high: clamp((current.cloud_cover_high ?? cover * 66) / 100),
    rain: clamp(Math.max(rainfall, Math.sqrt(rain * perHour / 10))),
    snow: clamp(Math.max(snowfall, Math.sqrt((current.snowfall || 0) * perHour / 3))),
    fog: clamp(Math.max(code === 45 || code === 48 ? .8 : 0, 1 - (current.visibility ?? 10000) / 3000)),
    storm,
    wind,
    crosswind: wind * (Number.isFinite(direction) ? Math.sin(direction * Math.PI / 180) : .8)
  };
}

window.watchWeather = async function (onLocation, onWeather) {
  if (!navigator.geolocation) return onWeather(null);
  const minute = 60000;
  let permission, request, nextUpdate = 0, lastSuccess = null;

  function stop() {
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
    let timeout;
    try {
      const {coords} = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          maximumAge: 10 * minute, timeout: 10000, enableHighAccuracy: false
        });
      });
      if (controller.signal.aborted) return;
      // Round to roughly a kilometre before sharing. Never persist coordinates.
      const latitude = Math.round(coords.latitude * 100) / 100;
      const longitude = Math.round(coords.longitude * 100) / 100;
      onLocation({latitude, longitude});
      timeout = setTimeout(() => controller.abort(), 10000);
      const response = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
        '&current=weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,' +
        'wind_speed_10m,wind_direction_10m,precipitation,rain,showers,snowfall,visibility&wind_speed_unit=ms',
        {signal: controller.signal, referrerPolicy: 'no-referrer', cache: 'no-store'}
      );
      if (!response.ok) throw new Error('Weather unavailable');
      const {current} = await response.json();
      if (controller.signal.aborted) return;
      onWeather(weatherEffects(current));
      lastSuccess = now;
      nextUpdate = now + 15 * minute;
    } catch (error) {
      if (request !== controller) return;
      // Never repeat a permission prompt after denial or a failed location fix.
      if (error.code === 1 || (permission?.state === 'prompt' && (error.code === 2 || error.code === 3))) stop();
      else if (lastSuccess === null) onWeather(null);
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = null;
    }
  }

  // Some browsers implement geolocation but not the Permissions API.
  try {
    permission = await navigator.permissions?.query({name: 'geolocation'});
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
