// Parcel analysis for the printable report: a plain-language summary, risks, strengths, a detailed
// table per topic, land history, prices, listings and a checklist tailored to this parcel. Rule-based on the site data:
// every figure comes from a named source (registers, OpenStreetMap, PVGIS, GIOŚ, GUS, the law); nothing is estimated without one.
import type { Scene } from './scene.ts';
import { roadCategory, roadSetback, type Listing, type School, type Stat } from './site-insights.ts';
import { kwNumber, readRegister, registerSummary } from './land-register.ts';
import type { SiteData, NetworkId } from './site-data.ts';
import { siteSummary } from './site-data.ts';

type Lang = 'en' | 'pl';
export interface InsightContext { scene: Scene; site?: SiteData; lang: Lang; area: number; buildable: number; coverage: number; buildings: number; failing: number; houseName?: string; neighbours?: number }
interface Item { title: string; text: string; cost?: string }
const esc = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Soil classes in a cadastral land-use code such as "ŁVI, PsV" or "RIIIa": classes I–III need a conversion decision and fees. */
export function soilClasses(code: string) {
  const found = [...code.matchAll(/(R|Ł|Ps|Ls|Lz|S|Br|Wsr|N)-?(VI|V|IVa|IVb|IV|IIIa|IIIb|III|II|I)z?(?![a-zA-Z])/g)].map(x => ({ use: x[1], cls: x[2] }));
  const valuable = found.some(x => /^(I|II|III|IIIa|IIIb)$/.test(x.cls) && x.use !== 'N' && x.use !== 'Ls' && x.use !== 'Lz');
  return { classes: found.map(x => x.use + x.cls), valuable, forest: /(^|[\s,;])(Ls|Lz)/.test(code), built: /(^|[\s,;])(B|Ba|Bi|Bp|Bz)($|[\s,;])/.test(code) };
}
const zl = (n: number) => new Intl.NumberFormat('pl-PL').format(Math.round(n)) + ' zł';
const m = (n: number) => `${new Intl.NumberFormat('pl-PL').format(n)} m`;
const n0 = (n: number) => new Intl.NumberFormat('pl-PL').format(n);
const dec = (n: number, pl: boolean) => pl ? n.toFixed(1).replace('.', ',') : n.toFixed(1);
const networks = ['power', 'water', 'sewer', 'gas'] as const;

