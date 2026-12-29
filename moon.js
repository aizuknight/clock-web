// Orthographic view of the Moon. The two cylindrical grids in terrain.js
// contain LRO reflectance and surface height, registered at 5 samples/degree.
function makeMoon({lunarSurface, createCanvas, loadImage}, onReady) {
  const disk = createCanvas();
  const diameter = 384;
  disk.width = disk.height = diameter;
  const ctx = disk.getContext('2d');
  const pixels = ctx.createImageData(diameter, diameter);
  let grid, width, height, last;
  loadImage(lunarSurface, image => {
    const map = createCanvas();
    map.width = width = image.width;
    map.height = image.height;
    height = image.height / 2;
    const data = map.getContext('2d', {willReadFrequently: true});
    data.drawImage(image, 0, 0);
    const rgba = data.getImageData(0, 0, width, height * 2).data;
    grid = new Uint8Array(width * height * 2);
    for (let i = 0; i < grid.length; i++) grid[i] = rgba[i * 4];
    onReady();
  });

  function sample(x, y, layer) {
    x = Math.max(0, Math.min(width - 1.001, x));
    y = Math.max(0, Math.min(height - 1.001, y));
    const u = x | 0, v = y | 0;
    const i = v * width + u + layer;
    x -= u; y -= v;
    const a = grid[i] + (grid[i+1] - grid[i]) * x;
    const b = grid[i+width] + (grid[i+width+1] - grid[i+width]) * x;
    return a + (b - a) * y;
  }

  function shade({view, light, lit}, path) {
    const [vx, vy, vz] = view, [sx, sy, sz] = light;
    const horizontal = Math.sqrt(1 - vz*vz);
    const ca = vx / horizontal, sa = vy / horizontal;
    const samples = height / Math.PI; // grid cells/radian
    const km = 1737.4 / samples;      // distance between samples at the equator
    const relief = width * height;
    const earthshine = 2 + 28 * (1 - lit) ** 3;
    // A low Moon loses more blue than red to the longer path through air.
    const red = 1.035 * Math.exp(-.0075 * path);
    const green = Math.exp(-.026 * path);
    const blue = .957 * Math.exp(-.062 * path);
    for (let j = 0; j < diameter; j++) {
      const y = 1 - (j + .5) * 2 / diameter;
      for (let i = 0; i < diameter; i++) {
        const x = (i + .5) * 2 / diameter - 1;
        const r2 = x*x + y*y;
        if (r2 >= 1) continue;
        const z = Math.sqrt(1 - r2);
        // Rotate the surface normal for optical and diurnal libration.
        const f = horizontal*z - vz*y;
        const nx = ca*f - sa*x, ny = sa*f + ca*x, nz = horizontal*y + vz*z;
        const u = width/2 + samples * Math.atan2(ny, nx) - .5;
        const v = height/2 - samples * Math.asin(nz) - .5;
        const cosLat = Math.max(.045, Math.sqrt(1 - nz*nz));
        const incidence = nx*sx + ny*sy + nz*sz;
        const albedo = sample(u, v, 0) / 155;
        let direct = 0;
        if (incidence > -.12) {
          // Project sunlight onto the local east and north tangents.
          const east = (nx*sy - ny*sx) / cosLat, north = (sz - nz*incidence) / cosLat;
          const dx = (sample(u+1, v, relief) - sample(u-1, v, relief)) / (32 * km * cosLat);
          const dy = (sample(u, v-1, relief) - sample(u, v+1, relief)) / (32 * km);
          // At the limb each pixel sees several overlapping mountains.
          // Their slopes are unresolved, particularly near opposition.
          const resolved = Math.min(1, 5 * z);
          const local = (incidence - resolved * (dx*east + dy*north)) /
            Math.sqrt(1 + resolved*resolved * (dx*dx + dy*dy));
          if (local > 0) {
            // Follow grazing rays over the curved surface. Nearby crater
            // walls can shadow a point even if its normal faces the Sun.
            let visibility = 1;
            if (incidence < .44) {
              const base = sample(u, v, relief);
              for (let t = 1; t < 43 && visibility > 0; t *= 1.45) {
                const h = sample(u + t*east/cosLat, v - t*north, relief);
                const slope = (h - base) / (16 * km * t) - .5 * t / samples;
                visibility = Math.min(visibility, Math.max(0, .5 + (incidence - slope) * 95));
              }
            }
            // Lunar-Lambert reflectance (Lommel-Seeliger plus diffuse light).
            const flux = .64 * 2 * local / (local + z) + .36 * local;
            direct = (1 - resolved * (1 - visibility)) * Math.pow(flux, .6);
          }
        }
        const shadow = earthshine * (.15 + .85 * albedo);
        const radiance = direct * Math.max(0, albedo * 265 - 45) * (.94 + .08 * lit);
        const value = radiance < 215 ? radiance : 215 + 40 * (1 - Math.exp((215-radiance)/40));
        const k = (j * diameter + i) * 4;
        pixels.data[k] = (shadow * .69 + value) * red;
        pixels.data[k+1] = (shadow * .84 + value) * green;
        pixels.data[k+2] = (shadow + value) * blue;
        pixels.data[k+3] = Math.min(1, (1-r2) * diameter / 4) * 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  // Surface geometry changes slowly. Reuse it while clouds and light move.
  return moon => {
    if (!grid) return null;
    const path = Math.max(0, airMass(moon.altitude) - 1.65);
    if (!last || Math.abs(path - last.path) > .25 ||
        moon.light.some((n,i) => Math.abs(n - last.light[i]) > .0003) ||
        moon.view.some((n,i) => Math.abs(n - last.view[i]) > .0006)) {
      shade(moon, path);
      last = {...moon, path};
    }
    return disk;
  };
}
