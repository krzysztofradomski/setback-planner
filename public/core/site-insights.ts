// Surroundings, prices and listings for a located parcel, gathered by the worker (no CORS on these hosts):
// OpenStreetMap (Overpass) and OSRM for roads, transit, forest, power lines and drive times; the national price register (RCN)
// for notarial land prices; Otodom and OLX for current asking prices. Each source fails on its own.
import { geographicPoint, projectPoint } from './geospatial.ts';

type P = [number, number];
/** `bearing`: compass degrees (0 = north, clockwise) from the parcel to the feature's nearest mapped point; absent when the parcel touches it. */
export interface Near { name?: string; kind: string; distance: number; detail?: string; ref?: string; bearing?: number }
export interface Stat { year: string; val: number }
export interface Sale { date: string; price: number; area: number; perM2: number; use?: string; purpose?: string; place?: string }
/** One house or flat sale from the price register; perM2 is per m² of usable floor area when the register gives it. */
export interface HomeSale { date: string; price: number; area?: number; perM2?: number; place?: string }
/** Median per calendar year, oldest first. */
export interface YearMedian { year: number; count: number; median: number }
export interface Listing { source: 'Otodom' | 'OLX'; title: string; url: string; price?: number; area?: number; perM2?: number; distance?: number; place?: string }
export interface SiteInsights {
  retrievedAt: string;
  admin?: { voivodeship: string; county: string; commune: string; region: string; teryt?: string };
  /** source 'tiles': VersaTiles vector tiles only (no power lines, transit within ~2 km); 'overpass': full OpenStreetMap query. */
  osm: { status: 'ok' | 'error'; source?: 'overpass' | 'tiles'; road?: Near; busStop?: Near; rail?: Near; forest?: Near; water?: Near; powerLines: Near[]; nuisance: Near[]; buildings200?: number; amenities?: Near[]; zones?: Near[] };
  /** PVGIS (EU JRC): yearly yield of 1 kWp at the optimal fixed angle, from satellite radiation over `years`. */
  solar?: { kwhPerKwp: number; angle: number; azimuth: number; database: string; years: string };
  /** GIOŚ: the current air-quality index at the nearest state monitoring station. */
  air?: { station: string; distance: number; index: string; at: string };
  /** GUS Bank Danych Lokalnych: the commune's yearly figures. */
  stats?: { unit: string; population: Stat[]; dwellings: Stat[]; migration: Stat[]; buildMonths: Stat[]; investment?: Stat[]; businesses?: Stat[]; newBusinesses?: Stat[]; closedBusinesses?: Stat[]; water?: Stat[]; sewer?: Stat[]; gas?: Stat[]; unemployment?: Stat[] };
  /** GUGiK address service: the nearest official address point within 100 m of the parcel point. */
  address?: { status: 'found' | 'none' | 'error'; street?: string; number?: string; city?: string; postcode?: string; distance?: number };
  /** PRG (GUGiK): the town whose administrative limits hold the parcel point; farmland inside towns needs no conversion decision. */
  town?: { status: 'found' | 'none' | 'error'; name?: string };
  /** Open-Meteo historical weather (ERA5 reanalysis, Copernicus/ECMWF) at the parcel: yearly averages over `years`. */
  climate?: { years: string; frostDays: number; rainMm: number; snowCm: number; maxGustKmh: number };
  /** IMGW-PIB: the nearest river gauge within 10 km and its current reading against its warning and alarm levels (cm). */
  river?: { status: 'found' | 'none' | 'error'; station?: string; river?: string; distance?: number; level?: number; warning?: number; alarm?: number; at?: string };
  drives: (Near & { km: number; minutes: number })[];
  prices: { status: 'ok' | 'none' | 'error'; radius: number; count: number; median?: number; q1?: number; q3?: number; estimate?: number; buildingOnly?: boolean; sales: Sale[]; trend?: YearMedian[]; basis?: 'year' | 'recent' };
  /** Otodom and OLX: houses and flats for sale in the commune, with median asking prices. */
  homeListings?: { houses: AskingSummary; flats: AskingSummary };
  /** RSPO (register of schools): nearest kindergartens and primary schools in the parcel's county. 'off' without API credentials. */
  schools?: { status: 'found' | 'none' | 'error' | 'off'; kindergartens: School[]; primary: School[] };
  /** General plan of the commune (POG): the zone at the parcel with its limits; adopted plans first, else the draft. */
  pog?: { status: 'found' | 'none' | 'error'; adopted?: boolean; zones: PogZone[] };
  /** PIG-PIB maps at the parcel: engineering-geology conditions (1:300 000), geological unit (1:50 000), main groundwater reservoir. */
  geology?: { status: 'found' | 'none' | 'error'; conditions?: string; area?: string; mapYear?: string; unit?: string; genesis?: string; age?: string; reservoir?: string; reservoirDepth?: number };
  /** EGMS (Copernicus) vertical ground motion 2016–2020 at the parcel, mm per year; negative means the ground sinks. */
  motion?: { status: 'found' | 'none' | 'error'; mmPerYear?: number };
  /** National asbestos database: buildings with asbestos products within 200 m. */
  asbestos?: { status: 'found' | 'none' | 'error'; count: number; nearest?: number; onParcel: boolean };
  /** State Forests database (BDL): nearest forest stand within 500 m. */
  forestStand?: { status: 'found' | 'none' | 'error'; distance?: number; species?: string };
  /** Neighbourhood context from the same register: whole-house prices and flat prices per m². */
  homes?: { houses: HomeSummary; flats: HomeSummary };
  listings: { status: 'ok' | 'none' | 'error'; searched: string[]; items: Listing[]; match?: Listing };
}

/** One institution from RSPO, measured to the parcel. */
export interface School { name: string; kind: string; distance: number; place?: string; pupils?: number; nonPublic?: boolean; rspo?: number }
/** Asking prices of current listings: medians over ads with a price (per m² where the ad gives an area). */
export interface AskingSummary { status: 'ok' | 'none' | 'error'; count: number; medianPrice?: number; medianPerM2?: number; items: Listing[] }
export interface PogZone { layer: string; title: string; fields: Record<string, string> }
export interface HomeSummary { status: 'ok' | 'none' | 'error'; count: number; median?: number; q1?: number; q3?: number; trend: YearMedian[]; sales: HomeSale[]; basis?: 'year' | 'recent' }

const segDist = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
export const insideRing = (p: P, ring: P[]) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
/** Shortest distance in metres between a parcel ring and a point or polyline (0 when they touch or overlap). */
export function distanceToParcel(ring: P[], line: P[]): number {
  if (line.some(p => insideRing(p, ring))) return 0;
  let best = Infinity;
  for (const v of line) ring.forEach((a, i) => { best = Math.min(best, segDist(v, a, ring[(i + 1) % ring.length])); });
  if (line.length > 1) for (const v of ring) line.slice(1).forEach((b, i) => { best = Math.min(best, segDist(v, line[i], b)); });
  return Math.round(best);
}
/** Shortest distance in metres from a parcel ring to any of many points, e.g. the drawn pixels of a network map (0 when one is inside). */
export function pointsToParcel(ring: P[], points: P[]): number | null {
  let best = Infinity;
  for (const p of points) { if (insideRing(p, ring)) return 0; ring.forEach((a, i) => { best = Math.min(best, segDist(p, a, ring[(i + 1) % ring.length])); }); }
  return best === Infinity ? null : Math.round(best);
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length / 2; return s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2; };
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
/** Yearly medians of `value`, oldest year first (the report lists them newest first). */
export function yearTrend<T extends { date: string }>(items: T[], value: (t: T) => number | undefined): YearMedian[] {
  const by = new Map<number, number[]>();
  for (const t of items) { const v = value(t), y = Number(t.date.slice(0, 4)); if (v !== undefined && Number.isFinite(v)) by.set(y, [...by.get(y) ?? [], v]); }
  return [...by].sort((a, b) => a[0] - b[0]).map(([year, vs]) => ({ year, count: vs.length, median: Math.round(median(vs)) }));
}
export const slug = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^powiat\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const opt = <K extends string, V>(k: K, v: V | undefined) => (v ? { [k]: v } : {}) as Partial<Record<K, V>>;