export function insightFacts(c: InsightContext) {
  const { site, scene } = c, pl = c.lang === 'pl', T = (en: string, plText: string) => pl ? plText : en;
  const ins = site?.insights, osm = ins?.osm, layers = site?.layers, dist = site?.networkDistances ?? {};
  const cad = layers?.cadastre.features[0]?.attrs ?? {}, use = Object.entries(cad).find(([k]) => /oznaczenie (konturu|użytku)/i.test(k))?.[1] ?? '';
  const soil = soilClasses(use), terrain = scene.terrain, zs = terrain?.samples.map(s => s.z) ?? [];
  const found = (id: keyof SiteData['layers']) => layers?.[id]?.status === 'found';
  const planned = layers ? (found('planning') || (layers.planning.status === 'none' && (layers.planning.image?.length ?? 0) > 4000)) : undefined;
  const claims = site?.planRules?.extraction?.claims ?? [];
  const maxCover = claims.map(cl => /powierzchni\w* zabudow|wskaźnik\w* zabudow/i.test(cl.parameter) ? Number(cl.value.match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1].replace(',', '.')) : NaN).find(Number.isFinite);
  // Counties that do not publish GESUT answer with empty images: no network anywhere is then "no data", not "no network".
  const published = !!layers && layers.utilities.status !== 'unavailable' && (layers.utilities.status === 'found' || Object.values(dist).some(v => typeof v === 'number'));
  const nets: Record<NetworkId, string> = { water: T('Water main', 'Wodociąg'), sewer: T('Sewer', 'Kanalizacja'), gas: T('Gas', 'Gaz'), power: T('Power', 'Prąd') };
  const netState = (id: NetworkId) => { const d = dist[id]; return d === undefined || !published ? 'unknown' : d === null ? 'absent' : d <= 15 ? 'at' : d <= 60 ? 'near' : 'far'; };
  const netText = (id: NetworkId) => { const d = dist[id], s = netState(id); return s === 'unknown' ? T('no data – check the county utility map', 'brak danych – sprawdź mapę uzbrojenia w starostwie') : s === 'absent' ? T('none within ~300 m', 'brak w promieniu ok. 300 m') : s === 'at' ? T(`at the parcel (${d} m)`, `przy działce (${d} m)`) : T(`about ${d} m away`, `ok. ${d} m od działki`); };
  const risks: Item[] = [], strengths: Item[] = [], checks: string[] = [];

  // Project fit first: this is what the showroom visitor asks.
  if (c.buildings && c.failing) risks.push({ title: T('The design breaks the setbacks', 'Projekt narusza odległości od granic'), text: T(`${c.failing} building(s) stand closer to the boundary than their setback. Move or mirror the design, or pick a narrower variant.`, `Budynki bliżej granicy niż wymagana odległość: ${c.failing}. Przesuń lub odbij projekt albo wybierz węższy wariant.`) });
  else if (c.buildings) strengths.push({ title: T('The design fits the parcel', 'Projekt mieści się na działce'), text: T(`${c.houseName ?? 'The house'} keeps every setback; ${dec(c.coverage, pl)}% of the parcel is built over.`, `${c.houseName ?? 'Dom'} zachowuje wszystkie odległości od granic; zabudowa zajmuje ${dec(c.coverage, pl)}% działki.`) });
  if (maxCover !== undefined && c.buildings) (c.coverage > maxCover ? risks : strengths).push({ title: T(`Plan limit: ${maxCover}% built-over area`, `Limit planu: ${maxCover}% powierzchni zabudowy`), text: c.coverage > maxCover ? T(`The design covers ${dec(c.coverage, pl)}% – above the plan's limit.`, `Projekt zajmuje ${dec(c.coverage, pl)}% – więcej niż dopuszcza plan.`) : T(`The design covers ${dec(c.coverage, pl)}%, within the limit.`, `Projekt zajmuje ${dec(c.coverage, pl)}%, w granicach limitu.`) });
  if (planned === true) { strengths.push({ title: T('Local plan in force', 'Obowiązuje plan miejscowy'), text: siteSummary('planning', layers!.planning) }); checks.push(T('Extract and drawing of the local plan (wypis i wyrys): confirm the zone symbol and building parameters.', 'Wypis i wyrys z planu miejscowego – potwierdzenie symbolu terenu i parametrów zabudowy.')); }
  else if (planned === false) { risks.push({ title: T('No local plan at the parcel', 'Brak planu miejscowego'), text: T('A house needs a zoning decision (WZ) first: the statutory deadline is 1 month, 2 for complex cases (Code of Administrative Procedure, art. 35), with parameters taken from the neighbouring buildings.', 'Dom wymaga najpierw decyzji o warunkach zabudowy (WZ): ustawowy termin to 1 miesiąc, 2 w sprawach szczególnie skomplikowanych (art. 35 KPA), parametry wynikają z sąsiedniej zabudowy.'), cost: T('stamp duty 598 zł (Stamp Duty Act)', 'opłata skarbowa 598 zł (ustawa o opłacie skarbowej)') }); checks.push(T('Apply for a zoning decision (WZ) or check the municipality’s general plan.', 'Wniosek o decyzję o warunkach zabudowy (WZ) lub sprawdzenie planu ogólnego gminy.')); }

  // Utilities
  if (netState('water') === 'absent') risks.push({ title: T('No water main nearby', 'Brak wodociągu'), text: T('A drilled well is needed; ask a local well driller about the depth of water.', 'Potrzebna studnia głębinowa; o głębokość wody zapytaj lokalną firmę studniarską.') });
  if (netState('sewer') === 'absent') risks.push({ title: T('No sewer nearby', 'Brak kanalizacji'), text: T('A septic tank or a household treatment plant is needed.', 'Potrzebne szambo albo przydomowa oczyszczalnia ścieków.') });
  if (netState('gas') === 'absent') risks.push({ title: T('No gas network', 'Brak gazu'), text: T('Plan a heat pump or another heat source.', 'Zaplanuj pompę ciepła lub inne źródło ogrzewania.') });
  if (netState('power') === 'absent' || netState('power') === 'far') risks.push({ title: T('Power network far from the parcel', 'Prąd daleko od działki'), text: T('The grid operator may need to extend the network before connecting the house.', 'Operator może wymagać rozbudowy sieci przed przyłączeniem domu.') });
  for (const id of ['water', 'sewer'] as const) if (netState(id) === 'near' || netState(id) === 'far') risks.push({ title: T(`${nets[id]}: long connection`, `${nets[id]}: długie przyłącze`), text: T(`The network is about ${dist[id]} m from the parcel.`, `Sieć jest ok. ${dist[id]} m od działki.`) });
  const at = networks.filter(id => netState(id) === 'at');
  if (at.length) strengths.push({ title: T(`${at.length} of 4 networks at the parcel`, `${at.length} z 4 sieci przy działce`), text: at.map(id => nets[id]).join(', ') });
  checks.push(T('Connection conditions from the power, water and gas operators.', 'Warunki przyłączenia od operatorów sieci (energia, woda, gaz).'));

  // Access
  const road = osm?.road;
  if (osm?.status === 'ok') {
    if (!road || road.distance > 25) risks.push({ title: T('Access to a public road to verify', 'Dostęp do drogi publicznej do weryfikacji'), text: road ? T(`The nearest mapped road is ${road.distance} m away. Without legal access there is no building permit – check the cadastral map (use “dr”) or set up an easement.`, `Najbliższa droga na mapie jest ${road.distance} m od działki. Bez prawnie zapewnionego dojazdu nie będzie pozwolenia na budowę – sprawdź mapę ewidencyjną (użytek „dr”) albo ustanów służebność drogi.`) : T('No mapped road within 250 m.', 'Brak drogi na mapie w promieniu 250 m.') });
    else if (road.detail === 'nieutwardzona') risks.push({ title: T('Unpaved access road', 'Nieutwardzona droga dojazdowa'), text: T(`${road.name ?? 'The road'} is unpaved: harder access after rain and for construction lorries.`, `${road.name ?? 'Droga'} jest nieutwardzona – po deszczu i dla ciężkiego sprzętu dojazd bywa trudny.`) });
    else strengths.push({ title: T('Road at the parcel', 'Droga przy działce'), text: `${road.name ? road.name + ' – ' : ''}${road.kind}${road.detail ? ', ' + road.detail : ''}` });
  }
  const category = roadCategory(road?.ref);
  if (road && category) { const [built, open] = roadSetback[category]; checks.push(T(`${road.name ?? road.ref} is a ${category} road (${road.ref}): the house must stand at least ${built} m from the carriageway edge in a built-up area, ${open} m elsewhere (art. 43 of the Public Roads Act); the road authority may allow less in justified cases.`, `${road.name ?? road.ref} to droga ${category} (${road.ref}): budynek co najmniej ${built} m od zewnętrznej krawędzi jezdni w terenie zabudowy, ${open} m poza nim (art. 43 ustawy o drogach publicznych); zarządca drogi może w uzasadnionych przypadkach zgodzić się na mniej.`)); }
  const pop = ins?.stats?.population ?? [], first = pop[0], last = pop[pop.length - 1];
  if (first && last && first !== last) { const change = (last.val - first.val) / first.val * 100, txt = `GUS: ${n0(first.val)} (${first.year}) → ${n0(last.val)} (${last.year})`;
    if (change > 0) strengths.push({ title: T(`The commune is growing: +${dec(change, pl)}% residents since ${first.year}`, `Gmina rośnie: +${dec(change, pl)}% mieszkańców od ${first.year}`), text: txt });
    else if (change < -1) risks.push({ title: T(`The commune is shrinking: ${dec(change, pl)}% residents since ${first.year}`, `Gmina się wyludnia: ${dec(change, pl)}% mieszkańców od ${first.year}`), text: txt }); }
  checks.push(T('Cadastral map and land register extract: is the access road a municipal road parcel (“dr”)?', 'Mapa ewidencyjna i wypis z rejestru gruntów: czy droga dojazdowa to działka drogowa gminy („dr”).'));

  // Ground, water, nature
  const town = ins?.town;
  if (soil.valuable && town?.status === 'found') strengths.push({ title: T(`Farmland within the limits of ${town.name}`, `Grunt rolny w granicach miasta ${town.name}`), text: T('Agricultural land inside town limits needs no decision excluding it from farming (Farmland Protection Act, art. 5b).', 'Grunty rolne w granicach administracyjnych miast nie wymagają decyzji o wyłączeniu z produkcji rolnej (art. 5b ustawy o ochronie gruntów rolnych i leśnych).') });
  else if (soil.valuable) { risks.push({ title: T('Valuable farmland (class I–III)', 'Grunt rolny klas I–III'), text: T('Outside city limits building needs a decision excluding the land from farming, a one-off fee and annual charges.', 'Poza granicami miast budowa wymaga decyzji o wyłączeniu z produkcji rolnej, opłaty jednorazowej i opłat rocznych.') }); checks.push(T('Application to exclude the land from agricultural production.', 'Wniosek o wyłączenie gruntu z produkcji rolnej.')); }
  else if (soil.classes.length) strengths.push({ title: T(`Soil ${soil.classes.join(', ')}`, `Grunt ${soil.classes.join(', ')}`), text: T('Classes IV–VI: no farmland conversion fees for a house.', 'Klasy IV–VI: bez opłat za wyłączenie z produkcji rolnej pod dom.') });
  if (soil.forest) risks.push({ title: T('Forest land in the cadastre', 'Grunt leśny w ewidencji'), text: T('It must be excluded from forest production first; the State Forests may have a right of first refusal.', 'Wymaga wyłączenia z produkcji leśnej; Lasy Państwowe mogą mieć prawo pierwokupu.') });
  const rv = ins?.river;
  if (rv?.status === 'found' && rv.level !== undefined && rv.warning !== undefined && rv.level >= rv.warning) risks.push({ title: T(`River above its warning level at ${rv.station}`, `Rzeka powyżej stanu ostrzegawczego: ${rv.station}`), text: T(`${rv.river ?? ''} ${rv.level} cm (warning ${rv.warning} cm${rv.alarm !== undefined ? `, alarm ${rv.alarm} cm` : ''}), gauge ${dec(rv.distance! / 1000, pl)} km from the parcel (IMGW-PIB, ${rv.at ?? ''}).`, `${rv.river ?? ''} ${rv.level} cm (ostrzegawczy ${rv.warning} cm${rv.alarm !== undefined ? `, alarmowy ${rv.alarm} cm` : ''}), wodowskaz ${dec(rv.distance! / 1000, pl)} km od działki (IMGW-PIB, ${rv.at ?? ''}).`) });
  if (found('flood')) risks.push({ title: T('Flood hazard zone', 'Strefa zagrożenia powodziowego'), text: siteSummary('flood', layers!.flood) });
  if (found('groundwater')) risks.push({ title: T('Risk of groundwater flooding', 'Ryzyko podtopień'), text: T('A basement may be impractical.', 'Podpiwniczenie może być nieopłacalne.') });
  if (found('groundwater') || (terrain && terrain.slopePercent >= 5)) checks.push(T('Geotechnical survey of the ground and water table.', 'Badania geotechniczne gruntu i poziomu wód gruntowych.'));
  if (found('landslides')) risks.push({ title: T('Landslide area', 'Teren osuwiskowy'), text: siteSummary('landslides', layers!.landslides) });
  if (found('mining')) risks.push({ title: T('Mining area or deposit', 'Teren górniczy lub złoże'), text: siteSummary('mining', layers!.mining) });
  if (found('environment')) risks.push({ title: T('Nature protection area', 'Forma ochrony przyrody'), text: siteSummary('environment', layers!.environment) });
  if (found('heritage')) { risks.push({ title: T('Registered monument', 'Zabytek w rejestrze'), text: T('Works need the heritage officer’s permit.', 'Prace wymagają pozwolenia konserwatora zabytków.') }); checks.push(T('Guidelines from the voivodeship heritage officer.', 'Wytyczne wojewódzkiego konserwatora zabytków.')); }
  if (layers && !found('flood') && !found('groundwater') && !found('landslides')) strengths.push({ title: T('Outside flood, groundwater and landslide areas', 'Poza strefami powodzi, podtopień i osuwisk'), text: T('At the parcel point on the official maps.', 'W punkcie działki na mapach urzędowych.') });
  if (terrain && zs.length) (terrain.slopePercent >= 5 ? risks : strengths).push({ title: T(`${terrain.slopePercent >= 5 ? 'Sloping' : 'Flat'} terrain (${dec(terrain.slopePercent, pl)}%)`, `${terrain.slopePercent >= 5 ? 'Teren ze spadkiem' : 'Płaski teren'} (${dec(terrain.slopePercent, pl)}%)`), text: `${dec(Math.min(...zs), pl)}–${dec(Math.max(...zs), pl)} m n.p.m.` });
  if (osm?.forest && osm.forest.distance < 12) risks.push({ title: T(`Forest ${osm.forest.distance} m from the parcel`, `Las ${osm.forest.distance} m od działki`), text: T('Check the fire-safety distance of the house from the forest edge (§ 271 WT, 12 m).', 'Sprawdź wymaganą odległość domu od granicy lasu (§ 271 WT, 12 m).') });
  const fs = ins?.forestStand;
  if (fs?.status === 'found' && fs.distance! < 12 && !(osm?.forest && osm.forest.distance < 12)) risks.push({ title: T(`Forest ${fs.distance} m from the parcel (State Forests)`, `Las ${fs.distance} m od działki (Lasy Państwowe)`), text: T('Check the fire-safety distance of the house from the forest edge (§ 271 WT, 12 m).', 'Sprawdź wymaganą odległość domu od granicy lasu (§ 271 WT, 12 m).') });
  const motion = ins?.motion;
  if (motion?.status === 'found' && motion.mmPerYear! <= -5) risks.push({ title: T(`Ground subsiding ${-motion.mmPerYear!} mm a year`, `Teren osiada ${-motion.mmPerYear!} mm/rok`), text: T('Satellite measurement 2016–2020 (EGMS, Copernicus). Ask a geotechnical engineer about foundations.', 'Pomiar satelitarny 2016–2020 (EGMS, Copernicus). Zapytaj geotechnika o posadowienie.') });
  else if (motion?.status === 'found' && Math.abs(motion.mmPerYear!) <= 2) strengths.push({ title: T('Stable ground', 'Stabilny grunt'), text: T(`Vertical movement ${motion.mmPerYear} mm a year (EGMS, 2016–2020).`, `Ruch pionowy ${motion.mmPerYear} mm/rok (EGMS, 2016–2020).`) });
  const geo = ins?.geology;
  if (geo?.conditions && /niekorzystn|złe|trudn/i.test(geo.conditions)) { risks.push({ title: T('Difficult ground conditions on the geological map', 'Trudne warunki budowlane na mapie geologicznej'), text: geo.conditions }); checks.push(T('Geotechnical survey before choosing the foundations.', 'Badania geotechniczne przed wyborem posadowienia.')); }
  const asb = ins?.asbestos;
  if (asb?.onParcel) risks.push({ title: T('Asbestos on the parcel', 'Azbest na działce'), text: T('The national asbestos database lists a building with asbestos products here: removal needs a licensed company.', 'Baza azbestowa wskazuje tu budynek z wyrobami azbestowymi: usunięcie wymaga firmy z uprawnieniami.') });
  else if (asb?.status === 'found') checks.push(T(`Asbestos database: ${asb.count} building(s) with asbestos within 200 m, nearest ${asb.nearest} m.`, `Baza azbestowa: ${asb.count} bud. z azbestem w promieniu 200 m, najbliższy ${asb.nearest} m.`));
  for (const z of osm?.zones ?? []) {
    if (z.kind === 'cmentarz' && z.distance <= 150) risks.push({ title: T(`Cemetery ${z.distance} m from the parcel`, `Cmentarz ${z.distance} m od działki`), text: T('Houses must keep 50–150 m from a cemetery (50 m only where there is a water main); check with the commune.', 'Dom musi stać 50–150 m od cmentarza (50 m tylko przy sieci wodociągowej); potwierdź w gminie.') });
    if (z.kind === 'turbina wiatrowa' && z.distance <= 700) risks.push({ title: T(`Wind turbine ${z.distance} m away`, `Turbina wiatrowa ${z.distance} m od działki`), text: T('The wind-farm distance rules may limit new houses nearby; check the local plan.', 'Przepisy odległościowe dla wiatraków mogą ograniczać nowe domy w pobliżu; sprawdź plan miejscowy.') });
    if (z.kind === 'teren wojskowy' && z.distance <= 500) risks.push({ title: T(`Military area ${z.distance} m away`, `Teren wojskowy ${z.distance} m od działki`), text: T('A closed area may have its own protection zone; ask the commune.', 'Teren zamknięty może mieć strefę ochronną; zapytaj w gminie.') });
  }
  const pog = ins?.pog;
  if (pog?.status === 'found') { const zone = pog.zones.find(z => /strefa/i.test(z.layer)); checks.push(T(`General plan of the commune (${pog.adopted ? 'adopted' : 'draft'}): ${zone?.title ?? pog.zones[0].title}. Its limits apply to new local plans and zoning decisions.`, `Plan ogólny gminy (${pog.adopted ? 'uchwalony' : 'projekt'}): ${zone?.title ?? pog.zones[0].title}. Jego ustalenia obowiązują nowe plany miejscowe i decyzje WZ.`)); }
  else if (pog?.status === 'none') checks.push(T('The national register has no general plan (POG) of this commune at the parcel yet: ask the commune about its progress.', 'Krajowy rejestr nie ma jeszcze planu ogólnego (POG) gminy w punkcie działki: zapytaj w gminie o stan prac.'));
  for (const p of osm?.powerLines ?? []) if ((p.kind === 'linia WN' && p.distance < 60) || (p.kind === 'linia SN' && p.distance < 15)) risks.push({ title: `${p.kind} ${p.distance} m ${T('away', 'od działki')}`, text: T('The protection strip under the line may limit where the house can stand.', 'Pas technologiczny linii może ograniczyć miejsce na dom.') });
  const nuisance = (osm?.nuisance ?? []).filter(x => x.distance < 1000);
  for (const x of nuisance) risks.push({ title: `${x.kind} ${x.distance} m ${T('away', 'od działki')}`, text: x.name ?? '' });
  if (osm?.status === 'ok' && osm.source !== 'tiles' && !nuisance.length) strengths.push({ title: T('Quiet surroundings', 'Spokojne otoczenie'), text: T('No industrial sites, landfills, motorways or airports mapped within 1 km.', 'Brak zakładów, składowisk, dróg szybkiego ruchu i lotnisk w promieniu 1 km.') });
  const drive = ins?.drives[0];
  if (drive) strengths.push({ title: T(`${drive.minutes} min to ${drive.name}`, `${drive.minutes} min do: ${drive.name}`), text: `${dec(drive.km, pl)} km ${T('by car', 'samochodem')}` });
  // Land register sections pasted by the user from the court's EKW browser: entries named in them, nothing inferred beyond.
  const lr = scene.parcel?.landRegister, reg = lr && (lr.section3?.trim() || lr.section4?.trim()) ? readRegister(lr.section3, lr.section4) : undefined;
  if (reg) {
    for (const b of reg.burdens) risks.push({ title: T(`Land register: ${b}`, `Księga wieczysta: ${b}`), text: T('An entry in section III: read it in full and ask the notary what it means for building and access.', 'Wpis w dziale III: przeczytaj go w całości i zapytaj notariusza, co oznacza dla budowy i dojazdu.') });
    if (reg.mortgage) risks.push({ title: T('Mortgage in the land register', 'Hipoteka w księdze wieczystej'), text: (reg.mortgages.length ? reg.mortgages.join(', ') + '. ' : '') + T('A mortgage stays on the property after a sale (art. 65 of the Land Register and Mortgage Act): agree its repayment and deletion in the contract.', 'Hipoteka obciąża nieruchomość także po sprzedaży (art. 65 ustawy o księgach wieczystych i hipotece): ustal w umowie jej spłatę i wykreślenie.') });
    if (reg.section3Empty) strengths.push({ title: T('Land register section III: no entries', 'Księga wieczysta, dział III: brak wpisów'), text: T('No easements, claims or restrictions in the pasted text.', 'W wklejonej treści brak służebności, roszczeń i ograniczeń.') });
    if (reg.section4Empty) strengths.push({ title: T('Land register section IV: no mortgage', 'Księga wieczysta, dział IV: bez hipoteki'), text: '' });
    checks.push(T('Land register: check the entries again on the day of signing – the report shows them as pasted.', 'Księga wieczysta: sprawdź wpisy ponownie w dniu podpisania umowy – raport pokazuje stan z chwili wklejenia.'));
  } else checks.push(T('Land and mortgage register (księga wieczysta): encumbrances, easements, mortgages – paste sections III and IV in the Parcel tab to include them here.', 'Księga wieczysta – obciążenia, służebności, hipoteki; wklej dział III i IV w zakładce Działka, a trafią do raportu.'));
  checks.push(T('Map for design purposes from a surveyor (needed for the building permit).', 'Mapa do celów projektowych od geodety (potrzebna do pozwolenia na budowę).'));
  return { risks, strengths, checks, soil, use, planned, netText, nets, osm, ins, zs, category, lr, reg };
}
export type InsightFacts = ReturnType<typeof insightFacts>;

