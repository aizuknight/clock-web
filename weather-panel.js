// This version can be opened directly on a stationary display. No settings
// are stored in cookies or localStorage. A fixed point is opt-in via the URL.
function fixedPoint(lat, lon) {
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
  if (!decimal.test(lat) || !decimal.test(lon)) return null;
  const latitude = Number(lat), longitude = Number(lon);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return {latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100};
}

function weatherPanel() {
  const byId = id => document.getElementById(id);
  const date = byId('date-line');
  const dialog = byId('weather-panel');
  const point = byId('point');
  const status = text => { byId('weather-status').textContent = text; };
  const params = new URLSearchParams(window.location.hash.slice(1));
  const manual = params.has('lat') || params.has('lon');
  const fixed = manual && fixedPoint(params.get('lat'), params.get('lon'));
  const invalid = manual && !fixed;
  byId('mode').textContent = manual ? '固定地点' : '現在地';
  byId('auto').textContent = manual ? '現在地に戻す' : '再試行';
  if (fixed) point.value = fixed.latitude + ', ' + fixed.longitude;

  function open() {
    if (!dialog.open) dialog.showModal();
  }
  date.addEventListener('click', e => {
    if (date.hasAttribute('href') && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    e.preventDefault();
    open();
  });
  date.addEventListener('keydown', e => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    open();
  });
  byId('close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  function changePoint(hash) {
    if (window.location.hash.slice(1) === hash) window.location.reload();
    else window.location.hash = hash;
  }
  window.addEventListener('hashchange', () => window.location.reload());
  byId('auto').onclick = () => changePoint('');
  point.oninput = () => point.setCustomValidity('');
  byId('place-form').onsubmit = event => {
    event.preventDefault();
    const parts = point.value.normalize('NFKC').replace(/−/g, '-').trim().split(/[,、\s]+/);
    const next = parts.length === 2 && fixedPoint(parts[0], parts[1]);
    if (!next) {
      point.setCustomValidity('緯度（−90～90）、経度（−180～180）の順に数値を入力してください。');
      point.reportValidity();
      return;
    }
    changePoint('lat=' + next.latitude + '&lon=' + next.longitude);
  };
  return {fixed, invalid, status};
}
