// Optical path length relative to the zenith (Kasten & Young, 1989).
function airMass(altitude) {
  const h = Math.max(0, altitude);
  return 1 / (Math.sin(h * Math.PI / 180) + .50572 * (h + 6.07995) ** -1.6364);
}

// Directions in the ecliptic of date. Distances are in kilometres.
// Truncated lunar series from Meeus, Astronomical Algorithms, ch. 47 and 53.
function skyPosition(now, observer) {
  const rad = Math.PI / 180;
  const {sin, cos, asin, atan2} = Math;
  const dot = (v, w) => v[0]*w[0] + v[1]*w[1] + v[2]*w[2];
  const cross = ([x, y, z], [a, b, c]) => [y*c - z*b, z*a - x*c, x*b - y*a];
  const scale = (v, t) => v.map(x => x * t);
  const difference = (v, w) => v.map((x, i) => x - w[i]);
  const unit = v => scale(v, 1 / Math.hypot(...v));
  const days = now / 86400000 - 10957.5; // J2000
  const d = days + 69 / 86400; // approximate terrestrial time
  const T = d / 36525;
  const angle = (degrees, rate) => ((degrees + rate * d) % 360) * rad;

  // Approximate local solar time without a location fix. Keep the clock's
  // original Tokyo setting for Japan and the local meridian elsewhere.
  const meridian = -new Date(now).getTimezoneOffset() / 4;
  const latitude = (observer?.latitude ?? 35.7) * rad;
  const longitude = observer?.longitude ?? (meridian === 135 ? 139.7 : meridian);
  const sidereal = ((280.46062 + 360.9856473663 * days + longitude) % 360) * rad;
  const tilt = (23.43929 - .013004 * T) * rad;
  const toEcliptic = (x, y, z) => [x, y*cos(tilt) + z*sin(tilt), z*cos(tilt) - y*sin(tilt)];
  const east = toEcliptic(-sin(sidereal), cos(sidereal), 0);
  const equator = toEcliptic(cos(sidereal), sin(sidereal), 0);
  const up = toEcliptic(cos(latitude)*cos(sidereal), cos(latitude)*sin(sidereal), sin(latitude));

  function horizon(v) {
    const h = asin(Math.min(1, Math.max(-1, dot(v, up)))) / rad;
    // Fade the near-horizon correction below the horizon as well so the
    // changing colours of twilight never jump at the formula's lower limit.
    const refraction = h > -2 && h < 89 ?
      Math.min(1, h + 2) * 1.02 / (60 * Math.tan(rad * (h + 10.3 / (h + 5.11)))) : 0;
    return {altitude: h + refraction, hour: atan2(-dot(v, east), dot(v, equator))};
  }

  const sol = angle(280.46646, .98564736);
  const M = angle(357.52911, .98560028);
  const lambda = sol + rad * (1.9146*sin(M) + .02*sin(2*M) + .00029*sin(3*M));
  const sun = [cos(lambda), sin(lambda), 0];

  const L = angle(218.3164477 - .001579*T*T, 13.17639648);
  const D = angle(297.8501921, 12.19074912);
  const m = angle(134.9633964 + .008741*T*T, 13.06499295);
  const F = angle(93.272095 - .003654*T*T, 13.22935024);
  const lon = L + rad * (
    6.288774*sin(m) + 1.274027*sin(2*D-m) + .658314*sin(2*D) + .213618*sin(2*m)
    - .185116*sin(M) - .114332*sin(2*F) + .058793*sin(2*D-2*m) + .057066*sin(2*D-M-m)
    + .053322*sin(2*D+m) + .045758*sin(2*D-M) - .040923*sin(M-m) - .03472*sin(D)
    - .030383*sin(M+m) + .015327*sin(2*D-2*F) - .012528*sin(2*F+m) + .01098*sin(m-2*F));
  const lat = rad * (5.128122*sin(F) + .280602*sin(m+F) + .277693*sin(m-F)
    + .173237*sin(2*D-F) + .055413*sin(2*D+F-m) + .046271*sin(2*D-F-m)
    + .032573*sin(2*D+F) + .017198*sin(2*m+F) + .009267*sin(2*D+m-F) + .008823*sin(2*m-F));
  const distance = 385000.56 - 20905.36*cos(m) - 3699.11*cos(2*D-m) - 2955.97*cos(2*D)
    - 569.93*cos(2*m) + 246.16*cos(2*m-2*D) - 204.59*cos(M-2*D) - 170.73*cos(m+2*D);
  const center = scale([cos(lat)*cos(lon), cos(lat)*sin(lon), sin(lat)], distance);
  const sight = difference(center, scale(up, 6371));
  const toMoon = unit(sight);
  const toSun = unit(difference(scale(sun, 149598000), center));

  // Cassini's laws give the Moon's spin axis and prime meridian. Transform
  // both the observer and Sun to the same frame as the topographic data.
  const node = L - F;
  const i = 1.54242 * rad;
  const pole = [-sin(i)*sin(node), sin(i)*cos(node), cos(i)];
  const ascending = [cos(node), sin(node), 0];
  const prime = difference(scale(ascending, -cos(F)), scale(cross(pole, ascending), sin(F)));
  const axes = [prime, cross(pole, prime), pole];
  const view = axes.map(axis => -dot(axis, toMoon));
  const light = axes.map(axis => dot(axis, toSun));
  const right = unit(cross(toMoon, up));
  const roll = atan2(dot(right, pole), dot(cross(right, toMoon), pole));
  const moon = {...horizon(toMoon), roll, view, light, distance: Math.hypot(...sight),
    lit: (1 + dot(light, view)) / 2};
  return {sun: horizon(sun), moon, latitude, sidereal};
}