/** Summary in a sales advisor's words: what fits, what is there, what to check. No buy/don't-buy rating. */
export function summaryWriteUp(c: InsightContext, f: InsightFacts) {
  const pl = c.lang === 'pl', T = (en: string, plText: string) => pl ? plText : en, a = f.ins?.admin, id = c.scene.parcel?.identifier;
  const n = (v: number) => new Intl.NumberFormat(pl ? 'pl-PL' : 'en-GB').format(Math.round(v)), where = a ? `${a.region} (gm. ${a.commune}, ${a.county})` : '';
  const parts = [
    T(`Parcel ${id ?? ''}${where ? ' in ' + where : ''} has ${n(c.area)} m². Keeping 4 m from the boundaries leaves ${n(c.buildable)} m² for the house.`, `Działka ${id ?? ''}${where ? ', ' + where + ',' : ''} ma ${n(c.area)} m². Po zachowaniu 4 m od granic na dom zostaje ${n(c.buildable)} m².`),
    c.buildings ? (c.failing ? T(`The chosen design does not fit yet: ${c.failing} building(s) break the setbacks.`, `Wybrany projekt jeszcze się nie mieści: budynki naruszające odległości od granic: ${c.failing}.`) : T(`${c.houseName ?? 'The chosen design'} fits and covers ${dec(c.coverage, pl)}% of the parcel.`, `${c.houseName ?? 'Wybrany projekt'} mieści się na działce i zajmuje ${dec(c.coverage, pl)}% jej powierzchni.`)) : T('No design is placed on the parcel yet.', 'Na działce nie ustawiono jeszcze projektu.'),
    f.planned === true ? T('A local plan applies: the house is designed from it, without a zoning decision.', 'Obowiązuje plan miejscowy: dom projektuje się na jego podstawie, bez decyzji o warunkach zabudowy.') : f.planned === false ? T('There is no local plan at the parcel, so a zoning decision (WZ) comes first.', 'Dla działki nie ma planu miejscowego, więc najpierw potrzebna jest decyzja o warunkach zabudowy.') : '',
    !c.site ? '' : networks.every(id => f.netText(id) === f.netText('power')) ? `${T('Utilities', 'Media')}: ${f.netText('power')}.` : `${T('Utilities', 'Media')}: ${networks.map(id => `${f.nets[id].toLowerCase()} – ${f.netText(id)}`).join('; ')}.`,
    f.osm?.road ? `${T('Access', 'Dojazd')}: ${f.osm.road.name ? f.osm.road.name + ', ' : ''}${f.osm.road.kind}, ${f.osm.road.distance} m${f.osm.road.detail ? ', ' + f.osm.road.detail : ''}.` : '',
    f.ins?.prices.status === 'ok' ? T(`Comparable land nearby sold for a median ${f.ins.prices.median} zł/m², about ${zl(f.ins.prices.estimate!)} for this parcel.`, `Porównywalne grunty w okolicy sprzedawano po medianie ${f.ins.prices.median} zł/m², co dla tej działki daje ok. ${zl(f.ins.prices.estimate!)}.`) : '',
    f.risks.length ? T(`To settle before signing: ${f.risks.slice(0, 4).map(r => r.title.toLowerCase()).join('; ')}.`, `Do wyjaśnienia przed decyzją: ${f.risks.slice(0, 4).map(r => r.title.toLowerCase()).join('; ')}.`) : c.site ? T('The registers show no issues at the parcel.', 'Rejestry nie pokazują problemów w punkcie działki.') : '',
  ].filter(Boolean);
  return `<section class="summary"><h2>${T('Summary', 'Podsumowanie')}</h2><p>${esc(parts.join(' '))}</p></section>`;
}

