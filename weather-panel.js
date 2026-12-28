// A fixed point is opt-in. Round before using it in a URL, file or forecast.
function fixedPoint(lat, lon, city) {
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
  if (!decimal.test(lat) || !decimal.test(lon)) return null;
  return roundedPoint(Number(lat), Number(lon), city);
}

function roundedPoint(latitude, longitude, city) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const point = {latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100};
  if (typeof city === 'string' && city.trim()) point.city = city.trim().slice(0, 100);
  return point;
}

const pointFileName = 'clock-web-location.json';

async function readPoint(file) {
  if (file.size > 4096) return null;
  const data = JSON.parse(await file.text());
  return roundedPoint(data?.latitude, data?.longitude, data?.city);
}

// Use the browser's origin-private file system. Reading never creates a file.
async function locationFile() {
  let directory;
  try {
    directory = await navigator.storage.getDirectory();
  } catch {
    return {};
  }
  try {
    const handle = await directory.getFileHandle(pointFileName);
    return {directory, exists: true, point: await readPoint(await handle.getFile())};
  } catch (error) {
    // A damaged file is an invalid fixed point. Do not silently switch to GPS.
    return {directory, exists: error.name !== 'NotFoundError'};
  }
}

async function savePoint({directory, exists}, data) {
  const handle = await directory.getFileHandle(pointFileName, {create: true});
  try {
    // createWritable replaces an existing file only on a successful close.
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  } catch (error) {
    // The very first getFileHandle(create) can leave an empty file on failure.
    if (!exists && (await handle.getFile()).size === 0) await directory.removeEntry(pointFileName);
    throw error;
  }
}

async function weatherPanel() {
  const byId = id => document.getElementById(id);
  const date = byId('date-line');
  const dialog = byId('weather-panel');
  const point = byId('point');
  const status = text => { byId('weather-status').textContent = text; };
  const fileStatus = text => { byId('file-status').textContent = text; };
  const saved = await locationFile();
  const params = new URLSearchParams(window.location.hash.slice(1));
  const fromUrl = params.has('lat') || params.has('lon');
  const fromFile = !fromUrl && window.location.hash !== '#auto' && !!saved.exists;
  const manual = fromUrl || fromFile;
  const fixed = fromUrl ? fixedPoint(params.get('lat'), params.get('lon'), params.get('city')) : fromFile && saved.point;
  const invalid = manual && !fixed;
  byId('mode').textContent = fromUrl ? '固定地点' : fromFile ? '保存地点' : '現在地';
  byId('auto').textContent = manual ? '現在地に戻す' : '再試行';
  byId('save-point').hidden = !saved.directory;
  byId('forget-point').hidden = !saved.exists;
  byId('use-saved').hidden = fromFile || !saved.point;
  if (!saved.directory) {
    byId('file-help').textContent = 'この環境では保存地点の自動読み込みができません。JSONファイルで保管できます。';
  } else if (saved.exists && !saved.point) {
    fileStatus('保存地点を読み取れませんでした。保存し直すか削除してください。');
  }
  const selected = byId('selected-city');
  let edited = false;
  function fillPoint(coords) {
    point.value = coords ? coords.latitude + ', ' + coords.longitude : '';
    selected.textContent = coords?.city || '';
    point.setCustomValidity('');
  }
  fillPoint(fixed);
  function showPoint(coords) {
    if (!edited && !manual) fillPoint(coords);
  }
  citySearch(coords => {
    edited = true;
    fillPoint(coords);
    fileStatus('');
  });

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
  byId('auto').onclick = () => changePoint(saved.exists ? 'auto' : '');
  byId('use-saved').onclick = () => changePoint('');
  byId('forget-point').onclick = async () => {
    try {
      await saved.directory.removeEntry(pointFileName);
      if (fromUrl) window.location.reload();
      else changePoint('');
    } catch {
      fileStatus('保存地点を削除できませんでした。');
    }
  };
  point.oninput = () => {
    edited = true;
    selected.textContent = '';
    point.setCustomValidity('');
    fileStatus('');
  };
  const input = byId('point-file');
  byId('import-point').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    try {
      const coords = await readPoint(file);
      if (!coords) throw new Error('Invalid coordinates');
      edited = true;
      fillPoint(coords);
      fileStatus('地点を読み込みました。上のボタンで使用方法を選んでください。');
    } catch {
      fileStatus('読み込めませんでした。緯度（latitude）と経度（longitude）が数値のJSONファイルを指定してください。');
    }
  };
  byId('place-form').onsubmit = async event => {
    event.preventDefault();
    const parts = point.value.normalize('NFKC').replace(/−/g, '-').trim().split(/[,、\s]+/);
    const next = parts.length === 2 && fixedPoint(parts[0], parts[1], selected.textContent);
    if (!next) {
      point.setCustomValidity('緯度（−90～90）、経度（−180～180）の順に数値を入力してください。');
      point.reportValidity();
      return;
    }
    const data = JSON.stringify(next, null, 2) + '\n';
    if (event.submitter?.id === 'export-point') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data], {type: 'application/json'}));
      link.download = pointFileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } else if (event.submitter?.id === 'save-point') {
      try {
        await savePoint(saved, data);
        changePoint('');
      } catch {
        fileStatus('地点を保存できませんでした。JSONに書き出して保管できます。');
      }
    } else {
      const params = new URLSearchParams({lat: next.latitude, lon: next.longitude});
      if (next.city) params.set('city', next.city);
      changePoint(params.toString());
    }
  };
  return {fixed, invalid, status, showPoint};
}