const surfaceNames: Record<string, string> = { asphalt: 'asfalt', concrete: 'beton', paving_stones: 'kostka', sett: 'bruk' };
const paved = /^(asphalt|paved|concrete|concrete:plates|concrete:lanes|paving_stones|sett|chipseal|metal)$/;
const roadKinds: Record<string, string> = { motorway: 'autostrada', trunk: 'droga ekspresowa', primary: 'droga główna', secondary: 'droga drugorzędna', tertiary: 'droga trzeciorzędna', unclassified: 'droga lokalna', residential: 'ulica osiedlowa', living_street: 'strefa zamieszkania', service: 'droga dojazdowa', track: 'droga gruntowa', road: 'droga' };
export interface OsmElement { type: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; geometry?: { lat: number; lon: number }[]; tags?: Record<string, string> }
const amenityKinds: [string, (t: Record<string, string>) => boolean][] = [['szkoła', t => t.amenity === 'school'], ['przedszkole', t => t.amenity === 'kindergarten'], ['sklep spożywczy', t => t.shop === 'supermarket' || t.shop === 'convenience'], ['apteka', t => t.amenity === 'pharmacy'], ['przychodnia', t => t.amenity === 'doctors' || t.amenity === 'clinic']];
/** Nearest features of each kind from an Overpass answer, measured to the parcel ring (EPSG:2180). */
export function readOsm(elements: OsmElement[], ring: P[]): SiteInsights['osm'] {
  const shape = (e: OsmElement): P[] => (e.geometry ?? (e.lat !== undefined ? [{ lat: e.lat, lon: e.lon! }] : e.center ? [e.center] : [])).map(g => projectPoint([g.lon, g.lat]));
  const cx = ring.reduce((n, q) => n + q[0], 0) / ring.length, cy = ring.reduce((n, q) => n + q[1], 0) / ring.length;
  const near = (test: (t: Record<string, string>) => boolean, describe: (t: Record<string, string>) => Omit<Near, 'distance'>) => elements.filter(e => e.type !== 'count' && e.tags && test(e.tags) && shape(e).length)
    .map(e => {
      const pts = shape(e), distance = distanceToParcel(ring, pts);
      // Direction to the feature's closest mapped point (EPSG:2180 points are [easting, northing]).
      const closest = pts.reduce((best, q) => { const d = distanceToParcel(ring, [q]); return d < best.d ? { q, d } : best; }, { q: pts[0], d: Infinity }).q;
      const bearing = distance > 0 ? Math.round((Math.atan2(closest[0] - cx, closest[1] - cy) * 180 / Math.PI + 360) % 360) % 360 : undefined;
      return { ...describe(e.tags!), distance, ...(bearing !== undefined ? { bearing } : {}) };
    }).sort((a, b) => a.distance - b.distance);
  const road = near(x => !!roadKinds[x.highway] && !/^(motorway|trunk)$/.test(x.highway), x => ({ name: x.name ?? x.ref, kind: roadKinds[x.highway], ...(x.ref ? { ref: x.ref } : {}), detail: x.surface ? (paved.test(x.surface) ? (surfaceNames[x.surface] ? `utwardzona (${surfaceNames[x.surface]})` : 'utwardzona') : 'nieutwardzona') : x.highway === 'track' ? 'nieutwardzona' : undefined }))[0];
  const count = elements.find(e => e.type === 'count')?.tags;
  return {
    status: 'ok', ...opt('road', road),
    ...opt('busStop', near(x => x.highway === 'bus_stop' || (x.public_transport === 'platform' && x.bus === 'yes'), x => ({ name: x.name, kind: 'przystanek autobusowy' }))[0]),
    ...opt('rail', near(x => x.railway === 'station' || x.railway === 'halt', x => ({ name: x.name, kind: x.railway === 'halt' ? 'przystanek kolejowy' : 'stacja kolejowa' }))[0]),
    ...opt('forest', near(x => x.landuse === 'forest' || x.natural === 'wood', x => ({ name: x.name, kind: 'las', detail: x.leaf_type === 'needleleaved' ? 'iglasty' : x.leaf_type === 'broadleaved' ? 'liściasty' : x.leaf_type === 'mixed' ? 'mieszany' : undefined }))[0]),
    ...opt('water', near(x => /^(river|stream|canal)$/.test(x.waterway ?? ''), x => ({ name: x.name, kind: x.waterway === 'river' ? 'rzeka' : x.waterway === 'canal' ? 'kanał' : 'ciek' }))[0]),
    powerLines: near(x => x.power === 'line' || x.power === 'minor_line', x => { const kv = Math.max(0, ...String(x.voltage ?? '').split(';').map(v => Number(v) / 1000).filter(Number.isFinite)); return { kind: kv >= 110 ? 'linia WN' : kv >= 1 ? 'linia SN' : x.power === 'minor_line' ? 'linia nN' : 'linia energetyczna', detail: kv ? `${kv} kV` : undefined }; })
      .filter((n, i, all) => all.findIndex(m => m.kind === n.kind) === i).slice(0, 3),
    nuisance: near(x => /^(industrial|landfill|quarry)$/.test(x.landuse ?? '') || x.man_made === 'wastewater_plant' || x.power === 'substation' || x.power === 'plant' || /^(motorway|trunk)$/.test(x.highway ?? '') || x.aeroway === 'aerodrome', x => ({ name: x.name, kind: x.landuse === 'industrial' ? 'teren przemysłowy' : x.landuse === 'landfill' ? 'składowisko odpadów' : x.landuse === 'quarry' ? 'kopalnia/żwirownia' : x.man_made === 'wastewater_plant' ? 'oczyszczalnia ścieków' : x.power === 'substation' ? 'stacja elektroenergetyczna' : x.power === 'plant' ? 'elektrownia' : x.aeroway ? 'lotnisko' : roadKinds[x.highway] }))
      .filter((n, i, all) => all.findIndex(m => m.kind === n.kind) === i).slice(0, 5),
    ...(count ? { buildings200: Number(count.ways ?? count.total ?? 0) } : {}),
    // Protection zones the law ties to distance: cemeteries (houses 50–150 m away), wind turbines, military areas.
    zones: near(x => x.landuse === 'cemetery' || x.amenity === 'grave_yard' || x['generator:source'] === 'wind' || x.landuse === 'military', x => ({ name: x.name, kind: x.landuse === 'military' ? 'teren wojskowy' : x['generator:source'] === 'wind' ? 'turbina wiatrowa' : 'cmentarz' }))
      .filter((n, i, all) => all.findIndex(m => m.kind === n.kind) === i),
    amenities: amenityKinds.map(([kind, test]) => near(test, x => ({ name: x.name, kind }))[0]).filter((n): n is Near => !!n),
  };
}

/** Public road category from its official number (OSM `ref`); undefined when the number is not mapped or not in the national scheme. */
export function roadCategory(ref?: string): 'autostrada' | 'ekspresowa' | 'krajowa' | 'wojewódzka' | 'powiatowa' | 'gminna' | undefined {
  const r = (ref ?? '').split(';')[0].trim().replace(/\s+/g, '').toUpperCase();
  return /^A\d+$/.test(r) ? 'autostrada' : /^S\d+$/.test(r) ? 'ekspresowa' : /^(DK)?\d{1,2}$/.test(r) ? 'krajowa' : /^(DW)?\d{3}$/.test(r) ? 'wojewódzka' : /^\d{4}[A-Z]$/.test(r) ? 'powiatowa' : /^\d{6}[A-Z]$/.test(r) ? 'gminna' : undefined;
}
/** Minimum distance of a building from the outer edge of the carriageway, art. 43(1) of the Public Roads Act: [built-up area, elsewhere] in metres. */
export const roadSetback: Record<NonNullable<ReturnType<typeof roadCategory>>, [number, number]> = { autostrada: [30, 50], ekspresowa: [20, 40], krajowa: [10, 25], wojewódzka: [8, 20], powiatowa: [8, 20], gminna: [6, 15] };
/** PVGIS PVcalc answer (optimalangles=1, 1 kWp). */
export function readPvgis(j: { inputs?: { meteo_data?: { radiation_db?: string; year_min?: number; year_max?: number }; mounting_system?: { fixed?: { slope?: { value?: number }; azimuth?: { value?: number } } } }; outputs?: { totals?: { fixed?: { E_y?: number } } } }): NonNullable<SiteInsights['solar']> {
  const e = j.outputs?.totals?.fixed?.E_y, fixed = j.inputs?.mounting_system?.fixed, m = j.inputs?.meteo_data;
  if (!(typeof e === 'number' && e > 0)) throw new Error('No PVGIS yield');
  return { kwhPerKwp: Math.round(e), angle: Math.round(fixed?.slope?.value ?? 0), azimuth: Math.round(fixed?.azimuth?.value ?? 0), database: m?.radiation_db ?? 'PVGIS', years: m?.year_min ? `${m.year_min}–${m.year_max}` : '' };
}
type GiosStation = Record<string, string | number>;
/** Nearest GIOŚ station to a point in EPSG:2180, with its distance in metres. */
export function nearestStation(stations: GiosStation[], point: P) {
  return stations.map(s => { const at = projectPoint([Number(s['WGS84 λ E']), Number(s['WGS84 φ N'])]); return { id: Number(s['Identyfikator stacji']), name: String(s['Nazwa stacji']), distance: Math.round(Math.hypot(at[0] - point[0], at[1] - point[1])) }; })
    .filter(s => Number.isFinite(s.distance) && s.id).sort((a, b) => a.distance - b.distance)[0];
}
export function readAqIndex(j: { AqIndex?: Record<string, string | number | null> }, station: { name: string; distance: number }): NonNullable<SiteInsights['air']> {
  const a = j.AqIndex, index = a?.['Nazwa kategorii indeksu'], at = a?.['Data wykonania obliczeń indeksu'];
  if (typeof index !== 'string' || !index) throw new Error('No index');
  return { station: station.name, distance: station.distance, index, at: String(at ?? '') };
}
/** GUS BDL variables: population (72305), dwellings completed (748601), net migration (1365234), months to build a new single-family house (747069). */
// investment: the commune's investment spending per resident (zł); businesses: REGON entities per 10 000 residents, new and removed;
// water, sewer, gas: % of residents using each network; unemployment: registered unemployed, % of working-age residents.
export const bdlVariables = { population: 72305, dwellings: 748601, migration: 1365234, buildMonths: 747069, investment: 1725023, businesses: 60530, newBusinesses: 60529, closedBusinesses: 60528, water: 79133, sewer: 79130, gas: 79127, unemployment: 79214 } as const;
export function readBdl(j: { results?: { id: number | string; values?: { year: string; val: number }[] }[] }, unit: string): NonNullable<SiteInsights['stats']> {
  const series = (id: number) => (j.results?.find(r => Number(r.id) === id)?.values ?? []).filter(v => Number.isFinite(v.val)).map(v => ({ year: v.year, val: v.val }));
  // A decade of residents for the population trend; the other series feed a 6-year table.
  const out = { unit, population: series(bdlVariables.population).slice(-11), dwellings: series(bdlVariables.dwellings).slice(-6), migration: series(bdlVariables.migration).slice(-6), buildMonths: series(bdlVariables.buildMonths).slice(-6) };
  for (const k of ['investment', 'businesses', 'newBusinesses', 'closedBusinesses', 'water', 'sewer', 'gas', 'unemployment'] as const) { const xs = series(bdlVariables[k]).slice(-11); if (xs.length) (out as NonNullable<SiteInsights['stats']>)[k] = xs; }
  if (!out.population.length) throw new Error('No GUS data');
  return out;
}