const dataImage = (src?: string) => src && src.length < 4e6 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : '';
const fmtDate = (iso: string) => iso.split('-').reverse().join('.');
/** One row of tiles near the top: where prices, residents, businesses and public investment are heading, each linking
 *  to its full section. Only years with at least 3 sales count for prices; investment compares 3-year averages. */
export function trendSummary(c: InsightContext, f: InsightFacts) {
  const pl = c.lang === 'pl', T = (en: string, plText: string) => pl ? plText : en, ins = f.ins, st = ins?.stats;
  if (!ins) return '';
  const n = (v: number) => new Intl.NumberFormat(pl ? 'pl-PL' : 'en-GB').format(Math.round(v)), zl = (v: number) => `${n(v)} zł`;
  const pct = (a: number, b: number) => (b / a - 1) * 100;
  type Tile = { label: string; value: string; change?: number; span?: string; href: string };
  const tiles: Tile[] = [];
  // The same price as in "Prices nearby"; the change is the yearly median from the first to the last year with 3+ sales.
  const prices = (label: string, d: { status: string; median?: number; trend?: { year: number; count: number; median: number }[] } | undefined, unit: (v: number) => string, href: string) => {
    if (d?.status !== 'ok' || d.median === undefined) return;
    const solid = (d.trend ?? []).filter(y => y.count >= 3), a = solid[0], b = solid[solid.length - 1];
    tiles.push({ label, value: unit(d.median), ...(a && b && a !== b ? { change: pct(a.median, b.median), span: `${a.year}–${b.year}` } : {}), href });
  };
  prices(T('Land price', 'Cena gruntu'), ins.prices, v => `${n(v)} zł/m²`, '#t-land');
  prices(T('House price', 'Cena domu'), ins.homes?.houses, zl, '#t-houses');
  prices(T('Flat price', 'Cena mieszkania'), ins.homes?.flats, v => `${n(v)} zł/m²`, '#t-flats');
  const series = (label: string, xs: { year: string; val: number }[] | undefined, unit: (v: number) => string) => {
    const a = xs?.[0], b = xs?.[xs.length - 1];
    if (a && b && a !== b) tiles.push({ label, value: unit(b.val), change: pct(a.val, b.val), span: `${a.year}–${b.year}`, href: '#t-commune' });
  };
  series(T('Residents', 'Mieszkańcy'), st?.population, n);
  series(T('Businesses per 10,000 residents', 'Firmy na 10 tys. mieszkańców'), st?.businesses, n);
  const inv = st?.investment ?? [];
  if (inv.length >= 6) {
    const avg = (xs: { val: number }[]) => xs.reduce((s, x) => s + x.val, 0) / xs.length, early = inv.slice(0, 3), late = inv.slice(-3);
    tiles.push({ label: T('Commune investment per resident (3-year average)', 'Inwestycje gminy na mieszkańca (średnia z 3 lat)'), value: zl(avg(late)), change: pct(avg(early), avg(late)), span: `${early[0].year}–${early[2].year} → ${late[0].year}–${late[2].year}`, href: '#t-commune' });
  }
  if (!tiles.length) return '';
  const arrow = (v?: number) => v === undefined ? '' : Math.abs(v) < 1 ? '→' : v > 0 ? '↑' : '↓';
  return `<section class="trends-at-a-glance"><h2>${T('The area at a glance', 'Okolica w skrócie')}</h2><div class="glance">${tiles.map(t => `<a class="glance-tile" href="${t.href}"><small>${esc(t.label)}</small><b>${esc(t.value)}</b><em>${t.change !== undefined ? `${arrow(t.change)} ${t.change >= 0 ? '+' : ''}${esc(new Intl.NumberFormat(pl ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 1 }).format(t.change))}% · ` : ''}${esc(t.span ?? '')}</em></a>`).join('')}</div><p><small>${T('Prices are today\'s medians from notarial deeds (this year\'s sales, or the 10 latest), as in Prices nearby; their change compares yearly medians. Commune figures from GUS. Click a tile for details.', 'Ceny to dzisiejsze mediany z aktów notarialnych (transakcje z bieżącego roku albo 10 ostatnich), jak w części Ceny w okolicy; zmiana porównuje mediany roczne. Dane gminy z GUS. Kliknij kafelek, aby zobaczyć szczegóły.')}</small></p></section>`;
}

/** Risks, strengths, detailed analysis, land history, prices, listings and checklist. */
/** The report's insight parts, placed by projectReport in reading order: review (risks and strengths), the parcel's own
 *  ground, utilities and land register, the general plan card (joins the registry maps), surroundings, the market and the
 *  commune, and the checklist. */
