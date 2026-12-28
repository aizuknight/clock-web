# Sources for the clock

## Weather

[Weather data by Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The clock converts the current observations and model estimates into visual cloud cover, wind, precipitation, fog and lighting. In this local edition the date opens a status panel with a link to the provider. See the [data sources and licence](https://open-meteo.com/en/licence).

## Locations

* The offline Japanese municipality index in `municipalities.js` is derived from [Code for Fukui's localgovjp](https://code4fukui.github.io/localgovjp/localgovjp.json) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)). It includes cities, Tokyo's special wards, towns and villages. Coordinates are rounded to 0.01°.
* 出典は[国土地理院の地名・住所検索](https://maps.gsi.go.jp/)です。[国土地理院コンテンツ利用規約](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)に基づき、役場の座標が自治体の外にある双葉町、三島村（硫黄島）、十島村（中之島）、竹富町（竹富島）について、検索結果を小数第2位に丸めて代表地点としました。
* Online search uses [Open-Meteo Geocoding](https://open-meteo.com/en/docs/geocoding-api), with place data from [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Moon, stars and atmosphere

* The surface grids in `terrain.js` use the [CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit/) by Ernie Wright (USRA), NASA's Scientific Visualization Studio. Lunar Reconnaissance Orbiter WAC reflectance and LOLA topography from NASA/GSFC/Arizona State University, resampled for spherical relief shading.
* `stars.js` in this folder includes positions, apparent magnitudes and colour indices from the [Yale Bright Star Catalogue, 5th Revised Edition](https://heasarc.gsfc.nasa.gov/W3Browse/star-catalog/bsc5p.html), D. Hoffleit and W. H. Warren, Jr., via NASA HEASARC.
* The Milky Way layer uses the celestial-coordinate Milky Way map in [Deep Star Maps 2020](https://science.nasa.gov/svs/deep-star-maps-2020/) by Ernie Wright, NASA's Scientific Visualization Studio. It was resampled and tone-mapped. The map incorporates ESA/Gaia/DPAC data and fills gaps from UCAC3.
* The ephemeris uses a truncated series from Jean Meeus, *Astronomical Algorithms*, 2nd edition. The optical air mass approximation is from F. Kasten and A. T. Young (1989).
* `air.webp` is a precomputed lookup table for a spherical atmosphere, spanning 62 solar elevations. `mist.webp` is the integrated density of a procedural fog volume. Both were calculated for the clock.

## Clouds

These cloud masks and relative luminance fields were derived from [Poly Haven](https://polyhaven.com/license) HDR skies under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). They are lit and animated in the browser.

| Asset | Original sky | Authors |
| --- | --- | --- |
| `cirrus.webp` | [Scythian Tombs (Pure Sky)](https://polyhaven.com/a/scythian_tombs_puresky) | Sergej Majboroda and Jarod Guest |
| `distant.webp` | [Sunflowers (Pure Sky)](https://polyhaven.com/a/sunflowers_puresky) | Sergej Majboroda and Jarod Guest |
| `broken.webp` | [Cloud Layers](https://polyhaven.com/a/cloud_layers) | Greg Zaal |
| `cumulus.webp` | [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal and Jarod Guest |
| `overcast.webp` | [Overcast Soil (Pure Sky)](https://polyhaven.com/a/overcast_soil_puresky) | Sergej Majboroda and Jarod Guest |

## Type

JetBrains Mono by The JetBrains Mono Project Authors, [SIL Open Font License 1.1](../fonts/OFL.txt).