/** Split a line into runs that carry one label each (a tile may merge two named streets into one line); the vertex where the name changes ends one run and starts the next. */
export function byLabel<Q>(line: Q[], labelOf: (q: Q) => string | undefined): (readonly [Q[], string | undefined])[] {
  const runs: [Q[], string | undefined][] = [];
  for (const q of line) {
    const n = labelOf(q), run = runs.at(-1);
    if (run && (!n || !run[1] || n === run[1])) { run[0].push(q); run[1] ??= n; } else runs.push([run ? [run[0].at(-1)!, q] : [q], n]);
  }
  return runs;
}
const TILE_ZOOM = 14, tileOf = (lon: number, lat: number) => { const k = 2 ** TILE_ZOOM, r = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * k), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * k)]; };
const tileLonLat = (x: number, y: number): [number, number] => { const k = 2 ** TILE_ZOOM; return [x / k * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / k))) * 180 / Math.PI]; };
/** The same features from OpenStreetMap vector tiles (VersaTiles shortbread), turned into Overpass-like elements for readOsm. */
export async function tileElements(tiles: { buffer: Uint8Array; x: number; y: number }[], point: P): Promise<OsmElement[]> {
  const [{ VectorTile }, { PbfReader }] = await Promise.all([import('@mapbox/vector-tile'), import('pbf')]);
  const out: OsmElement[] = [];
  let buildings = 0;
  const kindTags: Record<string, (k: string) => Record<string, string> | null> = {
    streets: k => roadKinds[k] ? { highway: k } : null,
    land: k => k === 'forest' || k === 'wood' ? { landuse: 'forest' } : /^(industrial|landfill|quarry)$/.test(k) ? { landuse: k } : null,
    water_lines: k => /^(river|stream|canal)$/.test(k) ? { waterway: k } : null,
    public_transport: k => k === 'bus_stop' ? { highway: 'bus_stop' } : k === 'station' || k === 'halt' || k === 'railway_station' ? { railway: k === 'halt' ? 'halt' : 'station' } as Record<string, string> : null,
  };
  for (const { buffer, x, y } of tiles) {
    const tile = new VectorTile(new PbfReader(buffer));
    // Shortbread `streets` carry no names; `street_labels` are the same lines with names, so join them on shared vertices.
    const labelAt = new Map<string, string>(), labels = tile.layers.street_labels;
    for (let i = 0; labels && i < labels.length; i++) {
      const f = labels.feature(i), name = f.properties.name;
      if (name) for (const part of f.loadGeometry()) for (const q of part) labelAt.set(`${f.properties.kind}:${q.x},${q.y}`, String(name));
    }
    for (const [name, toTags] of Object.entries(kindTags)) {
      const layer = tile.layers[name];
      for (let i = 0; layer && i < layer.length; i++) {
        const f = layer.feature(i), tags = toTags(String(f.properties.kind ?? ''));
        if (!tags) continue;
        if (name === 'streets' && f.properties.surface) tags.surface = String(f.properties.surface);
        if (f.properties.name) tags.name = String(f.properties.name);
        for (const [part, label] of name === 'streets' ? f.loadGeometry().flatMap(p => byLabel(p, q => labelAt.get(`${f.properties.kind}:${q.x},${q.y}`))) : f.loadGeometry().map(p => [p, undefined] as const)) {
          const geometry = part.map(q => { const [lon, lat] = tileLonLat(x + q.x / layer.extent, y + q.y / layer.extent); return { lat, lon }; });
          // a forest the parcel stands in: its outline is far away, so mark the inside with the query point itself
          if (f.type === 3 && insideRing(point, geometry.map(g => projectPoint([g.lon, g.lat])))) { const [lon, lat] = geographicPoint(point); geometry.push({ lat, lon }); }
          out.push({ type: f.type === 1 ? 'node' : 'way', tags: { ...tags, ...(label ? { name: label } : {}) }, ...(f.type === 1 ? geometry[0] : { geometry }) });
        }
      }
    }
    // Everyday places: shortbread `pois` carry the OSM amenity/shop values themselves.
    const pois = tile.layers.pois;
    for (let i = 0; pois && i < pois.length; i++) {
      const f = pois.feature(i), amenity = String(f.properties.amenity ?? ''), shop = String(f.properties.shop ?? ''), c = f.loadGeometry()[0]?.[0];
      const tags: Record<string, string> = /^(school|kindergarten|pharmacy|doctors|clinic)$/.test(amenity) ? { amenity } : /^(supermarket|convenience)$/.test(shop) && amenity !== 'fuel' ? { shop } : {};
      if (!c || !Object.keys(tags).length) continue;
      if (f.properties.name) tags.name = String(f.properties.name);
      const [lon, lat] = tileLonLat(x + c.x / pois.extent, y + c.y / pois.extent);
      out.push({ type: 'node', lat, lon, tags });
    }
    const b = tile.layers.buildings;
    for (let i = 0; b && i < b.length; i++) {
      const [ring] = b.feature(i).loadGeometry(), c = ring?.[0];
      if (!c) continue;
      const at = projectPoint(tileLonLat(x + c.x / b.extent, y + c.y / b.extent));
      if (Math.hypot(at[0] - point[0], at[1] - point[1]) <= 200) buildings++;
    }
  }
  out.push({ type: 'count', tags: { ways: String(buildings) } });
  return out;
}

/** Unbuilt-land sales from an RCN WFS answer: one per transaction, plausible prices only, newest first. */
export function readRcn(xml: string, now = Date.now()): Sale[] {
  const out = new Map<string, Sale>();
  for (const m of xml.matchAll(/<wfs:member>([\s\S]*?)<\/wfs:member>/g)) {
    const f = (k: string) => m[1].match(new RegExp(`<ms:${k}[^>]*>([\\s\\S]*?)</ms:${k}>`))?.[1].replace(/<[^>]+>/g, '').trim() ?? '';
    if (f('NIER_RODZAJ') !== 'nieruchomoscGruntowaNiezabudowana' || f('TRAN_RODZAJ_TRANS') !== 'wolnyRynek') continue;
    const price = Number(f('TRAN_CENA_BRUTTO')), raw = Number(f('NIER_POW_GRUNTU')),
      // Counties differ: some give hectares, others (e.g. Masovia) m². Below 100 can only be hectares for a building plot.
      area = raw < 100 ? raw * 10000 : raw, date = f('DOK_DATA').slice(0, 10);
    if (!(price > 0 && area >= 200 && area <= 20000) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || now - Date.parse(date) > 4 * 365 * 864e5) continue;
    const perM2 = price / area;
    if (perM2 < 5 || perM2 > 5000) continue;
    out.set(f('TRAN_OZNACZENIE_TRANS') || f('DOK_OZNACZENIE') + date, { date, price, area: Math.round(area), perM2: Math.round(perM2), use: f('DZI_SPOSOB_UZYT') || undefined, purpose: f('DZI_PRZEZN_WMPZP') || undefined, place: f('DZI_ADRES').replace(/^MSC:/, '').split(';')[0] || undefined });
  }
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date));
}
/** Free-market house or flat sales from an RCN WFS answer (ms:budynki or ms:lokale): one per transaction, newest first.
 *  A transaction selling several flats (or a flat with a garage unit) is priced per m² of all its dwellings together. */