export function insightParts(c: InsightContext, f: InsightFacts) {
  const pl = c.lang === 'pl', T = (en: string, plText: string) => pl ? plText : en, site = c.site, osm = f.osm, ins = f.ins;
  const list = (items: Item[], cls: string) => items.length ? `<ol class="${cls}">${items.map(i => `<li><b>${esc(i.title.charAt(0).toUpperCase() + i.title.slice(1))}</b>${i.cost ? ` <span class="cost">${esc(i.cost)}</span>` : ''}${i.text ? `<br><small>${esc(i.text)}</small>` : ''}</li>`).join('')}</ol>` : `<p>${T('None found.', 'Nic nie znaleziono.')}</p>`;
  const rows = (pairs: [string, string | undefined][]) => `<table>${pairs.filter(([, v]) => v).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
  // Compass direction from the parcel, in words: "240 m na północ" / "240 m north".
  const where = (x: { distance: number; bearing?: number }) => {
    if (x.bearing === undefined) return x.distance ? m(x.distance) : T('at the parcel', 'przy działce');
    const i = Math.round(x.bearing / 45) % 8;
    return `${m(x.distance)} ${T(['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][i], 'na ' + ['północ', 'północny wschód', 'wschód', 'południowy wschód', 'południe', 'południowy zachód', 'zachód', 'północny zachód'][i])}`;
  };
  const unnamed = T('unnamed in OpenStreetMap', 'bez nazwy w OpenStreetMap');
  const near = (x?: { name?: string; kind: string; distance: number; detail?: string; bearing?: number }, showKind = false) => x ? `${x.name ?? (showKind ? unnamed : '')}${showKind ? ` (${x.kind})` : ''}${x.name || showKind ? ', ' : ''}${where(x)}${x.detail ? ' · ' + x.detail : ''}` : osm?.status === 'ok' ? T('none nearby', 'brak w pobliżu') : undefined;
  const card = (title: string, source: string, body: string, cls = '') => `<article class="site${cls ? ' ' + cls : ''}"><h3>${esc(title)}</h3><small>${esc(source)}</small>${body}</article>`;
  const terrain = c.scene.terrain;
  const ad = ins?.address, tw = ins?.town;
  const ground = card(T('Land register and ground', 'Ewidencja gruntów i teren'), 'EGiB / KIEG, NMT, UUG, PRG GUGiK', rows([
    [T('Nearest address', 'Najbliższy adres'), ad?.status === 'found' ? `${[ad.street, ad.number].filter(Boolean).join(' ')}, ${ad.postcode ? ad.postcode + ' ' : ''}${ad.city}${ad.distance ? ` (${m(ad.distance)})` : ''}` : ad?.status === 'none' ? T('no address point within 100 m', 'brak punktu adresowego w promieniu 100 m') : undefined],
    [T('Town limits', 'Granice miasta'), tw?.status === 'found' ? T(`inside ${tw.name}`, `w granicach miasta ${tw.name}`) : tw?.status === 'none' ? T('outside town limits', 'poza granicami miast') : undefined],
    [T('Land use and soil class', 'Użytki i klasy'), f.use || undefined],
    [T('Farmland conversion', 'Wyłączenie z produkcji rolnej'), f.soil.classes.length ? (f.soil.valuable && tw?.status === 'found' ? T('not needed inside town limits', 'niewymagane w granicach miasta') : f.soil.valuable ? T('needed, fees for classes I–III', 'wymagane, opłaty dla klas I–III') : T('no fees (classes IV–VI)', 'bez opłat (kl. IV–VI)')) : f.soil.built ? T('already building land', 'grunt już budowlany') : undefined],
    [T('Elevation', 'Rzędne terenu'), f.zs.length ? `${dec(Math.min(...f.zs), pl)}–${dec(Math.max(...f.zs), pl)} m n.p.m.` : undefined],
    [T('Average slope', 'Średni spadek'), terrain ? `${dec(terrain.slopePercent, pl)}%` : undefined],
  ]));
  const media = card(T('Utilities', 'Media i uzbrojenie terenu'), 'GESUT / KIUT', rows(networks.map(id => [f.nets[id], site ? f.netText(id) : undefined])) + `<p><small>${T('Measured on the county utility map from the parcel boundary; confirm on the map for design purposes.', 'Zmierzone na mapie uzbrojenia powiatu od granicy działki; potwierdź na mapie do celów projektowych.')}</small></p>`);
  const access = card(T('Road and transport', 'Droga, ruch i komunikacja'), 'OpenStreetMap, OSRM', rows([
    [T('Nearest road', 'Najbliższa droga'), osm?.road ? `${osm.road.name ? osm.road.name + ' – ' : ''}${osm.road.kind}, ${m(osm.road.distance)}` : near()],
    [T('Surface', 'Nawierzchnia'), osm?.road?.detail],
    [T('Road category', 'Kategoria drogi'), osm?.road ? (f.category ? `${f.category} (${osm.road.ref})` : T('number not in the map data', 'brak numeru drogi w danych mapy')) : undefined],
    [T('Min. distance from the carriageway', 'Min. odległość od jezdni'), f.category ? T(`${roadSetback[f.category][0]} m built-up / ${roadSetback[f.category][1]} m elsewhere (art. 43 Public Roads Act)`, `${roadSetback[f.category][0]} m w terenie zabudowy / ${roadSetback[f.category][1]} m poza nim (art. 43 ustawy o drogach publicznych)`) : undefined],
    [T('Bus stop', 'Przystanek autobusowy'), near(osm?.busStop)],
    [T('Railway', 'Kolej'), osm?.source === 'tiles' && !osm.rail ? T('none within ~2 km', 'brak w promieniu ok. 2 km') : near(osm?.rail)],
    ...(ins?.drives ?? []).map(d => [d.name, `${dec(d.km, pl)} km, ${T('about', 'ok.')} ${d.minutes} min ${T('by car', 'autem')}`] as [string, string]),
  ]));
  const heritage = site?.layers.heritage?.status;
  const pz = ins?.pog, zone = pz?.zones.find(z => /strefa/i.test(z.layer)) ?? pz?.zones[0], zf = zone?.fields ?? {};
  const num1 = (v: string) => new Intl.NumberFormat(pl ? 'pl-PL' : 'en-GB', { maximumFractionDigits: 1 }).format(Number(v)), unit = (v: string | undefined, u: string) => v ? `${num1(v)}${u}` : undefined;
  const pogCard = pz ? card(T('General plan of the commune (POG)', 'Plan ogólny gminy (POG)'), T(`GUGiK, national register of ${pz.adopted === false ? 'draft' : 'adopted'} general plans`, `GUGiK, krajowy rejestr ${pz.adopted === false ? 'projektowanych' : 'uchwalonych'} planów ogólnych`), pz.status === 'found' ? rows([
    [T('Zone', 'Strefa planistyczna'), zone?.title],
    [T('Status', 'Status'), [pz.adopted ? T('adopted', 'uchwalony') : T('draft', 'projekt'), zf['Status'], zf['Obowiązuje od'] && T(`since ${zf['Obowiązuje od']}`, `od ${zf['Obowiązuje od']}`)].filter(Boolean).join(', ')],
    [T('Max building height', 'Maks. wysokość zabudowy'), unit(zf['Maksymalna wysokość zabudowy'], ' m')],
    [T('Max building coverage', 'Maks. udział powierzchni zabudowy'), unit(zf['Maksymalny udział powierzchni zabudowy'], '%')],
    [T('Min biologically active area', 'Min. powierzchnia biologicznie czynna'), unit(zf['Minimalny udział powierzchni biologicznie czynnej'], '%')],
    [T('Max above-ground intensity', 'Maks. nadziemna intensywność zabudowy'), zf['Maksymalna nadziemna intensywność zabudowy'] ? num1(zf['Maksymalna nadziemna intensywność zabudowy']) : undefined],
    [T('Basic profile', 'Profil podstawowy'), zf['Profil podstawowy']?.replace(/,/g, ', ')],
    [T('Other areas at the parcel', 'Inne obszary w punkcie działki'), pz.zones.filter(z => z !== zone).map(z => z.layer + (z.title ? ': ' + z.title : '')).join('; ') || undefined],
  ]) : `<p>${pz.status === 'error' ? T('The register did not answer.', 'Rejestr nie odpowiedział.') : T('No general plan (adopted or draft) at the parcel in the national register yet.', 'W krajowym rejestrze nie ma jeszcze planu ogólnego (uchwalonego ani projektu) w punkcie działki.')}</p>`) : '';
  const gl = ins?.geology, mo = ins?.motion;
  const geoCard = gl || mo ? card(T('Geology and ground', 'Geologia i grunt'), 'PIG-PIB (MgiP 1:300 000, SMGP 1:50 000, GZWP), EGMS (Copernicus)', rows([
    [T('Building conditions', 'Warunki budowlane'), gl?.conditions ? `${gl.conditions}${gl.area ? ` (${gl.area})` : ''}${gl.mapYear ? T(`, map of ${gl.mapYear}`, `, mapa z ${gl.mapYear} r.`) : ''}` : undefined],
    [T('Geology at the surface', 'Budowa geologiczna'), gl?.unit ? `${gl.unit}${gl.age ? ` · ${gl.age}` : ''}` : undefined],
    [T('Main groundwater reservoir', 'Główny zbiornik wód podziemnych'), gl?.reservoir ? `${gl.reservoir}${gl.reservoirDepth ? T(`, about ${gl.reservoirDepth} m deep`, `, średnio ${gl.reservoirDepth} m p.p.t.`) : ''}` : undefined],
    [T('Ground movement 2016–2020', 'Ruch terenu 2016–2020'), mo?.status === 'found' ? T(`${mo.mmPerYear} mm a year vertically (negative: sinking)`, `${mo.mmPerYear} mm/rok w pionie (ujemny: osiadanie)`) : mo?.status === 'error' ? T('no answer', 'brak odpowiedzi') : undefined],
  ]) + `<p><small>${T('Overview maps for orientation; a geotechnical survey decides the foundations.', 'Mapy przeglądowe do orientacji; o posadowieniu decydują badania geotechniczne.')}</small></p>`, 'wide') : '';
  const species: Record<string, string> = { SO: 'sosna', SW: 'świerk', 'ŚW': 'świerk', JD: 'jodła', MD: 'modrzew', DB: 'dąb', DBS: 'dąb szypułkowy', BK: 'buk', BRZ: 'brzoza', OL: 'olsza', GB: 'grab', JS: 'jesion', TP: 'topola', OS: 'osika', LP: 'lipa', KL: 'klon', WZ: 'wiąz', AK: 'robinia akacjowa' };
  const nb = ins?.asbestos, fst = ins?.forestStand;
  const nearbyCard = nb || fst || osm?.zones ? card(T('Asbestos, forests and protection zones', 'Azbest, lasy i strefy ochronne'), T('Asbestos database (Ministry of Development), State Forests BDL, OpenStreetMap', 'Baza azbestowa (MRiT), Bank Danych o Lasach, OpenStreetMap'), rows([
    [T('Buildings with asbestos within 200 m', 'Budynki z azbestem w promieniu 200 m'), nb?.status === 'found' ? `${nb.count}${nb.onParcel ? T(', including one on the parcel itself', ', w tym na samej działce') : T(`, nearest ${nb.nearest} m`, `, najbliższy ${nb.nearest} m`)}` : nb?.status === 'none' ? T('none in the database', 'brak w bazie') : nb ? T('no answer', 'brak odpowiedzi') : undefined],
    [T('Forest (State Forests data)', 'Las (Bank Danych o Lasach)'), fst?.status === 'found' ? `${fst.distance} m${fst.species ? ' · ' + (species[fst.species.toUpperCase()] ?? fst.species) : ''}` : fst?.status === 'none' ? T('none within 500 m', 'brak w promieniu 500 m') : fst ? T('no answer', 'brak odpowiedzi') : undefined],
    [T('Cemetery, wind turbine, military area', 'Cmentarz, turbina wiatrowa, teren wojskowy'), osm?.status === 'ok' && osm.source !== 'tiles' ? ((osm.zones ?? []).length ? osm.zones!.map(z => `${z.kind}${z.name ? ` „${z.name}”` : ''}: ${where(z)}`).join('; ') : T('none mapped nearby (cemetery 500 m, others 2 km)', 'brak w pobliżu (cmentarz 500 m, pozostałe 2 km)')) : undefined],
  ])) : '';
  const nature = card(T('Nature and surroundings', 'Przyroda i otoczenie'), 'OpenStreetMap, GDOŚ, NID', rows([
    [T('Forest', 'Las'), osm?.forest ? `${osm.forest.name ?? unnamed}, ${where(osm.forest)}${osm.forest.detail ? ' · ' + osm.forest.detail : ''}` : near()],
    [T('Watercourse', 'Najbliższy ciek'), osm?.water ? near(osm.water, true) : near()],
    [T('Power lines', 'Linie energetyczne'), osm?.source === 'tiles' ? T('no data this time – generate the report again', 'brak danych tym razem – wygeneruj raport ponownie') : osm?.status === 'ok' ? (osm.powerLines.length ? osm.powerLines.map(p => `${p.kind}${p.detail ? ' ' + p.detail : ''}: ${where(p)}`).join(', ') : T('none within 1.2 km', 'brak w promieniu 1,2 km')) : undefined],
    [T('Nuisance sites', 'Obiekty uciążliwe'), osm?.status === 'ok' ? (osm.nuisance.length ? osm.nuisance.map(x => `${x.kind}${x.name ? ` „${x.name}”` : ''}: ${where(x)}`).join('; ') : T('none mapped nearby', 'brak w pobliżu')) : undefined],
    [T('Buildings within 200 m', 'Budynki w promieniu 200 m'), osm?.buildings200 !== undefined ? String(osm.buildings200) : c.neighbours !== undefined ? String(c.neighbours) : undefined],
    [T('River gauge (IMGW)', 'Wodowskaz (IMGW)'), ins?.river?.status === 'found' ? `${ins.river.station}${ins.river.river ? ` – ${ins.river.river}` : ''}, ${dec(ins.river.distance! / 1000, pl)} km: ${ins.river.level} cm${ins.river.warning !== undefined ? T(`, warning ${ins.river.warning}`, `, ostrzegawczy ${ins.river.warning}`) : ''}${ins.river.alarm !== undefined ? T(`, alarm ${ins.river.alarm}`, `, alarmowy ${ins.river.alarm}`) : ''}` : ins?.river?.status === 'none' ? T('none within 10 km', 'brak w promieniu 10 km') : undefined],
    [T('Heritage register', 'Rejestr zabytków'), heritage === 'found' ? T('monument at the parcel', 'zabytek w punkcie działki') : heritage === 'none' ? T('none', 'brak') : heritage ? T('no answer', 'brak odpowiedzi') : undefined],
  ]));
  const amen = osm?.amenities;
  // Schools and kindergartens come from the RSPO register when it answered; OpenStreetMap covers the rest and stands in for RSPO.
  const sch = ins?.schools, rspo = sch?.status === 'found' || sch?.status === 'none', osmOk = osm?.status === 'ok' && !!amen;
  const fromRspo = (list: School[]) => list.length ? list.slice(0, 2).map(x => `${x.name}${x.nonPublic ? T(' (non-public)', ' (niepubliczna)') : ''}, ${where(x)}`).join('; ') : T('none in the county register', 'brak w rejestrze dla powiatu');
  const dailyRows = ['szkoła', 'przedszkole', 'sklep spożywczy', 'apteka', 'przychodnia'].map(kind => {
    const label = kind.charAt(0).toUpperCase() + kind.slice(1);
    if (rspo && kind === 'szkoła') return [T('Primary school', 'Szkoła podstawowa'), fromRspo(sch!.primary)] as [string, string];
    if (rspo && kind === 'przedszkole') return [label, fromRspo(sch!.kindergartens)] as [string, string];
    if (!osmOk) return [label, undefined] as [string, string | undefined];
    const a = amen!.find(x => x.kind === kind);
    // The backup map tiles carry schools, shops, pharmacies and doctors, but not kindergartens: never report those as absent.
    const missing = osm!.source !== 'tiles' ? T('none within 3 km', 'brak w promieniu 3 km') : kind === 'przedszkole' ? T('no data this time – generate the report again', 'brak danych tym razem – wygeneruj raport ponownie') : T('none within ~2 km', 'brak w promieniu ok. 2 km');
    return [label, a ? `${a.name ? a.name + ', ' : ''}${where(a)}` : missing] as [string, string];
  });
  const daily = card(T('Everyday places', 'Na co dzień'), `${rspo ? T('RSPO register of schools (schools, kindergartens), ', 'Rejestr Szkół i Placówek Oświatowych RSPO (szkoły, przedszkola), ') : ''}${T('OpenStreetMap, straight-line distance to the parcel', 'OpenStreetMap, odległość w linii prostej od działki')}`,
    !rspo && !osmOk ? (osm?.status !== 'ok' ? '' : `<p><small>${T('No data this time – generate the report again.', 'Brak danych tym razem – wygeneruj raport ponownie.')}</small></p>`) : rows(dailyRows));
  const sol = ins?.solar, air = ins?.air, st = ins?.stats;
  const solar = card(T('Solar energy', 'Energia słoneczna'), `PVGIS 5.3 (JRC, ${T('European Commission', 'Komisja Europejska')})${sol ? `, ${sol.database} ${sol.years}` : ''}`, sol ? rows([
    [T('Yearly yield of 1 kWp', 'Roczna produkcja z 1 kWp'), `${n0(sol.kwhPerKwp)} kWh`],
    [T('Best fixed setting', 'Optymalne ustawienie'), T(`${sol.angle}° tilt, azimuth ${sol.azimuth}° (0° = south)`, `nachylenie ${sol.angle}°, azymut ${sol.azimuth}° (0° = południe)`)],
  ]) + `<p><small>${T('PVGIS default 14% system losses; terrain horizon included.', 'Straty instalacji 14% (domyślne PVGIS); uwzględniony horyzont terenu.')}</small></p>` : `<p>${T('PVGIS did not answer.', 'PVGIS nie odpowiedział.')}</p>`);
  const cl = ins?.climate;
  const climate = card(T('Climate', 'Klimat'), T(`Open-Meteo, ERA5 reanalysis (Copernicus/ECMWF)${cl ? `, ${cl.years}` : ''}`, `Open-Meteo, reanaliza ERA5 (Copernicus/ECMWF)${cl ? `, ${cl.years}` : ''}`), cl ? rows([
    [T('Frost days a year (minimum below 0 °C)', 'Dni z przymrozkiem w roku (min. poniżej 0 °C)'), n0(cl.frostDays)],
    [T('Precipitation a year', 'Opady w roku'), `${n0(cl.rainMm)} mm`],
    [T('Snowfall a year', 'Opad śniegu w roku'), `${n0(cl.snowCm)} cm`],
    [T('Strongest gust', 'Najsilniejszy poryw wiatru'), `${n0(cl.maxGustKmh)} km/h`],
  ]) + `<p><small>${T('Yearly averages of a ~10 km weather model grid at the parcel; snow and wind loads for the design follow the Eurocode zones.', 'Średnie roczne z siatki modelu pogodowego (~10 km) w punkcie działki; obciążenia śniegiem i wiatrem w projekcie przyjmuje się wg stref Eurokodu.')}</small></p>` : `<p>${T('Open-Meteo did not answer.', 'Open-Meteo nie odpowiedział.')}</p>`);
  const airCard = card(T('Air quality', 'Jakość powietrza'), T('GIOŚ, state monitoring network', 'GIOŚ, Państwowy Monitoring Środowiska'), air ? rows([
    [T('Nearest station', 'Najbliższa stacja'), `${air.station}, ${dec(air.distance / 1000, pl)} km`],
    [T('Index at report time', 'Indeks w chwili raportu'), `${air.index}${air.at ? ` (${air.at})` : ''}`],
  ]) + `<p><small>${T('A single reading, not a yearly average.', 'Pojedynczy odczyt, nie średnia roczna.')}</small></p>` : `<p>${T('GIOŚ did not answer.', 'GIOŚ nie odpowiedział.')}</p>`);
  /** Compact column chart, oldest year on the left and the latest highlighted on the right. Diverging charts grow up and
   *  down from a zero line. `text` sits above a column, `sub` under its year; faded columns rest on too few data. */
  type Col = { label: string; value: number; text: string; sub?: string; faded?: boolean };
  const columns = (title: string, cols: Col[], note = '', diverging = false) => {
    if (cols.length < 2) return '';
    const top = Math.max(...cols.map(c => Math.abs(c.value)), 1), h = (v: number) => Math.max(v ? 3 : 0, Math.round(Math.abs(v) / top * 100));
    return `<div class="trend"><p><b>${title}</b></p><div class="cols${diverging ? ' diverging' : ''}">${cols.map((c, i) => `<div class="col${i === cols.length - 1 ? ' last' : ''}${c.faded ? ' few' : ''}"><em>${esc(c.text)}</em><span class="bar">${diverging ? `<span class="pos"><i style="height:${c.value > 0 ? h(c.value) : 0}%"></i></span><span class="neg"><i style="height:${c.value < 0 ? h(c.value) : 0}%"></i></span>` : `<i style="height:${h(c.value)}%"></i>`}</span><b>${esc(c.label)}</b>${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</div>`).join('')}</div>${note ? `<p><small>${note}</small></p>` : ''}</div>`;
  };
  /** Short figure for a column label: full below 10 000, else "820 tys." / "820k". */
  const short = (v: number) => Math.abs(v) < 10000 ? n0(Math.round(v)) : new Intl.NumberFormat(pl ? 'pl-PL' : 'en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
  /** The commune in numbers: one row per GUS series with its latest value, a sparkline of its shape and an arrow for the
   *  change. Levels compare the first and last year; yearly flows (homes built, migration, new and closed businesses,
   *  investment) compare 3-year averages when there are 6 years, so one odd year does not set the arrow. The arrow is
   *  green when the change is good for someone settling here, red when it is not. */
  const spark = (xs: Stat[]) => {
    const vs = xs.map(x => x.val), lo = Math.min(...vs), hi = Math.max(...vs), y = (v: number) => hi === lo ? 12 : 22 - (v - lo) / (hi - lo) * 20, x = (i: number) => 2 + i / (vs.length - 1) * 86;
    const zero = lo < 0 && hi > 0 ? `<line x1="2" x2="88" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>` : '';
    return `<svg class="spark" viewBox="0 0 90 24" width="90" height="24" aria-hidden="true">${zero}<polyline points="${vs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/><circle cx="${x(vs.length - 1).toFixed(1)}" cy="${y(vs[vs.length - 1]).toFixed(1)}" r="2.2"/></svg>`;
  };
  const avg = (xs: Stat[]) => xs.reduce((t, x) => t + x.val, 0) / xs.length;
  /** `points`: the series is itself a share in %, so its change is told in percentage points. */
  const metric = (label: string, xs: Stat[] | undefined, unit: (v: number) => string, flow: boolean, good: 'up' | 'down', points = false) => {
    if (!xs || xs.length < 2) return '';
    const early = flow && xs.length >= 6 ? xs.slice(0, 3) : [xs[0]], late = flow && xs.length >= 6 ? xs.slice(-3) : [xs[xs.length - 1]];
    const a = avg(early), b = avg(late), diff = b - a, pct = a > 0 && !points ? (b / a - 1) * 100 : undefined, flat = pct !== undefined ? Math.abs(pct) < 1 : Math.abs(diff) < 0.5;
    const span = early.length > 1 ? `${early[0].year}–${early[2].year} → ${late[0].year}–${late[2].year}` : `${early[0].year}–${late[0].year}`;
    // Flows show the recent 3-year average the arrow uses (the overview tile shows the same); levels their latest year.
    const tone = flat ? 'flat' : (diff > 0) === (good === 'up') ? 'good' : 'bad', last = xs[xs.length - 1], now = late.length > 1 ? { val: b, year: T(`avg ${late[0].year}–${late[2].year}`, `śr. ${late[0].year}–${late[2].year}`) } : last;
    const shown = pct !== undefined ? `${pct >= 0 ? '+' : '−'}${dec(Math.abs(pct), pl)}%` : `${diff >= 0 ? '+' : '−'}${unit(Math.abs(diff))}${points ? T(' pp', ' p.p.') : ''}`;
    return `<tr><td>${esc(label)}</td><td class="num"><b>${esc(unit(now.val))}</b> <small>${esc(now.year)}</small></td><td>${spark(xs)}</td><td class="chg ${tone}"><b>${flat ? '→' : diff > 0 ? '↑' : '↓'} ${esc(shown)}</b><br><small>${esc(span)}</small></td></tr>`;
  };
  const int = (v: number) => n0(Math.round(v)), signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n0(Math.round(Math.abs(v)))}`;
  const rowsHtml = st ? [
    metric(T('Residents', 'Mieszkańcy'), st.population, int, false, 'up'),
    metric(T('Net migration (people a year)', 'Saldo migracji (osób rocznie)'), st.migration, signed, true, 'up'),
    metric(T('New homes completed a year', 'Mieszkania oddane rocznie'), st.dwellings, int, true, 'up'),
    metric(T('Months to build a house', 'Czas budowy domu (mies.)'), st.buildMonths, v => dec(v, pl), false, 'down'),
    metric(T('Businesses per 10,000 residents', 'Firmy na 10 tys. mieszkańców'), st.businesses, int, false, 'up'),
    metric(T('New businesses a year, per 10,000', 'Nowe firmy rocznie, na 10 tys.'), st.newBusinesses, int, true, 'up'),
    metric(T('Closed businesses a year, per 10,000', 'Wykreślone firmy rocznie, na 10 tys.'), st.closedBusinesses, int, true, 'down'),
    metric(T('Commune investment per resident (zł a year)', 'Inwestycje gminy na mieszkańca (zł rocznie)'), st.investment, int, true, 'up'),
    metric(T('Residents on the water main (%)', 'Mieszkańcy z wodociągiem (%)'), st.water, v => dec(v, pl), false, 'up', true),
    metric(T('Residents on the sewer (%)', 'Mieszkańcy z kanalizacją (%)'), st.sewer, v => dec(v, pl), false, 'up', true),
    metric(T('Residents on gas (%)', 'Mieszkańcy z gazem (%)'), st.gas, v => dec(v, pl), false, 'up', true),
    metric(T('Registered unemployed (% of working age)', 'Bezrobotni zarejestrowani (% w wieku produkcyjnym)'), st.unemployment, v => dec(v, pl), false, 'down', true),
  ].join('') : '';
  const commune = card(T('The commune in numbers', 'Gmina w liczbach'), `GUS, Bank Danych Lokalnych${st ? ' · ' + st.unit : ''}`, rowsHtml
    ? `<table class="stats metrics"><tr><th></th><th class="num">${T('Now', 'Obecnie')}</th><th>${T('Over the years', 'W kolejnych latach')}</th><th>${T('Change', 'Zmiana')}</th></tr>${rowsHtml}</table>
    <p><small>${T('Commune-wide figures, not just this street. Residents, business density and build time: the latest year, compared with the first. Yearly flows: the average of the last 3 years, compared with the first 3, so one odd year does not set the arrow. Green: a change that favours settling here; red: one that does not. Investment covers schools, roads, utilities and other public projects paid by the commune; businesses include shops, services, firms and sole traders.', 'Dane dla całej gminy, nie tylko okolicy działki. Mieszkańcy, liczba firm i czas budowy: ostatni rok w porównaniu z pierwszym. Wielkości roczne: średnia z ostatnich 3 lat w porównaniu z pierwszymi 3, żeby jeden nietypowy rok nie decydował o strzałce. Zielony: zmiana korzystna dla osiedlających się, czerwony: niekorzystna. Inwestycje to szkoły, drogi, sieci i inne projekty finansowane przez gminę; firmy to sklepy, usługi, spółki i jednoosobowe działalności.')}</small></p>`
    : `<p>${T('GUS did not answer.', 'GUS nie odpowiedział.')}</p>`, 'wide');
  const lr = f.lr, excerpt = (label: string, text?: string) => text?.trim() ? `<p><small>${esc(label)}</small></p><pre class="kw">${esc(text.trim().slice(0, 2000))}${text.trim().length > 2000 ? '…' : ''}</pre>` : '';
  const register = lr && (lr.number || lr.section3 || lr.section4) ? card(T('Land register', 'Księga wieczysta'), T('Pasted from the EKW register browser (Ministry of Justice)', 'Wklejone z przeglądarki EKW (Ministerstwo Sprawiedliwości)'), rows([
    [T('Number', 'Numer'), lr.number ? kwNumber(lr.number).number : undefined],
    ...(f.reg ? registerSummary(f.reg, lr.section3, lr.section4, pl).map((line, i) => [i === 0 && lr.section3?.trim() ? T('Section III', 'Dział III') : T('Section IV', 'Dział IV'), line.replace(/^(Section|Dział) I[IV]+: /, '')] as [string, string]) : []),
  ]) + excerpt(T('Section III as pasted', 'Dział III – wklejona treść'), lr.section3) + excerpt(T('Section IV as pasted', 'Dział IV – wklejona treść'), lr.section4)) : '';
  const shots = (site?.history ?? []).filter(h => dataImage(h.image));
  const history = shots.length ? `<h3>${T('Land history: archival orthophotos', 'Historia terenu: archiwalne ortofotomapy')}</h3><p>${T('Compare the pictures for old ponds, dumps, embankments or cleared forest: they change foundation costs.', 'Porównaj zdjęcia: dawne stawy, wysypiska, nasypy czy wycinki lasu zmieniają koszt fundamentów.')}</p><div class="views">${shots.map(h => `<figure><img alt="${esc(fmtDate(h.date))}" src="${dataImage(h.image)}"><figcaption>${esc(fmtDate(h.date))} · ${esc(h.series)} · GUGiK</figcaption></figure>`).join('')}${dataImage(site!.ortho.image) ? `<figure><img alt="" src="${dataImage(site!.ortho.image)}"><figcaption>${T('Current mosaic', 'Obecna mozaika')} · GUGiK</figcaption></figure>` : ''}</div>` : '';
  const p = ins?.prices, num = (v: number) => new Intl.NumberFormat('pl-PL').format(Math.round(v));
  /** Yearly medians as columns; years with fewer than 3 sales are faded because one deal can swing them. */
  const trend = (t: { year: number; count: number; median: number }[] | undefined, unit: string) => {
    if (!t || t.length < 2) return '';
    const solid = t.filter(y => y.count >= 3), a = solid[0], b = solid[solid.length - 1];
    const change = a && b && a !== b ? Math.round((b.median / a.median - 1) * 100) : undefined;
    return columns(`${T(`Median by year (${unit})`, `Mediana w kolejnych latach (${unit})`)}</b>${change !== undefined ? ` · ${T(`${change >= 0 ? '+' : ''}${change}% from ${a.year} to ${b.year}`, `${change >= 0 ? '+' : ''}${change}% od ${a.year} do ${b.year} r.`)}` : ''}<b>`,
      t.map(y => ({ label: String(y.year), value: y.median, text: short(y.median), sub: `${y.count} ${T(y.count === 1 ? 'sale' : 'sales', 'trans.')}`, faded: y.count < 3 })),
      T('Median per calendar year; faded years have fewer than 3 sales.', 'Mediana w roku kalendarzowym; lata wyblakłe mają mniej niż 3 transakcje.'));
  };
  // Prices nearby: plots, houses and flats in one layout. Each shows the price today (notarial deeds), the asking price
  // now (ads) with the gap between them, the yearly trend, and the deals and ads behind the numbers.
  const med = (xs: number[]) => { const q = [...xs].sort((x, y) => x - y), h = q.length / 2; return q.length % 2 ? q[Math.floor(h)] : (q[h - 1] + q[h]) / 2; };
  const figure = (label: string, value: string, note: string) => `<div class="card"><small>${esc(label)}</small><b>${esc(value)}</b><em>${esc(note)}</em></div>`;
  const sqm = (v: number) => `${new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(v)} m²`;
  const based = (count: number, basis?: 'year' | 'recent') => basis === 'year' ? T(`${count} sales this year`, `${count} transakcji z bieżącego roku`) : T(`${count} latest sales`, `${count} ostatnich transakcji`);
  type Deal = { status: 'ok' | 'none' | 'error'; count: number; median?: number; q1?: number; q3?: number; basis?: 'year' | 'recent'; trend?: { year: number; count: number; median: number }[]; sales: { date: string; place?: string; area?: number; price: number; perM2?: number }[] };
  type Ads = { status: 'ok' | 'none' | 'error'; value?: number; count: number; items: Listing[] };
  const block = (id: string, title: string, unit: (v: number) => string, trendUnit: string, d: Deal | undefined, a: Ads | undefined, none: [string, string], extra: string, note: string) => {
    const ok = d?.status === 'ok' && d.median !== undefined, asked = a?.status === 'ok' && a.value ? a : undefined;
    const gap = ok && asked ? Math.round((asked.value! / d!.median! - 1) * 100) : undefined;
    const cards = (ok ? figure(T('Price today (notarial deeds)', 'Cena dziś (akty notarialne)'), unit(d!.median!), `${T('median', 'mediana')} · ${based(d!.count, d!.basis)} · ${T('middle half', 'środkowa połowa')} ${unit(d!.q1!)} – ${unit(d!.q3!)}`) : '')
      + (asked ? figure(T('Asking price now (ads)', 'Cena ofertowa (ogłoszenia)'), unit(asked.value!), `${T('median', 'mediana')} · ${asked.count} ${T('listings', 'ogłoszeń')}${gap !== undefined ? ` · ${gap >= 0 ? '+' : ''}${gap}% ${T('vs deeds', 'wobec aktów')}` : ''}`) : '') + extra;
    const gaps = [!d ? '' : !ok ? (d.status === 'error' ? T('The price register did not respond.', 'Rejestr cen nie odpowiedział.') : T(...none)) : '', !a || asked ? '' : a.status === 'error' ? T('The listing portals did not answer.', 'Portale ogłoszeniowe nie odpowiedziały.') : T('No listings found.', 'Brak ogłoszeń.')].filter(Boolean);
    const deals = ok && d!.sales.length ? `<table><caption>${T('Latest sales', 'Ostatnie transakcje')}</caption><tr><th>${T('Date', 'Data')}</th><th>${T('Place', 'Miejscowość')}</th><th>${T('Area', 'Pow.')}</th><th>${T('Price', 'Cena')}</th><th>zł/m²</th></tr>${d!.sales.slice(0, 8).map(x => `<tr><td>${esc(fmtDate(x.date))}</td><td>${esc(x.place ?? '')}</td><td>${x.area ? esc(sqm(x.area)) : ''}</td><td>${esc(zl(x.price))}</td><td>${x.perM2 ? num(x.perM2) : ''}</td></tr>`).join('')}</table>` : '';
    const ads = asked && asked.items.length ? `<table><caption>${T('Listings now', 'Ogłoszenia teraz')}</caption><tr><th>${T('Listing', 'Ogłoszenie')}</th><th>${T('Area', 'Pow.')}</th><th>${T('Price', 'Cena')}</th><th>zł/m²</th></tr>${asked.items.slice(0, 6).map(i => `<tr><td><a href="${esc(i.url)}">${esc(i.title)}</a><br><small>${esc(i.source)}${i.place ? ' · ' + esc(i.place) : ''}${i.distance !== undefined ? ' · ' + esc(m(i.distance)) : ''}</small></td><td>${i.area ? esc(sqm(i.area)) : ''}</td><td>${i.price ? esc(zl(i.price)) : ''}</td><td>${i.perM2 ? num(i.perM2) : ''}</td></tr>`).join('')}</table>` : '';
    return `<h3 id="t-${id}">${esc(title)}</h3>${cards ? `<section class="cards">${cards}</section>` : ''}${gaps.length ? `<p>${esc(gaps.join(' '))}</p>` : ''}${ok ? trend(d!.trend, trendUnit) : ''}${deals}${ads}<p><small>${esc(note)}</small></p>`;
  };
  const l = ins?.listings, plotAds = l?.items.filter(i => i.price && i.perM2) ?? [], homes = ins?.homes, hl = ins?.homeListings;
  const radius = String((p?.radius ?? 1500) / 1000).replace('.', pl ? ',' : '.');
  const landValue = p?.status === 'ok' ? figure(T('This parcel at today\'s price', 'Ta działka po cenie dziś'), zl(p.estimate!), `${num(p.median!)} zł/m² × ${num(c.area)} m² · ${T('range', 'przedział')} ${zl(Math.round(p.q1! * c.area / 1000) * 1000)} – ${zl(Math.round(p.q3! * c.area / 1000) * 1000)}`) : '';
  const prices = !ins ? '' : `<h2 class="group">${T('Prices nearby', 'Ceny w okolicy')}</h2><p><small>${esc(T(
    `How the figures are worked out. Price today: the median of free-market sales from notarial deeds within ${radius} km (national price register RCN, GUGiK), using this year's sales, or the 10 latest when there are fewer than 3 this year; the middle half is the range of the middle 50% of those sales. Asking price: the median of current Otodom and OLX ads, what sellers ask rather than what buyers pay. The chart shows each year's median from all sales of the last 4 years; faded years have fewer than 3 sales.`,
    `Jak liczymy. Cena dziś: mediana cen z aktów notarialnych (wolny rynek) w promieniu ${radius} km, z Rejestru Cen Nieruchomości (GUGiK); bierzemy transakcje z bieżącego roku, a gdy jest ich mniej niż 3 – 10 ostatnich. Środkowa połowa to przedział środkowych 50% tych transakcji. Cena ofertowa: mediana bieżących ogłoszeń z Otodom i OLX – to, czego chcą sprzedający, a nie ile płacą kupujący. Wykres pokazuje medianę każdego roku ze wszystkich transakcji z ostatnich 4 lat; lata wyblakłe mają mniej niż 3 transakcje.`))}</small></p>
    ${l?.match ? `<p class="match"><b>${T('This parcel may be listed for sale', 'Ta działka może być wystawiona na sprzedaż')}:</b> <a href="${esc(l.match.url)}">${esc(l.match.title)}</a>${l.match.price ? ` – ${esc(zl(l.match.price))}` : ''}</p>` : ''}
    ${block('land', T('Building plots', 'Działki'), v => `${num(v)} zł/m²`, 'zł/m²', p ? { ...p, sales: p.sales } : undefined,
      l ? { status: l.status === 'error' ? 'error' : plotAds.length ? 'ok' : 'none', value: plotAds.length ? Math.round(med(plotAds.map(i => i.perM2!))) : undefined, count: plotAds.length, items: plotAds } : undefined,
      ['No comparable land sales in the price register nearby.', 'Brak porównywalnych transakcji gruntami w rejestrze cen w okolicy.'], landValue,
      T(`Undeveloped land${p?.buildingOnly ? ', housing land only' : ''}, per m² of plot. The parcel's value is today's price times its area: indicative only, a valuation needs a licensed appraiser.`, `Grunty niezabudowane${p?.buildingOnly ? ', tylko pod zabudowę mieszkaniową' : ''}, cena za m² działki. Wartość działki to cena dziś razy jej powierzchnia – wartość poglądowa, wycenę sporządza rzeczoznawca majątkowy.`))}
    ${block('houses', T('Houses', 'Domy'), zl, 'zł', homes?.houses,
      hl ? { status: hl.houses.status, value: hl.houses.medianPrice, count: hl.houses.count, items: hl.houses.items } : undefined,
      ['No house sales in the price register nearby.', 'Brak transakcji domami w rejestrze cen w okolicy.'], '',
      T('Houses with their plots, whole price: the register rarely gives a house\'s floor area, so no price per m² is worked out from deeds. Asking prices from ads in the commune.', 'Domy z działką, cena całej nieruchomości: rejestr rzadko podaje powierzchnię domu, więc z aktów nie liczymy ceny za m². Ogłoszenia z całej gminy.'))}
    ${block('flats', T('Flats', 'Mieszkania'), v => `${num(v)} zł/m²`, 'zł/m²', homes?.flats,
      hl ? { status: hl.flats.status, value: hl.flats.medianPerM2, count: hl.flats.count, items: hl.flats.items } : undefined,
      ['No flat sales in the price register nearby.', 'Brak transakcji mieszkaniami w rejestrze cen w okolicy.'], '',
      T('Per m² of usable floor area. Asking prices from ads in the commune.', 'Cena za m² powierzchni użytkowej. Ogłoszenia z całej gminy.'))}`;
  return {
    review: `<h2>${T('Risks to check', 'Ryzyka do sprawdzenia')}</h2>${list(f.risks, 'risks')}<h2>${T('Strengths', 'Mocne strony')}</h2>${list(f.strengths, 'strengths')}`,
    parcelHead: `<h2 class="group">${T('The parcel: ground, utilities, land register', 'Działka: teren, grunt, media, księga')}</h2>`,
    parcel: `${ground}${geoCard}${media}${register}${ins ? solar + climate : ''}`,
    history,
    planning: pogCard,
    surroundingsHead: `<h2 class="group">${T('Surroundings and everyday life', 'Otoczenie i życie codzienne')}</h2>${osm?.status === 'error' ? `<p><small>${T('OpenStreetMap did not answer in time: road, transport and surroundings are missing. Generate the report again in a moment.', 'OpenStreetMap nie odpowiedział na czas: brak danych o drodze, komunikacji i otoczeniu. Wygeneruj raport ponownie za chwilę.')}</small></p>` : ''}`,
    surroundings: `<div class="sitegrid">${access}${daily}${nature}${nearbyCard}${ins ? airCard : ''}</div>`,
    market: `${prices}${ins ? `<h2 class="group" id="t-commune">${T('The commune', 'Gmina')}</h2><div class="sitegrid">${commune}</div>` : ''}`,
    checklist: `<h2 class="group">${T('Checklist before buying and designing', 'Lista kontrolna przed zakupem i projektem')}</h2><ol class="checks">${[...new Set(f.checks)].map(x => `<li>${esc(x)}</li>`).join('')}</ol>`,
  };
}
/** All insight parts in report order, for callers that want one block. */
export function insightSections(c: InsightContext, f: InsightFacts) {
  const p = insightParts(c, f);
  return [p.review, p.parcelHead, `<div class="sitegrid">${p.parcel}</div>`, p.history, p.planning ? `<div class="sitegrid">${p.planning}</div>` : '', p.surroundingsHead, p.surroundings, p.market, p.checklist].join('\n');
}