export function readRcnHomes(xml: string, kind: 'houses' | 'flats', now = Date.now()): HomeSale[] {
  const deals = new Map<string, { date: string; price: number; area: number; known: boolean; place?: string }>();
  for (const m of xml.matchAll(/<wfs:member>([\s\S]*?)<\/wfs:member>/g)) {
    const f = (k: string) => m[1].match(new RegExp(`<ms:${k}[^>]*>([\\s\\S]*?)</ms:${k}>`))?.[1].replace(/<[^>]+>/g, '').trim() ?? '';
    if (f('TRAN_RODZAJ_TRANS') !== 'wolnyRynek') continue;
    if (kind === 'flats' ? f('LOK_FUNKCJA') !== 'mieszkalna' : f('BUD_RODZAJ') !== 'mieszkalny' || f('NIER_RODZAJ') !== 'nieruchomoscGruntowaZabudowana') continue;
    const price = Number(f('TRAN_CENA_BRUTTO')), date = f('DOK_DATA').slice(0, 10), floor = Number(f(kind === 'flats' ? 'LOK_POW_UZYT' : 'BUD_POW_UZYT'));
    if (!(price > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || now - Date.parse(date) > 4 * 365 * 864e5) continue;
    const id = f('TRAN_OZNACZENIE_TRANS') || f('DOK_OZNACZENIE') + date, d = deals.get(id) ?? { date, price, area: 0, known: true, place: f(kind === 'flats' ? 'LOK_ADRES' : 'BUD_ADRES').match(/MSC:([^;]+)/)?.[1] };
    if (floor > 0) d.area += floor; else d.known = false;
    deals.set(id, d);
  }
  const out: HomeSale[] = [];
  for (const d of deals.values()) {
    const area = d.known && d.area > 0 ? d.area : undefined, perM2 = area ? d.price / area : undefined;
    // Plausibility: a flat needs its area and 2 000–40 000 zł/m²; a house 50 000 zł – 20 mln zł.
    if (kind === 'flats' ? !(perM2 && area! >= 15 && area! <= 400 && perM2 >= 2000 && perM2 <= 40000) : !(d.price >= 50000 && d.price <= 2e7)) continue;
    out.push({ date: d.date, price: d.price, ...(area ? { area: Math.round(area * 10) / 10, perM2: Math.round(perM2!) } : {}), ...(d.place ? { place: d.place } : {}) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
/** The sales that set today's price, for land, houses and flats alike: this year's when there are at least three, else
 *  the 10 latest. `newest` is sorted newest first. */
function recentSales<T extends { date: string }>(newest: T[], now: number): { sales: T[]; basis: 'year' | 'recent' } {
  const thisYear = newest.filter(s => s.date.startsWith(String(new Date(now).getFullYear())));
  return thisYear.length >= 3 ? { sales: thisYear, basis: 'year' } : { sales: newest.slice(0, 10), basis: 'recent' };
}
/** Flats are summarised per m², houses by their whole price (the register rarely gives a house's floor area). The median
 *  rests on recent sales (see recentSales); the yearly trend uses every sale. */
export function homeSummary(sales: HomeSale[], kind: 'houses' | 'flats', now = Date.now()): HomeSummary {
  const value = (s: HomeSale) => kind === 'flats' ? s.perM2 : s.price, valued = sales.filter(s => value(s) !== undefined);
  if (!valued.length) return { status: 'none', count: 0, trend: [], sales: [] };
  const { sales: basis, basis: kindOf } = recentSales(valued, now), vs = basis.map(s => value(s)!);
  return { status: 'ok', count: vs.length, median: Math.round(median(vs)), q1: Math.round(quantile(vs, .25)), q3: Math.round(quantile(vs, .75)), trend: yearTrend(sales, value), sales: sales.slice(0, 8), basis: kindOf };
}

/** General plan zones from the GUGiK POG feature-info HTML: one accordion per layer, label/value pairs in list items. */
/** Active kindergartens and primary schools from an RSPO /api/placowki/ page, nearest first (5 of each). Kindergartens
 *  include pre-school points and units; a primary school's own pre-school class does not count as a kindergarten. */
export function readRspo(items: unknown[], ring: P[]): { kindergartens: School[]; primary: School[] } {
  type Item = { numerRspo?: number; nazwa?: string; typ?: { nazwa?: string }; dataLikwidacji?: string | null; geolokalizacja?: { latitude?: string; longitude?: string }[] | { latitude?: string; longitude?: string }; miejscowosc?: string; ulica?: string; numerBudynku?: string; liczbaUczniow?: number; statusPublicznoPrawny?: { nazwa?: string } };
  const kindergartens: School[] = [], primary: School[] = [];
  for (const raw of items as Item[]) {
    const type = raw.typ?.nazwa ?? '', geo = Array.isArray(raw.geolokalizacja) ? raw.geolokalizacja[0] : raw.geolokalizacja;
    const lat = Number(geo?.latitude), lon = Number(geo?.longitude);
    if (raw.dataLikwidacji || !raw.nazwa || !Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
    const list = /^szkoła podstawowa/i.test(type) ? primary : /przedszkol/i.test(type) && !/oddział przedszkolny/i.test(type) ? kindergartens : null;
    if (!list) continue;
    list.push({ name: raw.nazwa.trim().slice(0, 160), kind: type, distance: distanceToParcel(ring, [projectPoint([lon, lat])]), ...(raw.miejscowosc ? { place: [raw.miejscowosc, raw.ulica, raw.numerBudynku].filter(Boolean).join(' ') } : {}),
      ...(raw.liczbaUczniow ? { pupils: raw.liczbaUczniow } : {}), ...(/niepubliczn/i.test(raw.statusPublicznoPrawny?.nazwa ?? '') ? { nonPublic: true } : {}), ...(raw.numerRspo ? { rspo: raw.numerRspo } : {}) });
  }
  const top = (xs: School[]) => xs.sort((a, b) => a.distance - b.distance).slice(0, 5);
  return { kindergartens: top(kindergartens), primary: top(primary) };
}
/** Median asking prices of house or flat ads. Implausible ads (a parking space sold as a flat, a typo price) are dropped:
 *  flats 2 000–40 000 zł/m², houses 50 000 zł – 20 mln zł and 1 000–30 000 zł/m² where the area is known. */
export function askingSummary(items: Listing[], kind: 'houses' | 'flats'): AskingSummary {
  const ok = items.filter(l => l.price && (kind === 'flats' ? !!l.perM2 && l.perM2 >= 2000 && l.perM2 <= 40000 : l.price >= 50000 && l.price <= 2e7 && (!l.perM2 || (l.perM2 >= 1000 && l.perM2 <= 30000))));
  if (!ok.length) return { status: 'none', count: 0, items: [] };
  const per = ok.filter(l => l.perM2).map(l => l.perM2!);
  return { status: 'ok', count: ok.length, medianPrice: Math.round(median(ok.map(l => l.price!)) / 1000) * 1000, ...(per.length ? { medianPerM2: Math.round(median(per)) } : {}), items: ok.slice(0, 8) };
}
const pogSkip = /^(O usłudze|Przestrzeń nazw|Lokalny id|Wersja id|Początek wersji obiektu|Koniec wersji obiektu|Nazwa alternatywna)$/;
export function readPog(html: string): PogZone[] {
  const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return html.split('<div class="accordion">').slice(1).map(block => {
    const head = [...block.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map(m => text(m[1])).filter(Boolean);
    const fields: Record<string, string> = {};
    for (const m of block.matchAll(/<li>\s*<span class="list-item-value">([\s\S]*?)<\/span>([\s\S]*?)<\/li>/g)) { const k = text(m[1]), v = text(m[2]); if (v && v !== '-' && !pogSkip.test(k)) fields[k] = v.slice(0, 400); }
    return { layer: (head[0] ?? '').replace(/^POG( projektowane)?\s*-\s*/, ''), title: head[1] ?? '', fields };
  }).filter(z => z.layer && Object.keys(z.fields).length);
}
/** Attributes of an ArcGIS REST identify answer, per layer id. */
export function readIdentify(json: string): Map<number, Record<string, string>[]> {
  const out = new Map<number, Record<string, string>[]>();
  for (const r of (JSON.parse(json) as { results?: { layerId: number; attributes: Record<string, string> }[] }).results ?? []) out.set(r.layerId, [...out.get(r.layerId) ?? [], r.attributes]);
  return out;
}
/** Nearest address point from a GUGiK UUG GetAddressReverse answer (radius 100 m). */
export function readAddress(json: string): NonNullable<SiteInsights['address']> {
  const r = Object.values((JSON.parse(json) as { results?: Record<string, { city?: string; street?: string | null; number?: string; code?: string; distance?: string }> }).results ?? {})[0];
  if (!r?.city || !r.number) return { status: 'none' };
  return { status: 'found', city: r.city, number: r.number, ...opt('street', r.street ?? undefined), ...opt('postcode', r.code), distance: Math.round(Number(r.distance) || 0) };
}
/** Town name from a PRG WFS answer for the A04_Granice_miast layer ("Piaseczno - miasto" → "Piaseczno"). */
export function readTown(xml: string): NonNullable<SiteInsights['town']> {
  if (!/<wfs:FeatureCollection/.test(xml)) throw new Error('No WFS answer');
  const name = xml.match(/<ms:JPT_NAZWA_>([^<]+)</)?.[1].trim().replace(/\s+-\s+(miasto|gmina miejska)$/, '');
  return name ? { status: 'found', name } : { status: 'none' };
}
/** Yearly averages from an Open-Meteo archive answer with daily temperature_2m_min, precipitation_sum, snowfall_sum, wind_gusts_10m_max. */
export function readClimate(j: { daily?: { time?: string[]; temperature_2m_min?: (number | null)[]; precipitation_sum?: (number | null)[]; snowfall_sum?: (number | null)[]; wind_gusts_10m_max?: (number | null)[] } }): NonNullable<SiteInsights['climate']> {
  const d = j.daily, time = d?.time ?? [];
  if (time.length < 360 || !d?.temperature_2m_min?.some(v => v !== null)) throw new Error('No climate data');
  const years = time.length / 365.25, sum = (xs?: (number | null)[]) => (xs ?? []).reduce<number>((t, v) => t + (v ?? 0), 0);
  return { years: `${time[0].slice(0, 4)}–${time.at(-1)!.slice(0, 4)}`, frostDays: Math.round(d.temperature_2m_min.filter(v => v !== null && v < 0).length / years),
    rainMm: Math.round(sum(d.precipitation_sum) / years), snowCm: Math.round(sum(d.snowfall_sum) / years), maxGustKmh: Math.round(Math.max(...(d.wind_gusts_10m_max ?? []).filter((v): v is number => v !== null))) };
}
/** Nearest IMGW river gauge within 10 km from the hydro list, with its reading in cm. */
export function readRiver(stations: Record<string, string | null>[], point: P): NonNullable<SiteInsights['river']> {
  const num = (v: string | null | undefined) => v === null || v === undefined || v === '' ? undefined : Number(v);
  const s = stations.map(x => { const at = projectPoint([Number(x.lon), Number(x.lat)]); return { x, d: Math.hypot(at[0] - point[0], at[1] - point[1]) }; })
    .filter(s => Number.isFinite(s.d) && num(s.x.stan_wody) !== undefined).sort((a, b) => a.d - b.d)[0];
  if (!s || s.d > 10000) return { status: 'none' };
  const { x } = s;
  return { status: 'found', station: x.stacja ?? '', ...opt('river', x.rzeka ?? undefined), distance: Math.round(s.d), level: num(x.stan_wody), ...opt('warning', num(x.stan_ostrzegawczy)), ...opt('alarm', num(x.stan_alarmowy)), ...opt('at', x.stan_wody_data_pomiaru ?? undefined) };
}

/** Sources that failed this time, as [English, Polish] labels: the report offers to fetch them again and the worker
 *  does not cache an answer with gaps. */
export function missingInsights(i: SiteInsights, osm = true): [string, string][] {
  const out: [string, string][] = [];
  if (osm && (i.osm.status === 'error' || i.osm.source !== 'overpass')) out.push(['OpenStreetMap: schools, kindergartens, shops, roads, power lines', 'OpenStreetMap: szkoły, przedszkola, sklepy, drogi, linie energetyczne']);
  if (i.prices.status === 'error') out.push(['land prices (RCN)', 'ceny gruntów (RCN)']);
  if (!i.homes || i.homes.houses.status === 'error' || i.homes.flats.status === 'error') out.push(['house and flat prices (RCN)', 'ceny domów i mieszkań (RCN)']);
  if (i.listings.status === 'error') out.push(['listings (Otodom, OLX)', 'ogłoszenia (Otodom, OLX)']);
  if (!i.homeListings || i.homeListings.houses.status === 'error' || i.homeListings.flats.status === 'error') out.push(['house and flat listings (Otodom, OLX)', 'ogłoszenia domów i mieszkań (Otodom, OLX)']);
  if (!i.solar) out.push(['solar energy (PVGIS)', 'energia słoneczna (PVGIS)']);
  if (!i.air) out.push(['air quality (GIOŚ)', 'jakość powietrza (GIOŚ)']);
  if (!i.stats) out.push(['commune statistics (GUS)', 'statystyki gminy (GUS)']);
  if (i.pog?.status === 'error') out.push(['general plan (POG)', 'plan ogólny (POG)']);
  if (i.geology?.status === 'error' || i.motion?.status === 'error') out.push(['geology and ground motion (PIG-PIB, EGMS)', 'geologia i ruch terenu (PIG-PIB, EGMS)']);
  if (i.asbestos?.status === 'error') out.push(['asbestos database', 'baza azbestowa']);
  if (i.forestStand?.status === 'error') out.push(['State Forests database', 'Bank Danych o Lasach']);
  if (i.schools?.status === 'error') out.push(['schools and kindergartens (RSPO)', 'szkoły i przedszkola (RSPO)']);
  if (!i.climate) out.push(['climate (Open-Meteo)', 'klimat (Open-Meteo)']);
  if (i.address?.status === 'error' || i.town?.status === 'error') out.push(['address and town limits (GUGiK)', 'adres i granice miasta (GUGiK)']);
  if (i.river?.status === 'error') out.push(['river gauge (IMGW)', 'wodowskaz (IMGW)']);
  return out;
}

/** Median price of comparable sales (housing land when at least three are known) and the parcel's value at that price.
 *  The value rests on recent deals only: this year's sales when there are at least three, else the 10 latest. The yearly
 *  trend still uses every sale of the last 4 years. */
export function priceSummary(sales: Sale[], area: number, radius: number, now = Date.now()): SiteInsights['prices'] {
  const building = sales.filter(s => /mieszkan|zabud/i.test(`${s.purpose} ${s.use}`)), use = building.length >= 3 ? building : sales;
  if (!use.length) return { status: 'none', radius, count: 0, sales: [] };
  const newest = [...use].sort((a, b) => b.date.localeCompare(a.date)), recent = recentSales(newest, now), per = recent.sales.map(s => s.perM2), med = median(per);
  return { status: 'ok', radius, count: recent.sales.length, median: Math.round(med), q1: Math.round(quantile(per, .25)), q3: Math.round(quantile(per, .75)), estimate: Math.round(med * area / 1000) * 1000, buildingOnly: use === building, sales: newest.slice(0, 12), trend: yearTrend(use, s => s.perM2), basis: recent.basis };
}

/** Plot listings in an Otodom search page (__NEXT_DATA__). */
export function readOtodom(html: string): Listing[] {
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!json) return [];
  type Item = { title?: string; slug?: string; totalPrice?: { value?: number }; areaInSquareMeters?: number; pricePerSquareMeter?: { value?: number }; location?: { address?: { city?: { name?: string } } } };
  const items = (JSON.parse(json) as { props?: { pageProps?: { data?: { searchAds?: { items?: Item[] } } } } }).props?.pageProps?.data?.searchAds?.items ?? [];
  return items.filter(i => i.title && i.slug).map(i => ({ source: 'Otodom' as const, title: i.title!.slice(0, 140), url: `https://www.otodom.pl/pl/oferta/${encodeURIComponent(i.slug!)}`, price: i.totalPrice?.value, area: i.areaInSquareMeters, perM2: i.pricePerSquareMeter?.value ? Math.round(i.pricePerSquareMeter.value) : undefined, place: i.location?.address?.city?.name }));
}
/** Plot listings in an OLX search page (window.__PRERENDERED_STATE__), with their map position in EPSG:2180. */
export function readOlx(html: string): (Listing & { at?: P })[] {
  const raw = html.match(/window\.__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/)?.[1];
  if (!raw) return [];
  type Ad = { title?: string; url?: string; price?: { regularPrice?: { value?: number } }; params?: { key: string; normalizedValue?: string }[]; location?: { cityName?: string }; map?: { lat?: number; lon?: number } };
  const ads = (JSON.parse(JSON.parse(raw) as string) as { listing?: { listing?: { ads?: Ad[] } } }).listing?.listing?.ads ?? [];
  return ads.filter(a => a.title && a.url?.startsWith('https://www.olx.pl/')).map(a => {
    const area = Number(a.params?.find(p => p.key === 'm')?.normalizedValue) || undefined, price = a.price?.regularPrice?.value;
    return { source: 'OLX' as const, title: a.title!.slice(0, 140), url: a.url!, price, area, perM2: price && area ? Math.round(price / area) : undefined, place: a.location?.cityName, ...(a.map?.lat && a.map.lon ? { at: projectPoint([a.map.lon, a.map.lat]) } : {}) };
  });
}

const overpass = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const capitals: Record<string, string> = { dolnośląskie: 'Wrocław', 'kujawsko-pomorskie': 'Bydgoszcz', lubelskie: 'Lublin', lubuskie: 'Zielona Góra', łódzkie: 'Łódź', małopolskie: 'Kraków', mazowieckie: 'Warszawa', opolskie: 'Opole', podkarpackie: 'Rzeszów', podlaskie: 'Białystok', pomorskie: 'Gdańsk', śląskie: 'Katowice', świętokrzyskie: 'Kielce', 'warmińsko-mazurskie': 'Olsztyn', wielkopolskie: 'Poznań', zachodniopomorskie: 'Szczecin' };
const browserHeaders = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'pl-PL,pl;q=0.9' };

const getter = (fetcher: typeof fetch) => async (url: string, init: RequestInit = {}, timeout = 20000) => { const r = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeout) }); if (!r.ok) throw new Error('HTTP ' + r.status); const body = await r.text(); if (body.length > 8_000_000) throw new Error('Too large'); return body; };
/** The full OpenStreetMap answer from Overpass, asked apart from the rest: Overpass often takes most of a minute, and the
 *  report should not wait for it (the main answer carries the vector-tile version meanwhile). */
export async function fetchOsm(input: { point: P; ring: P[] }, fetcher: typeof fetch = fetch): Promise<SiteInsights['osm']> {
  const { point, ring } = input, [lon, lat] = geographicPoint(point), get = getter(fetcher);
  const around = (r: number) => `(around:${r},${lat.toFixed(6)},${lon.toFixed(6)})`;
  // Two queries in parallel: the nearby one is quick; the wide railway search is slow on a busy server.
  const nearQuery = `[out:json][timeout:50];(way${around(250)}[highway];node${around(2500)}[highway=bus_stop];node${around(2500)}[public_transport=platform][bus=yes];way${around(1500)}[landuse=forest];way${around(1500)}[natural=wood];way${around(1500)}[waterway~"^(river|stream|canal)$"];way${around(1200)}[power~"^(line|minor_line)$"];nwr${around(3000)}[landuse~"^(industrial|landfill|quarry)$"];nwr${around(3000)}[man_made=wastewater_plant];nwr${around(1500)}[power~"^(substation|plant)$"];way${around(1500)}[highway~"^(motorway|trunk)$"];nwr${around(8000)}[aeroway=aerodrome];nwr${around(3000)}[amenity~"^(school|kindergarten|pharmacy|doctors|clinic)$"];nwr${around(3000)}[shop~"^(supermarket|convenience)$"];nwr${around(500)}[landuse=cemetery];nwr${around(500)}[amenity=grave_yard];nwr${around(2000)}["generator:source"=wind];nwr${around(2000)}[landuse=military];);out tags geom;way${around(200)}[building];out count;`;
  const wideQuery = `[out:json][timeout:50];node${around(15000)}[railway~"^(station|halt)$"];out;`;
  // ponytail: mirrors in turn within 45 s; a slow first mirror can use it all (race them if that keeps failing)
  const deadline = Date.now() + 45000;
  const ask = async (query: string) => {
    for (const url of overpass) {
      const left = deadline - Date.now();
      if (left < 3000) break;
      try { return (JSON.parse(await get(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'setback-planner/1.0' } }, left)) as { elements: OsmElement[] }).elements; }
      catch { /* next mirror */ }
    }
    throw new Error('Overpass unavailable');
  };
  const wideTask = ask(wideQuery).catch(() => [] as OsmElement[]);
  const [near, wide] = await Promise.all([ask(nearQuery), wideTask]);
  return { ...readOsm([...near, ...wide], ring), source: 'overpass' };
}

export async function fetchSiteInsights(input: { point: P; ring: P[]; area: number }, fetcher: typeof fetch = fetch, options: { rspo?: string } = {}): Promise<SiteInsights> {
  const { point, ring, area } = input, [lon, lat] = geographicPoint(point), [e, n] = point, get = getter(fetcher);
  // Vector tiles come from a CDN within a second or two: the fallback when Overpass is busy (3×3 z14 tiles, about 2 km around).
  const [tx, ty] = tileOf(lon, lat);
  const tilesTask = Promise.all([-1, 0, 1].flatMap(dx => [-1, 0, 1].map(async dy => {
    const r = await fetcher(`https://tiles.versatiles.org/tiles/osm/${TILE_ZOOM}/${tx + dx}/${ty + dy}`, { signal: AbortSignal.timeout(15000) });
    return { buffer: new Uint8Array(r.ok ? await r.arrayBuffer() : new ArrayBuffer(0)), x: tx + dx, y: ty + dy };
  }))).then(tiles => tileElements(tiles, point));
  const adminTask = get(`https://uldk.gugik.gov.pl/?request=GetParcelByXY&xy=${e.toFixed(2)},${n.toFixed(2)}&result=voivodeship,county,commune,region,teryt`).then(body => {
    const [voivodeship, county, commune, region, teryt] = (body.split('\n')[1] ?? '').trim().split('|');
    return region ? { voivodeship, county, commune, region, ...(teryt ? { teryt } : {}) } : undefined;
  });
  // RCN WFS takes the EPSG:2180 box in northing,easting order.
  const radius = 1500;
  // Each register layer is filtered on the server (kind and the last 4 years): a plain box fills the 1000-record cap with
  // flats and old deeds and misses most of what the report needs.
  const since = new Date(Date.now() - 4 * 365 * 864e5).toISOString().slice(0, 10);
  const rcn = (layer: string, ...equal: [string, string][]) => get(`https://mapy.geoportal.gov.pl/wss/service/rcn?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:${layer}&COUNT=1000&FILTER=${encodeURIComponent(`<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:And><fes:BBOX><fes:ValueReference>msGeometry</fes:ValueReference><gml:Envelope srsName="urn:ogc:def:crs:EPSG::2180"><gml:lowerCorner>${n - radius} ${e - radius}</gml:lowerCorner><gml:upperCorner>${n + radius} ${e + radius}</gml:upperCorner></gml:Envelope></fes:BBOX>${equal.map(([k, v]) => `<fes:PropertyIsEqualTo><fes:ValueReference>${k}</fes:ValueReference><fes:Literal>${v}</fes:Literal></fes:PropertyIsEqualTo>`).join('')}<fes:PropertyIsGreaterThanOrEqualTo><fes:ValueReference>DOK_DATA</fes:ValueReference><fes:Literal>${since}</fes:Literal></fes:PropertyIsGreaterThanOrEqualTo></fes:And></fes:Filter>`)}`, {}, 30000);
  const pricesTask = rcn('dzialki', ['NIER_RODZAJ', 'nieruchomoscGruntowaNiezabudowana'])
    .then(xml => priceSummary(readRcn(xml), area, radius));
  const pt = encodeURIComponent(JSON.stringify({ x: e, y: n, spatialReference: { wkid: 2180 } }));
  const identify = (service: string, layers: string) => get(`https://cbdgmapa.pgi.gov.pl/arcgis/rest/services/${service}/MapServer/identify?geometry=${pt}&geometryType=esriGeometryPoint&sr=2180&layers=all:${layers}&tolerance=1&mapExtent=${e - 200},${n - 200},${e + 200},${n + 200}&imageDisplay=400,400,96&returnGeometry=false&f=json`).then(readIdentify);
  const geologyTask = Promise.allSettled([identify('geoinz/pmgip300k', '4'), identify('kartografia/smgp50k', '5'), identify('hydrogeologia/gzwp', '0,1')]).then(([eng, geo, gzwp]) => {
    if ([eng, geo, gzwp].every(r => r.status === 'rejected')) return { status: 'error' as const };
    const a = eng.status === 'fulfilled' ? eng.value.get(4)?.[0] : undefined, g = geo.status === 'fulfilled' ? geo.value.get(5)?.[0] : undefined;
    const w = gzwp.status === 'fulfilled' ? [...gzwp.value.get(0) ?? [], ...gzwp.value.get(1) ?? []].sort((x, y) => Number(x['Powierzchnia [km2]']) - Number(y['Powierzchnia [km2]']))[0] : undefined;
    const t = (v?: string) => v?.trim() || undefined;
    const out = { conditions: t(a?.['Warunki budowlane']), area: t(a?.Obszar), mapYear: t(a?.Rok), unit: t(g?.Wydzielenia), genesis: t(g?.Geneza), age: t(g?.Stratygrafia), reservoir: w ? `${t(w['Nazwa GZWP'])} (GZWP ${t(w['Nr GZWP'])})` : undefined, reservoirDepth: Number(w?.['Głębokość średnia [m]']) || undefined };
    return { status: Object.values(out).some(v => v !== undefined) ? 'found' as const : 'none' as const, ...Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) };
  });
  const motionTask = get(`https://cbdgmapa.pgi.gov.pl/arcgis/rest/services/geozagrozenia/egms_2016_2020_pion_interpol/ImageServer/identify?geometry=${pt}&geometryType=esriGeometryPoint&returnGeometry=false&returnCatalogItems=false&f=json`)
    .then(body => { const v = Number((JSON.parse(body) as { value?: string }).value); return Number.isFinite(v) ? { status: 'found' as const, mmPerYear: v } : { status: 'none' as const }; });
  // GUGiK's POG services: the adopted plan wins over a draft; each answers a text/html page per point.
  const pogLayers = 'strefaPlanistyczna,obszarUzupelnieniaZabudowy,obszarZabSrodmiejskiej,obszarStandardowDostepnosciInfrastrukturySpolecznej';
  const pogAt = (service: string, layers: string) => get(`https://mapy.geoportal.gov.pl/wss/ext/${service}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=${layers}&QUERY_LAYERS=${layers}&STYLES=&SRS=EPSG:2180&BBOX=${e - 100},${n - 100},${e + 100},${n + 100}&WIDTH=101&HEIGHT=101&X=50&Y=50&INFO_FORMAT=text/html&FEATURE_COUNT=5`).then(readPog);
  const pogTask = Promise.allSettled([pogAt('PlanyOgolneGmin', pogLayers.replace(',obszarStandardowDostepnosciInfrastrukturySpolecznej', '')), pogAt('ProjektowanePlanyOgolneGmin', pogLayers)]).then(([adopted, draft]) => {
    if (adopted.status === 'fulfilled' && adopted.value.length) return { status: 'found' as const, adopted: true, zones: adopted.value };
    if (draft.status === 'fulfilled' && draft.value.length) return { status: 'found' as const, adopted: false, zones: draft.value };
    return { status: adopted.status === 'rejected' && draft.status === 'rejected' ? 'error' as const : 'none' as const, zones: [] };
  });
  // Asbestos: buildings around the query point, measured to the parcel and kept within 200 m. GeoServer caps the pixel
  // search radius, so a coarse image (about 10 m per pixel) with a 25 px buffer reaches 250 m.
  const asbestosTask = get(`https://esip.bazaazbestowa.gov.pl/geoserver/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=krajowy:budynki_z_azbestem&QUERY_LAYERS=krajowy:budynki_z_azbestem&STYLES=&SRS=EPSG:2180&BBOX=${e - 250},${n - 250},${e + 250},${n + 250}&WIDTH=51&HEIGHT=51&X=25&Y=25&BUFFER=25&INFO_FORMAT=application/json&FEATURE_COUNT=200`).then(body => {
    const ds = ((JSON.parse(body) as { features?: { geometry?: { type: string; coordinates: number[][][] | number[][][][] } }[] }).features ?? [])
      .map(f => { const g = f.geometry; const rings = g?.type === 'MultiPolygon' ? (g.coordinates as number[][][][]).flat() : (g?.coordinates as number[][][] | undefined) ?? []; return rings.length ? distanceToParcel(ring, rings.flat() as P[]) : undefined; })
      .filter((d): d is number => d !== undefined && d <= 200).sort((a, b) => a - b);
    return { status: ds.length ? 'found' as const : 'none' as const, count: ds.length, ...(ds.length ? { nearest: ds[0] } : {}), onParcel: ds[0] === 0 };
  });
  // State Forests stands (state-owned and private forests under a management plan) within 500 m.
  const forestTask = Promise.all([5, 6].map(layer => get(`https://mapserver.bdl.lasy.gov.pl/ArcGIS/rest/services/WMS_BDL/MapServer/${layer}/query?geometry=${e - 500},${n - 500},${e + 500},${n + 500}&geometryType=esriGeometryEnvelope&inSR=2180&outSR=2180&spatialRel=esriSpatialRelIntersects&outFields=species_cd_d&returnGeometry=true&resultRecordCount=200&f=json`)))
    .then(bodies => {
      const stands = bodies.flatMap(b => (JSON.parse(b) as { features?: { attributes: { species_cd_d?: string }; geometry?: { rings?: number[][][] } }[] }).features ?? [])
        .map(f => ({ d: f.geometry?.rings ? distanceToParcel(ring, f.geometry.rings.flat() as P[]) : Infinity, species: f.attributes.species_cd_d?.trim() || undefined })).sort((a, b) => a.d - b.d);
      return stands.length && Number.isFinite(stands[0].d) ? { status: 'found' as const, distance: Math.round(stands[0].d), ...(stands[0].species ? { species: stands[0].species } : {}) } : { status: 'none' as const };
    });
  // RSPO needs API credentials (user:password, HTTP Basic); without them OpenStreetMap stays the only school source.
  const schoolsTask = !options.rspo ? Promise.resolve({ status: 'off' as const, kindergartens: [], primary: [] }) : adminTask.then(async admin => {
    const county = admin?.teryt?.slice(0, 4);
    if (!county || !/^\d{4}$/.test(county)) throw new Error('No county code');
    const items: unknown[] = [];
    for (let page = 1; page <= 8; page++) {
      const body = JSON.parse(await get(`https://api.rspo.gov.pl/api/placowki/?powiat_kod_teryt=${county}&zlikwidowana=false&pageSize=500&page=${page}`, { headers: { Accept: 'application/json', Authorization: 'Basic ' + btoa(options.rspo!) } }, 15000)) as unknown;
      const batch = Array.isArray(body) ? body : ((body as Record<string, unknown>)['hydra:member'] as unknown[] | undefined) ?? [];
      items.push(...batch);
      if (batch.length < 500) break;
    }
    const found = readRspo(items, ring);
    return { status: found.kindergartens.length || found.primary.length ? 'found' as const : 'none' as const, ...found };
  });
  const homesTask = Promise.allSettled([rcn('budynki', ['BUD_RODZAJ', 'mieszkalny'], ['NIER_RODZAJ', 'nieruchomoscGruntowaZabudowana']), rcn('lokale', ['LOK_FUNKCJA', 'mieszkalna'])])
    .then(([houses, flats]) => ({ houses: houses.status === 'fulfilled' ? homeSummary(readRcnHomes(houses.value, 'houses'), 'houses') : { status: 'error' as const, count: 0, trend: [], sales: [] }, flats: flats.status === 'fulfilled' ? homeSummary(readRcnHomes(flats.value, 'flats'), 'flats') : { status: 'error' as const, count: 0, trend: [], sales: [] } }));
  // Listings on Otodom and OLX for one property kind: Otodom by the place's address path, OLX by place name within ~5 km
  // (OLX falls back to wider results, so ads with a map pin further than 10 km are dropped).
  const portals = async (otodomKind: string, olxKind: string, otodomPaths: string[], olxPlaces: string[], admin: NonNullable<SiteInsights['admin']>, villagePath?: string) => {
    const searched: string[] = [], items: Listing[] = [];
    // ponytail: portal slugs are guessed from the registry names (village, then commune); a miss just means no listings
    for (const path of otodomPaths) {
      const url = `https://www.otodom.pl/pl/wyniki/sprzedaz/${otodomKind}/${path}?limit=36`;
      // The village-level search lists ads in that village only.
      try { const found = readOtodom(await get(url, { headers: browserHeaders })).map(l => ({ ...l, place: l.place ?? (path === villagePath ? admin.region : undefined) })); searched.push(url); if (found.length) { items.push(...found); break; } } catch { /* blocked or no such place */ }
    }
    for (const place of olxPlaces) {
      const url = `https://www.olx.pl/nieruchomosci/${olxKind}/sprzedaz/${place}/?search%5Bdist%5D=5`;
      try {
        const found = readOlx(await get(url, { headers: browserHeaders }));
        searched.push(url);
        const near = found.map(({ at, ...l }) => ({ ...l, ...(at ? { distance: distanceToParcel(ring, [at]) } : {}) })).filter(l => l.distance === undefined || l.distance <= 10000);
        if (near.length) { items.push(...near); break; }
      } catch { /* blocked or no such place */ }
    }
    if (!searched.length) throw new Error('Portals unavailable');
    return { searched, items: items.filter((l, i) => items.findIndex(x => x.url === l.url) === i) };
  };
  const listingsTask = adminTask.then(async admin => {
    if (!admin) throw new Error('No admin names');
    const [v, c, g, r] = [admin.voivodeship, admin.county, admin.commune, admin.region].map(slug);
    const { searched, items: unique } = await portals('dzialka', 'dzialki', [`${v}/${c}/${g}/${r}`, `${v}/${c}/${g}`], [r, g], admin, `${v}/${c}/${g}/${r}`);
    const match = unique.find(l => l.area && Math.abs(l.area - area) / area < 0.03 && (l.distance === undefined ? !!l.place && slug(l.place) === r : l.distance < 1500));
    return { status: unique.length ? 'ok' as const : 'none' as const, searched, items: unique.slice(0, 20), ...(match ? { match } : {}) };
  });
  // Houses and flats for sale in the commune: asking prices give the present market next to the notarial prices.
  const homeListingsTask = adminTask.then(async admin => {
    if (!admin) throw new Error('No admin names');
    const [v, c, g, r] = [admin.voivodeship, admin.county, admin.commune, admin.region].map(slug);
    const [houses, flats] = await Promise.allSettled([portals('dom', 'domy', [`${v}/${c}/${g}`], [r, g], admin), portals('mieszkanie', 'mieszkania', [`${v}/${c}/${g}`], [r, g], admin)]);
    const sum = (x: typeof houses, kind: 'houses' | 'flats') => x.status === 'fulfilled' ? askingSummary(x.value.items, kind) : { status: 'error' as const, count: 0, items: [] };
    return { houses: sum(houses, 'houses'), flats: sum(flats, 'flats') };
  });
  // No Accept header: GIOŚ answers 406 to application/json (it serves JSON-LD); BDL gets format=json in the URL.
  const json = async (url: string, timeout = 20000) => JSON.parse(await get(url, { headers: { 'User-Agent': 'setback-planner/1.0' } }, timeout));
  const solarTask = json(`https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&peakpower=1&loss=14&optimalangles=1&outputformat=json`).then(readPvgis);
  const airTask = json('https://api.gios.gov.pl/pjp-api/v1/rest/station/findAll?size=500', 15000).then(async list => {
    const station = nearestStation(list['Lista stacji pomiarowych'] ?? [], point);
    if (!station) throw new Error('No station');
    return readAqIndex(await json(`https://api.gios.gov.pl/pjp-api/v1/rest/aqindex/getIndex/${station.id}`, 15000), station);
  });
  // The commune in GUS BDL: same name as in the registry, a whole commune (kinds 1–3), in the parcel's county when the name repeats.
  const statsTask = adminTask.then(async admin => {
    if (!admin) throw new Error('No admin names');
    const name = admin.commune.replace(/\s*\(.*\)$/, ''), base = 'https://bdl.stat.gov.pl/api/v1';
    const units = ((await json(`${base}/units/search?name=${encodeURIComponent(name)}&level=6&format=json&page-size=50`)).results ?? []).filter((u: { kind: string; name: string }) => /^[123]$/.test(u.kind) && slug(u.name) === slug(name)) as { id: string; name: string; parentId: string }[];
    let unit = units.length === 1 ? units[0] : undefined;
    for (const u of units.length > 1 ? units : []) { const parent = await json(`${base}/units/${u.parentId}?format=json`); if (slug(String(parent.name ?? '')) === slug(admin.county)) { unit = u; break; } }
    if (!unit) throw new Error('Commune not found in GUS');
    return readBdl(await json(`${base}/data/by-unit/${unit.id}?${Object.values(bdlVariables).map(v => 'var-id=' + v).join('&')}&format=json`), unit.name);
  });
  const addressTask = get(`https://services.gugik.gov.pl/uug/?request=GetAddressReverse&location=POINT(${e.toFixed(2)}%20${n.toFixed(2)})&srid=2180`, { headers: { 'User-Agent': 'setback-planner/1.0' } }, 10000).then(readAddress);
  // PRG WFS takes the EPSG:2180 box in northing,easting order; a 2 m box at the point asks which town holds it.
  const townTask = get(`https://mapy.geoportal.gov.pl/wss/service/PZGIK/PRG/WFS/AdministrativeBoundaries?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:A04_Granice_miast&COUNT=1&PROPERTYNAME=ms:JPT_NAZWA_&BBOX=${n - 1},${e - 1},${n + 1},${e + 1},urn:ogc:def:crs:EPSG::2180`).then(readTown);
  // ponytail: 3 full years of daily data keeps the request light (Open-Meteo weighs requests by days; 10 years hit 429 in testing)
  const lastYear = new Date().getFullYear() - 1;
  const climateTask = json(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=${lastYear - 2}-01-01&end_date=${lastYear}-12-31&daily=temperature_2m_min,precipitation_sum,snowfall_sum,wind_gusts_10m_max&timezone=Europe%2FWarsaw`).then(readClimate);
  // IMGW's hydro2 endpoint answers an empty body; hydro/ carries the same stations with warning and alarm levels.
  const riverTask = json('https://danepubliczne.imgw.pl/api/data/hydro/', 15000).then(list => readRiver(list, point));
  const [osm, admin, prices, listings, solar, air, stats, homes, pog, geology, motion, asbestos, forestStand, schools, homeListings, address, town, climate, river] = await Promise.allSettled([tilesTask, adminTask, pricesTask, listingsTask, solarTask, airTask, statsTask, homesTask, pogTask, geologyTask, motionTask, asbestosTask, forestTask, schoolsTask, homeListingsTask, addressTask, townTask, climateTask, riverTask]);
  // Drive times to the commune seat and the voivodeship capital, located with the GUGiK geocoder (stable, unlike Overpass).
  const names = admin.status === 'fulfilled' && admin.value ? [admin.value.commune.replace(/\s*\(.*\)$/, ''), capitals[admin.value.voivodeship]] : [];
  const places = (await Promise.all([...new Set(names.filter(Boolean))].map(async (name, i) => {
    try {
      // Place names repeat across Poland: take the match in the parcel's voivodeship (and commune, for the seat).
      const results = Object.values((JSON.parse(await get(`https://services.gugik.gov.pl/uug/?request=GetAddress&address=${encodeURIComponent(name)}&srid=2180`, { headers: { 'User-Agent': 'setback-planner/1.0' } }, 10000)) as { results?: Record<string, { city?: string; voivodeship?: string; commune?: string; x?: string; y?: string }> }).results ?? {});
      const a = admin.status === 'fulfilled' ? admin.value : undefined, same = results.filter(r => r.voivodeship === a?.voivodeship);
      const hit = (i === 0 ? same.find(r => r.commune === name) : undefined) ?? same[0];
      const at: P = [Number(hit?.x), Number(hit?.y)];
      return hit?.city && at.every(Number.isFinite) ? { name: hit.city, kind: i === 0 ? 'siedziba gminy' : 'miasto wojewódzkie', at, d: Math.hypot(at[0] - e, at[1] - n) } : null;
    } catch { return null; }
  }))).filter((p): p is NonNullable<typeof p> => !!p);
  const targets = places.filter(p => p.d > 1000);
  const drives = (await Promise.all(targets.map(async p => {
    try {
      const [tlon, tlat] = geographicPoint(p.at), body = JSON.parse(await get(`https://router.project-osrm.org/route/v1/driving/${lon.toFixed(5)},${lat.toFixed(5)};${tlon.toFixed(5)},${tlat.toFixed(5)}?overview=false`, { headers: { 'User-Agent': 'setback-planner/1.0' } }, 12000)) as { routes?: { distance: number; duration: number }[] };
      const route = body.routes?.[0];
      return route ? { name: p.name, kind: p.kind, distance: Math.round(p.d), km: Math.round(route.distance / 100) / 10, minutes: Math.round(route.duration / 60) } : null;
    } catch { return null; }
  }))).filter((d): d is NonNullable<typeof d> => !!d);
  return {
    retrievedAt: new Date().toISOString(),
    ...(admin.status === 'fulfilled' && admin.value ? { admin: admin.value } : {}),
    osm: osm.status === 'fulfilled' ? { ...readOsm(osm.value, ring), source: 'tiles' } : { status: 'error', powerLines: [], nuisance: [] },
    drives,
    prices: prices.status === 'fulfilled' ? prices.value : { status: 'error', radius, count: 0, sales: [] },
    listings: listings.status === 'fulfilled' ? listings.value : { status: 'error', searched: [], items: [] },
    ...(homes.status === 'fulfilled' ? { homes: homes.value } : {}),
    pog: pog.status === 'fulfilled' ? pog.value : { status: 'error', zones: [] },
    geology: geology.status === 'fulfilled' ? geology.value : { status: 'error' },
    motion: motion.status === 'fulfilled' ? motion.value : { status: 'error' },
    asbestos: asbestos.status === 'fulfilled' ? asbestos.value : { status: 'error', count: 0, onParcel: false },
    forestStand: forestStand.status === 'fulfilled' ? forestStand.value : { status: 'error' },
    schools: schools.status === 'fulfilled' ? schools.value : { status: 'error', kindergartens: [], primary: [] },
    homeListings: homeListings.status === 'fulfilled' ? homeListings.value : { houses: { status: 'error', count: 0, items: [] }, flats: { status: 'error', count: 0, items: [] } },
    ...(solar.status === 'fulfilled' ? { solar: solar.value } : {}),
    ...(air.status === 'fulfilled' ? { air: air.value } : {}),
    ...(stats.status === 'fulfilled' ? { stats: stats.value } : {}),
    address: address.status === 'fulfilled' ? address.value : { status: 'error' },
    town: town.status === 'fulfilled' ? town.value : { status: 'error' },
    river: river.status === 'fulfilled' ? river.value : { status: 'error' },
    ...(climate.status === 'fulfilled' ? { climate: climate.value } : {}),
  };
}

/** Validated body of an /api/site-insights request: a point and parcel ring in EPSG:2180 inside Poland. */
export function parseInsightsQuery(body: unknown) {
  const b = body as { point?: unknown; ring?: unknown; area?: unknown } | null;
  const ok = (p: unknown): p is P => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] > 140000 && p[0] < 900000 && p[1] > 100000 && p[1] < 800000;
  if (!b || !ok(b.point) || !Array.isArray(b.ring) || b.ring.length < 3 || b.ring.length > 400 || !b.ring.every(ok) || typeof b.area !== 'number' || !(b.area > 1 && b.area < 1e7)) throw new Error('Invalid parcel');
  const point = b.point, ring = b.ring as P[];
  if (Math.max(...ring.map(p => Math.hypot(p[0] - point[0], p[1] - point[1]))) > 3000) throw new Error('Invalid parcel');
  return { point, ring, area: b.area };
}
