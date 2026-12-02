import{test}from'node:test';import assert from'node:assert/strict';
import{tileElements,readRcn,priceSummary,readRcnHomes,homeSummary,yearTrend,readPog,readIdentify,missingInsights,readRspo,askingSummary,readOsm,readOtodom,readOlx,distanceToParcel,pointsToParcel,parseInsightsQuery,slug,readAddress,readTown,readClimate,readRiver}from'../public/core/site-insights.ts';
import{soilClasses}from'../public/core/report-insights.ts';
import{geographicPoint as geo}from'../public/core/geospatial.ts';
import{projectReport}from'../public/core/reports.ts';
import{geographicPoint,projectPoint}from'../public/core/geospatial.ts';
import{parseScene}from'../public/core/scene.ts';
// Response shapes as served by the live services on 2026-11-23 (trimmed, synthetic values).
const ring:[number,number][]=[[608400,466900],[608440,466900],[608440,466940],[608400,466940]];
const member=(id:string,price:number,ha:number,date:string,kind='nieruchomoscGruntowaNiezabudowana',purpose='terenZabudowyMieszkaniowej')=>`<wfs:member><ms:dzialki><ms:TRAN_OZNACZENIE_TRANS>${id}</ms:TRAN_OZNACZENIE_TRANS><ms:TRAN_RODZAJ_TRANS>wolnyRynek</ms:TRAN_RODZAJ_TRANS><ms:TRAN_CENA_BRUTTO>${price}</ms:TRAN_CENA_BRUTTO><ms:DOK_DATA gml:id="x"><gml:timePosition>${date}T00:00:00Z</gml:timePosition></ms:DOK_DATA><ms:NIER_RODZAJ>${kind}</ms:NIER_RODZAJ><ms:NIER_POW_GRUNTU>${ha}</ms:NIER_POW_GRUNTU><ms:DZI_PRZEZN_WMPZP>${purpose}</ms:DZI_PRZEZN_WMPZP><ms:DZI_ADRES>MSC:Makówka</ms:DZI_ADRES></ms:dzialki></wfs:member>`;

test('RCN keeps one recent unbuilt-land sale per transaction and prices the parcel at the median',()=>{
  const now=Date.parse('2026-11-23');
  const xml=member('a',300000,0.12,'2025-05-01')+member('a',300000,0.12,'2025-05-01')+member('b',400000,0.16,'2026-01-10')+member('c',260000,0.1,'2024-03-02')+member('m2',300000,1200,'2025-06-01')/* live Masovian answers give m², not ha */+member('old',1,0.1,'2018-01-01')+member('built',900000,0.1,'2025-01-01','nieruchomoscGruntowaZabudowana');
  const sales=readRcn(xml,now);
  assert.deepEqual(sales.map(s=>s.perM2),[250,250,250,260]);assert.equal(sales[1].area,1200);
  assert.equal(sales[0].place,'Makówka');
  const p=priceSummary(sales,1500,1500);
  assert.equal(p.median,250);assert.equal(p.estimate,375000);assert.equal(p.buildingOnly,true);
  assert.equal(priceSummary([],1500,1500).status,'none');
  // This year's sales decide the value once there are three of them; otherwise the 10 latest do.
  const sale=(date:string,perM2:number)=>({date,price:perM2*1000,area:1000,perM2,purpose:'terenZabudowyMieszkaniowej'});
  const many=[...Array.from({length:12},(_,i)=>sale(`2024-0${1+i%9}-01`,100)),sale('2026-02-01',300),sale('2026-03-01',310),sale('2026-04-01',320)];
  const yr=priceSummary(many,1000,1500,Date.parse('2026-11-23'));
  assert.deepEqual([yr.basis,yr.count,yr.median],['year',3,310]);assert.equal(yr.trend!.length,2);
  const rec=priceSummary(many.slice(0,13),1000,1500,Date.parse('2026-11-23'));
  assert.deepEqual([rec.basis,rec.count,rec.median],['recent',10,100]);
});

test('RCN house and flat sales: one per free-market transaction, flats per m² of all their dwellings, yearly medians oldest first',()=>{
  const now=Date.parse('2026-11-23');
  const flat=(id:string,price:number,area:string,date:string,fn='mieszkalna',trade='wolnyRynek')=>`<wfs:member><ms:lokale><ms:TRAN_OZNACZENIE_TRANS>${id}</ms:TRAN_OZNACZENIE_TRANS><ms:TRAN_RODZAJ_TRANS>${trade}</ms:TRAN_RODZAJ_TRANS><ms:TRAN_CENA_BRUTTO>${price}</ms:TRAN_CENA_BRUTTO><ms:DOK_DATA gml:id="x"><gml:timePosition>${date}</gml:timePosition></ms:DOK_DATA><ms:LOK_FUNKCJA>${fn}</ms:LOK_FUNKCJA><ms:LOK_POW_UZYT>${area}</ms:LOK_POW_UZYT><ms:LOK_ADRES>MSC:Błonie;UL:LEGIONÓW</ms:LOK_ADRES></ms:lokale></wfs:member>`;
  const flats=readRcnHomes(flat('a',400000,'40','2025-03-01')+flat('two',800000,'50','2024-05-01')+flat('two',800000,'50','2024-05-01')+flat('cheap',400000,'50','2024-06-01','mieszkalna','sprzedazZBonifikata')+flat('shop',900000,'60','2025-01-01','handlowoUslugowa')+flat('old',300000,'50','2019-01-01')+flat('noarea',300000,'','2025-02-01'),'flats',now);
  assert.deepEqual(flats.map(f=>[f.date,f.perM2,f.place]),[['2025-03-01',10000,'Błonie'],['2024-05-01',8000,'Błonie']]);
  const summary=homeSummary(flats,'flats');
  assert.equal(summary.median,9000);assert.deepEqual(summary.trend,[{year:2024,count:1,median:8000},{year:2025,count:1,median:10000}]);
  const house=(id:string,price:number,date:string,kind='mieszkalny')=>`<wfs:member><ms:budynki><ms:TRAN_OZNACZENIE_TRANS>${id}</ms:TRAN_OZNACZENIE_TRANS><ms:TRAN_RODZAJ_TRANS>wolnyRynek</ms:TRAN_RODZAJ_TRANS><ms:TRAN_CENA_BRUTTO>${price}</ms:TRAN_CENA_BRUTTO><ms:DOK_DATA gml:id="x"><gml:timePosition>${date}</gml:timePosition></ms:DOK_DATA><ms:NIER_RODZAJ>nieruchomoscGruntowaZabudowana</ms:NIER_RODZAJ><ms:BUD_RODZAJ>${kind}</ms:BUD_RODZAJ><ms:BUD_POW_UZYT></ms:BUD_POW_UZYT></ms:budynki></wfs:member>`;
  const houses=homeSummary(readRcnHomes(house('h1',700000,'2024-02-01')+house('h2',900000,'2025-02-01')+house('barn',90000,'2025-02-01','gospodarczy'),'houses',now),'houses');
  assert.equal(houses.count,2);assert.equal(houses.median,800000);assert.equal(houses.sales[0].perM2,undefined);assert.equal(houses.basis,'recent');
  // Three sales this year set today's price on their own; the trend keeps every year.
  const fresh=homeSummary(readRcnHomes(house('o',400000,'2024-02-01')+house('n1',900000,'2026-02-01')+house('n2',1000000,'2026-03-01')+house('n3',1100000,'2026-04-01'),'houses',now),'houses',now);
  assert.equal(fresh.basis,'year');assert.equal(fresh.count,3);assert.equal(fresh.median,1000000);assert.equal(fresh.trend.length,2);
  assert.deepEqual(yearTrend([{date:'2025-01-01',v:3},{date:'2024-01-01',v:1},{date:'2025-06-01',v:5}],x=>x.v),[{year:2024,count:1,median:1},{year:2025,count:2,median:4}]);
});

test('general plan zones, PIG identify answers and protection zones are read',()=>{
  // Shape of the GUGiK ProjektowanePlanyOgolneGmin text/html answer of 2026-11-29 (trimmed).
  const li=(k:string,v:string)=>`<li>\n <span class="list-item-value">${k}</span>\n ${v}\n</li>`;
  const html=`<body><h1>Dane o projektowanych planach ogólnych dla gmin</h1><div class="accordion"><button class="accordion-header"><p><span style="font-weight: bold;">\n POG projektowane - Strefa Planistyczna\n</span><br><span>\n SJ - strefa wielofunkcyjna z zabudową mieszkaniową jednorodzinną\n</span></p><span class="arrow-unicode">▼</span></button><div class="accordion-content"><ul>${li('Symbol','SJ')}${li('Maksymalna wysokość zabudowy','12.0')}${li('Minimalny udział powierzchni biologicznie czynnej','40.0')}${li('Obowiązuje do','-')}${li('Lokalny id','1POG-326SJ')}</ul></div></div><div class="accordion"><button><p><span>Pozostałe informacje</span></p></button><ul>${li('O usłudze','Usługa WMS')}</ul></div></body>`;
  assert.deepEqual(readPog(html),[{layer:'Strefa Planistyczna',title:'SJ - strefa wielofunkcyjna z zabudową mieszkaniową jednorodzinną',fields:{Symbol:'SJ','Maksymalna wysokość zabudowy':'12.0','Minimalny udział powierzchni biologicznie czynnej':'40.0'}}]);
  assert.deepEqual(readPog('<body>brak</body>'),[]);
  const id=readIdentify(JSON.stringify({results:[{layerId:4,attributes:{'Warunki budowlane':'Warunki budowlane dobre'}},{layerId:1,attributes:{'Nazwa GZWP':'A'}},{layerId:1,attributes:{'Nazwa GZWP':'B'}}]}));
  assert.equal(id.get(4)![0]['Warunki budowlane'],'Warunki budowlane dobre');assert.equal(id.get(1)!.length,2);
  const ring:[number,number][]=[[608400,466900],[608440,466900],[608440,466940],[608400,466940]];
  const at=(e:number,n:number)=>{const[lon,lat]=geographicPoint([e,n]);return{lat,lon};};
  const osm=readOsm([{type:'way',tags:{landuse:'cemetery',name:'Parafialny'},geometry:[at(608400,467000),at(608440,467000),at(608440,467040)]},{type:'node',tags:{power:'generator','generator:source':'wind'},...at(609000,466920)},{type:'way',tags:{landuse:'cemetery'},geometry:[at(608400,467300),at(608440,467300)]}],ring);
  assert.deepEqual(osm.zones!.map(z=>[z.kind,z.name,Math.round(z.distance/10)*10]),[['cmentarz','Parafialny',60],['turbina wiatrowa',undefined,560]]);
});

test('failed sources are listed for the retry button and keep the answer out of the cache',()=>{
  const ok={status:'ok' as const},base={retrievedAt:'',osm:{status:'ok' as const,source:'overpass' as const,powerLines:[],nuisance:[]},drives:[],prices:{...ok,radius:1500,count:1,sales:[]},listings:{...ok,searched:[],items:[]},homes:{houses:{...ok,count:1,trend:[],sales:[]},flats:{...ok,count:1,trend:[],sales:[]}},
    solar:{kwhPerKwp:1,angle:1,azimuth:0,database:'',years:''},air:{station:'',distance:1,index:'',at:''},stats:{unit:'',population:[],dwellings:[],migration:[],buildMonths:[]},pog:{status:'none' as const,zones:[]},geology:{status:'found' as const},motion:{status:'found' as const},asbestos:{status:'none' as const,count:0,onParcel:false},forestStand:{status:'none' as const},homeListings:{houses:{status:'none' as const,count:0,items:[]},flats:{status:'none' as const,count:0,items:[]}},
    climate:{years:'',frostDays:0,rainMm:0,snowCm:0,maxGustKmh:0},address:{status:'none' as const},town:{status:'none' as const},river:{status:'none' as const}};
  assert.deepEqual(missingInsights(base),[]);
  assert.deepEqual(missingInsights({...base,climate:undefined,town:{status:'error'},river:{status:'error'}}).map(x=>x[1]),['klimat (Open-Meteo)','adres i granice miasta (GUGiK)','wodowskaz (IMGW)']);
  const broken=missingInsights({...base,osm:{...base.osm,source:'tiles'},air:undefined,asbestos:{status:'error',count:0,onParcel:false}});
  assert.deepEqual(broken.map(x=>x[1]),['OpenStreetMap: szkoły, przedszkola, sklepy, drogi, linie energetyczne','jakość powietrza (GIOŚ)','baza azbestowa']);
  // The main answer carries tile-based OpenStreetMap: it is complete without Overpass, which comes in its own request.
  assert.deepEqual(missingInsights({...base,osm:{...base.osm,source:'tiles'}},false),[]);
});

test('RSPO: active kindergartens and primary schools, nearest first, measured to the parcel',()=>{
  const ring:[number,number][]=[[608400,466900],[608440,466900],[608440,466940],[608400,466940]];
  const at=(e:number,n:number)=>{const[lon,lat]=geographicPoint([e,n]);return{latitude:String(lat),longitude:String(lon)};};
  // PlacowkaDTO fields as described by api.rspo.gov.pl/v3/api-docs (version 1.2.0).
  const item=(nazwa:string,typ:string,[e,n]:[number,number],extra:Record<string,unknown>={})=>({numerRspo:1,nazwa,typ:{id:1,nazwa:typ},geolokalizacja:[at(e,n)],miejscowosc:'Błonie',ulica:'Szkolna',numerBudynku:'1',statusPublicznoPrawny:{nazwa:'publiczna'},...extra});
  const r=readRspo([
    item('Szkoła Podstawowa nr 2','Szkoła podstawowa',[608420,467400]),
    item('Szkoła Podstawowa nr 1','Szkoła podstawowa',[608420,467100],{statusPublicznoPrawny:{nazwa:'niepubliczna szkoła'}}),
    item('Przedszkole Słoneczko','Przedszkole',[608500,466920],{liczbaUczniow:120}),
    item('Oddział przedszkolny w SP 1','Oddział przedszkolny w szkole podstawowej',[608420,466920]),
    item('Dawne przedszkole','Przedszkole',[608420,466950],{dataLikwidacji:'2020-08-31'}),
    item('Liceum','Liceum ogólnokształcące',[608420,466920]),
    {nazwa:'Bez lokalizacji',typ:{nazwa:'Przedszkole'},geolokalizacja:[]},
  ],ring);
  assert.deepEqual(r.primary.map(x=>[x.name,Math.round(x.distance/10)*10,x.nonPublic]),[['Szkoła Podstawowa nr 1',160,true],['Szkoła Podstawowa nr 2',460,undefined]]);
  assert.deepEqual(r.kindergartens.map(x=>[x.name,Math.round(x.distance/10)*10,x.pupils,x.place]),[['Przedszkole Słoneczko',60,120,'Błonie Szkolna 1']]);
});

test('asking prices of houses and flats: medians over plausible ads',()=>{
  const ad=(price:number|undefined,area?:number)=>({source:'Otodom' as const,title:'x',url:'https://www.otodom.pl/pl/oferta/'+price,price,area,perM2:price&&area?Math.round(price/area):undefined});
  const flats=askingSummary([ad(600000,60),ad(800000,80),ad(700000,50),ad(90000,15)/*parking: 6000 ok*/,ad(50000,60)/*833 zł/m²: dropped*/,ad(undefined,70),ad(500000)/*no area*/],'flats');
  assert.deepEqual([flats.status,flats.count,flats.medianPerM2,flats.medianPrice],['ok',4,10000,650000]);
  const houses=askingSummary([ad(900000,150),ad(1100000),ad(30000,100)/*too cheap*/],'houses');
  assert.deepEqual([houses.count,houses.medianPrice,houses.medianPerM2],[2,1000000,6000]);
  assert.equal(askingSummary([],'houses').status,'none');
});

test('OpenStreetMap features are measured to the parcel and classified',()=>{
  const at=(e:number,n:number)=>{const[lon,lat]=geographicPoint([e,n]);return{lat,lon};};
  const osm=readOsm([
    {type:'way',tags:{highway:'track',name:'Polna'},geometry:[at(608380,466880),at(608380,466960)]},
    {type:'way',tags:{highway:'residential',surface:'asphalt',name:'Orzechowa'},geometry:[at(608300,466800),at(608300,467000)]},
    {type:'node',tags:{highway:'bus_stop',name:'Makówka'},...at(608440,467400)},
    {type:'way',tags:{power:'line',voltage:'110000'},geometry:[at(608500,466800),at(608500,467000)]},
    {type:'way',tags:{landuse:'industrial'},geometry:[at(609000,466900),at(609100,466900)]},
    {type:'count',tags:{ways:'12'}},
  ],ring);
  assert.equal(osm.road?.name,'Polna');assert.equal(osm.road?.distance,20);assert.equal(osm.road?.detail,'nieutwardzona');
  assert.equal(osm.busStop?.distance,460);
  assert.deepEqual(osm.powerLines.map(p=>[p.kind,p.distance]),[['linia WN',60]]);
  assert.equal(osm.nuisance[0].kind,'teren przemysłowy');assert.equal(osm.buildings200,12);
});

test('distances are zero inside the parcel and null for an empty network image',()=>{
  assert.equal(distanceToParcel(ring,[[608420,466920]]),0);
  assert.equal(distanceToParcel(ring,[[608450,466920]]),10);
  assert.equal(pointsToParcel(ring,[[608460,466920],[608445,466950]]),11);
  assert.equal(pointsToParcel(ring,[]),null);
});

test('Otodom and OLX listings are read from their embedded page state',()=>{
  const otodom=`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{data:{searchAds:{items:[{title:'Działka 1500 m²',slug:'dzialka-ID1',totalPrice:{value:395000},areaInSquareMeters:1500,pricePerSquareMeter:{value:263.33}}]}}}}})}</script>`;
  assert.deepEqual(readOtodom(otodom),[{source:'Otodom',title:'Działka 1500 m²',url:'https://www.otodom.pl/pl/oferta/dzialka-ID1',price:395000,area:1500,perM2:263,place:undefined}]);
  const state=JSON.stringify({listing:{listing:{ads:[{title:'Działka budowlana',url:'https://www.olx.pl/d/oferta/x.html',price:{regularPrice:{value:549000}},params:[{key:'m',normalizedValue:'1823'}],location:{cityName:'Urzut'},map:{lat:52.07,lon:20.74}},{title:'Elsewhere',url:'https://evil.example/'}]}}});
  const olx=readOlx(`<script>window.__PRERENDERED_STATE__= ${JSON.stringify(state)};</script>`);
  assert.equal(olx.length,1);assert.equal(olx[0].perM2,301);assert.ok(olx[0].at);
  assert.deepEqual(readOtodom('<html></html>'),[]);
  assert.equal(slug('powiat grodziski'),'grodziski');assert.equal(slug('Łódź Bałuty'),'lodz-baluty');
});

test('insights requests accept only a parcel ring in Poland',()=>{
  assert.deepEqual(parseInsightsQuery({point:[608420,466920],ring,area:1600}).area,1600);
  assert.throws(()=>parseInsightsQuery({point:[1,2],ring,area:1600}));
  assert.throws(()=>parseInsightsQuery({point:[608420,466920],ring:ring.slice(0,2),area:1600}));
  assert.throws(()=>parseInsightsQuery({point:[608420,466920],ring:[[608420,466920],[612000,466920],[612000,470000]],area:1600}));
  assert.throws(()=>parseInsightsQuery(null));
});

test('soil classes decide conversion fees',()=>{
  assert.deepEqual(soilClasses('ŁVI, PsV'),{classes:['ŁVI','PsV'],valuable:false,forest:false,built:false});
  assert.equal(soilClasses('RIIIa').valuable,true);
  assert.equal(soilClasses('B').built,true);
  assert.equal(soilClasses('Ls').forest,true);
});

test('the report opens with a summary, lists risks and prices, and gives no buying verdict',()=>{
  const scene=parseScene({schemaVersion:2,units:'m',coordinates:{crs:'LOCAL',axis:'x-east-y-south',projected:{crs:'EPSG:2180',origin:{x:608400,y:466940}}},plot:[{x:0,y:0},{x:40,y:0},{x:40,y:40},{x:0,y:40}],items:[]});
  const empty={status:'none' as const,features:[]};
  const site={retrievedAt:'2026-11-23T00:00:00Z',bbox:[608350,466850,608490,466990] as [number,number,number,number],point:[608420,466920] as [number,number],size:512,ortho:{captures:[]},
    layers:{cadastre:{status:'found' as const,features:[{attrs:{'Oznaczenie konturu':'ŁVI'}}]},planning:{status:'found' as const,features:[{attrs:{fun_symb:'MN'}}]},utilities:{status:'found' as const,features:[{attrs:{rodzaj:'elektroenergetyczna'}}]},environment:empty,flood:empty,groundwater:empty,landslides:empty,mining:empty,wells:empty,heritage:empty},
    networkDistances:{power:4,water:null,sewer:null,gas:180},
    insights:{retrievedAt:'2026-11-23T00:00:00Z',admin:{voivodeship:'mazowieckie',county:'powiat grodziski',commune:'Grodzisk Mazowiecki',region:'Makówka'},osm:{status:'ok' as const,road:{name:'Polna',kind:'droga gruntowa',distance:4,detail:'nieutwardzona'},powerLines:[],nuisance:[]},drives:[{name:'Grodzisk Mazowiecki',kind:'miasteczko',distance:9000,km:9.4,minutes:13}],
      prices:{status:'ok' as const,radius:1500,count:3,median:250,q1:240,q3:260,estimate:400000,buildingOnly:true,sales:[{date:'2025-05-01',price:300000,area:1200,perM2:250}]},
      listings:{status:'ok' as const,searched:[],items:[{source:'OLX' as const,title:'Działka <b>1600</b>',url:'https://www.olx.pl/d/oferta/x.html',price:400000,area:1600,perM2:250,distance:300}],match:{source:'OLX' as const,title:'Działka <b>1600</b>',url:'https://www.olx.pl/d/oferta/x.html',price:400000,area:1600,distance:300}}}};
  const html=projectReport(scene,'pl','2026-11-23T00:00:00Z',{site});
  assert.ok(html.indexOf('Podsumowanie')<html.indexOf('Ryzyka do sprawdzenia'));
  for(const text of ['Brak wodociągu','Brak kanalizacji','Nieutwardzona droga dojazdowa','250 zł/m²','400\u00a0000 zł','Ta działka może być wystawiona na sprzedaż','13 min do: Grodzisk Mazowiecki','Księga wieczysta','bez opłat (kl. IV–VI)'])assert.ok(html.includes(text),text);
  assert.ok(!html.includes('tys. zł'),'no invented cost ranges');
  assert.ok(!html.includes('<b>1600</b>'));
  assert.ok(!/warto kupi|worth buying|\/ ?100/i.test(html));
  const en=projectReport(scene,'en','2026-11-23T00:00:00Z',{site});
  assert.ok(en.includes('Summary')&&en.includes('No water main nearby'));
});

test('vector tiles stand in for Overpass: roads, land use and a building count',async()=>{
  const {readFileSync}=await import('node:fs');
  const k=2**14,lon=(9153.5)/k*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*5386.5/k)))*180/Math.PI,c=projectPoint([lon,lat]);
  const elements=await tileElements([{buffer:new Uint8Array(readFileSync(new URL('./fixtures/versatiles-14-9153-5386.pbf',import.meta.url))),x:9153,y:5386}],c);
  const box:[number,number][]=[[c[0]-5,c[1]-5],[c[0]+5,c[1]-5],[c[0]+5,c[1]+5],[c[0]-5,c[1]+5]],osm=readOsm(elements,box);
  assert.ok(osm.road&&osm.road.distance<300);
  assert.equal(elements.at(-1)?.type,'count');
});
test('a tile line merging two named streets splits where the name changes',async()=>{
  const {byLabel}=await import('../public/core/site-insights.ts');
  const names:Record<number,string>={1:'Poniatowskiego',2:'Poniatowskiego',4:'Lesznowska'};
  assert.deepEqual(byLabel([1,2,3,4,5],q=>names[q]),[[[1,2,3],'Poniatowskiego'],[[3,4,5],'Lesznowska']]);
  assert.deepEqual(byLabel([7,8],()=>undefined),[[[7,8],undefined]]);
});
test('report risks carry no invented cost estimates',async()=>{
  const src=(await import('node:fs')).readFileSync(new URL('../public/core/report-insights.ts',import.meta.url),'utf8');
  assert.doesNotMatch(src,/tys\. zł|thousand zł|\* 300|levellingCost/);
});
test('road numbers give the category and the art. 43 distances; unnumbered roads stay unknown',async()=>{
  const {roadCategory,roadSetback}=await import('../public/core/site-insights.ts');
  assert.deepEqual(['A2','S8','92','DK92','579','4105W','410102W','',undefined,'92;579','12345'].map(roadCategory),['autostrada','ekspresowa','krajowa','krajowa','wojewódzka','powiatowa','gminna',undefined,undefined,'krajowa',undefined]);
  assert.deepEqual(roadSetback.gminna,[6,15]);assert.deepEqual(roadSetback.powiatowa,[8,20]);
});
test('PVGIS, GIOŚ and GUS answers are read as given and refuse empty answers',async()=>{
  const {readPvgis,nearestStation,readAqIndex,readBdl}=await import('../public/core/site-insights.ts');
  const {projectPoint}=await import('../public/core/geospatial.ts');
  assert.deepEqual(readPvgis({inputs:{meteo_data:{radiation_db:'PVGIS-SARAH3',year_min:2005,year_max:2023},mounting_system:{fixed:{slope:{value:39},azimuth:{value:-2}}}},outputs:{totals:{fixed:{E_y:1063.42}}}}),{kwhPerKwp:1063,angle:39,azimuth:-2,database:'PVGIS-SARAH3',years:'2005–2023'});
  assert.throws(()=>readPvgis({outputs:{totals:{fixed:{}}}}));
  const here=projectPoint([20.6175,52.1985]),stations=[{'Identyfikator stacji':466,'Nazwa stacji':'Granica, KPN','WGS84 φ N':'52.285858','WGS84 λ E':'20.454653'},{'Identyfikator stacji':488,'Nazwa stacji':'Piastów, ul. Pułaskiego','WGS84 φ N':'52.191728','WGS84 λ E':'20.837489'}];
  const s=nearestStation(stations,here)!;assert.equal(s.id,466);assert.ok(s.distance>14000&&s.distance<16000,String(s.distance));
  assert.deepEqual(readAqIndex({AqIndex:{'Nazwa kategorii indeksu':'Bardzo dobry','Data wykonania obliczeń indeksu':'2026-11-28 12:35:21'}},s),{station:'Granica, KPN',distance:s.distance,index:'Bardzo dobry',at:'2026-11-28 12:35:21'});
  assert.throws(()=>readAqIndex({AqIndex:{'Nazwa kategorii indeksu':null}},s));
  const bdl=readBdl({results:[{id:'72305',values:[{year:'2024',val:22510},{year:'2025',val:22680}]},{id:'747069',values:[{year:'2025',val:36.7}]}]},'Błonie');
  assert.deepEqual(bdl,{unit:'Błonie',population:[{year:'2024',val:22510},{year:'2025',val:22680}],dwellings:[],migration:[],buildMonths:[{year:'2025',val:36.7}]});
  assert.throws(()=>readBdl({results:[]},'X'));
  const long=readBdl({results:[{id:'72305',values:Array.from({length:14},(_,i)=>({year:String(2012+i),val:20000+i}))},{id:'748601',values:Array.from({length:14},(_,i)=>({year:String(2012+i),val:i}))}]},'X');
  assert.equal(long.population.length,11);assert.equal(long.population[0].year,'2015');assert.equal(long.dwellings.length,6);
  const econ=readBdl({results:[{id:'72305',values:[{year:'2025',val:1}]},{id:'60530',values:[{year:'2024',val:1534},{year:'2025',val:1583}]},{id:'1725023',values:[{year:'2025',val:1152.88}]}]},'X');
  assert.deepEqual(econ.businesses,[{year:'2024',val:1534},{year:'2025',val:1583}]);assert.deepEqual(econ.investment,[{year:'2025',val:1152.88}]);assert.equal(econ.newBusinesses,undefined);
});
test('OpenStreetMap gives the road number and the nearest everyday places',()=>{
  const ring:[number,number][]=[[500000,500000],[500020,500000],[500020,500020],[500000,500020]];
  const ll=(e:number,n:number)=>{const [lon,lat]=geo([e,n]);return {lat,lon};};
  const osm=readOsm([
    {type:'way',tags:{highway:'tertiary',name:'Lesznowska',ref:'4105W'},geometry:[ll(500030,499990),ll(500030,500040)]},
    {type:'node',tags:{amenity:'school',name:'SP 1'},...ll(500300,500010)},
    {type:'node',tags:{amenity:'school',name:'SP 2'},...ll(501000,500010)},
    {type:'node',tags:{shop:'convenience'},...ll(500120,500010)},
  ],ring);
  assert.equal(osm.road?.ref,'4105W');
  assert.deepEqual(osm.amenities?.map(a=>[a.kind,a.name]),[['szkoła','SP 1'],['sklep spożywczy',undefined]]);
});
test('nearby features carry the compass direction from the parcel; the report says it in words and never claims absence the backup map cannot see',async()=>{
  const ring:[number,number][]=[[500000,500000],[500020,500000],[500020,500020],[500000,500020]];
  const ll=(e:number,n:number)=>{const [lon,lat]=geo([e,n]);return {lat,lon};};
  const osm=readOsm([
    {type:'way',tags:{landuse:'forest'},geometry:[ll(500010,500300),ll(500050,500400)]},
    {type:'way',tags:{waterway:'river',name:'Rokitnica'},geometry:[ll(499700,499990),ll(499700,500050)]},
    {type:'node',tags:{amenity:'school',name:'SP 1'},...ll(500300,500010)},
  ],ring);
  assert.ok(Math.abs(osm.forest!.bearing!-0)<=10,'forest north, got '+osm.forest!.bearing);
  assert.ok(Math.abs(osm.water!.bearing!-270)<=10,'river west, got '+osm.water!.bearing);
  const {insightFacts,insightSections}=await import('../public/core/report-insights.ts');
  const {parseScene}=await import('../public/core/scene.ts');
  const scene=parseScene({plot:[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}]});
  const insights={retrievedAt:'2026-11-28T10:00:00Z',osm:{...osm,source:'tiles' as const},drives:[],prices:{status:'none' as const,radius:1500,count:0,sales:[]},listings:{status:'none' as const,searched:[],items:[]},
    stats:{unit:'Błonie',population:[{year:'2020',val:22108},{year:'2025',val:22680}],dwellings:[{year:'2020',val:218},{year:'2025',val:255}],migration:[],buildMonths:[{year:'2025',val:36.7}]}};
  const empty={status:'none' as const,features:[]},layers=Object.fromEntries(['cadastre','planning','utilities','environment','flood','groundwater','landslides','mining','wells','heritage'].map(id=>[id,empty]));
  const c={scene,lang:'pl' as const,area:400,buildable:100,coverage:0,buildings:0,failing:0,site:{layers,networkDistances:{},ortho:{captures:[]},insights} as never};
  const html=insightSections(c,insightFacts(c));
  assert.match(html,/bez nazwy w OpenStreetMap, \d+ m na północ/);
  assert.match(html,/Rokitnica \(rzeka\), \d+ m na zachód/);
  assert.match(html,/Przedszkole<\/td><td>brak danych tym razem/);
  assert.match(html,/<tr><td>Mieszkańcy<\/td><td class="num"><b>22\s680<\/b> <small>2025<\/small><\/td><td><svg class="spark"[^]*?<\/svg><\/td><td class="chg good"><b>↑ \+2,6%<\/b><br><small>2020–2025<\/small>/);
  assert.doesNotMatch(html,/Saldo migracji|Czas budowy domu/,'a series with fewer than 2 years gets no row');
  const {trendSummary}=await import('../public/core/report-insights.ts');
  assert.equal(trendSummary({...c,site:undefined} as never,insightFacts({...c,site:undefined} as never)),'');
  const inv=[2015,2016,2017,2018,2019,2020].map((y,i)=>({year:String(y),val:[100,200,300,400,500,600][i]}));
  const rich={...c,site:{layers,networkDistances:{},ortho:{captures:[]},insights:{...insights,prices:{status:'ok' as const,radius:1500,count:5,median:310,q1:250,q3:400,estimate:296000,basis:'year' as const,sales:[],trend:[{year:2023,count:2,median:900},{year:2024,count:4,median:200},{year:2025,count:5,median:300}]},stats:{...insights.stats,investment:inv}}} as never};
  const glance=trendSummary(rich,insightFacts(rich));
  assert.match(glance,/Cena gruntu<\/small><b>310 zł\/m²<\/b><em>↑ \+50% · 2024–2025/,'the tile shows the section\'s price; a 2-sale year does not start the trend');
  assert.match(insightSections(rich,insightFacts(rich)),/Cena dziś \(akty notarialne\)<\/small><b>310 zł\/m²<\/b><em>mediana · 5 transakcji z bieżącego roku/,'the card shows the same price as the tile');
  assert.match(glance,/Mieszkańcy<\/small><b>22\s680<\/b><em>↑ \+2,6% · 2020–2025/);
  assert.match(glance,/<b>500 zł<\/b><em>↑ \+150% · 2015–2017 → 2018–2020/,'investment compares 3-year averages');
  assert.doesNotMatch(glance,/Cena domu/);
  // Yearly flows compare 3-year averages; fewer closed businesses is good news, more is not.
  const closed=[2015,2016,2017,2018,2019,2020].map((y,i)=>({year:String(y),val:[50,50,50,80,80,80][i]}));
  const flows={...rich,site:{...(rich as {site:object}).site,insights:{...(rich as {site:{insights:object}}).site.insights,stats:{...insights.stats,investment:inv,closedBusinesses:closed}}}} as never;
  const table=insightSections(flows,insightFacts(flows));
  assert.match(table,/Inwestycje gminy na mieszkańca \(zł rocznie\)<\/td><td class="num"><b>500<\/b> <small>śr\. 2018–2020<\/small>[^]*?class="chg good"><b>↑ \+150,0%<\/b><br><small>2015–2017 → 2018–2020/);
  assert.match(table,/Wykreślone firmy rocznie, na 10 tys\.<\/td>[^]*?class="chg bad"><b>↑ \+60,0%/);
  const risky={...c,site:{layers,networkDistances:{},ortho:{captures:[]},insights:{...insights,osm:{...insights.osm,zones:[{kind:'cmentarz',name:'Parafialny',distance:60}]},motion:{status:'found' as const,mmPerYear:-7},asbestos:{status:'found' as const,count:2,nearest:0,onParcel:true},forestStand:{status:'found' as const,distance:5,species:'SO'},geology:{status:'found' as const,conditions:'Warunki budowlane dobre',unit:'Piaski'},
    pog:{status:'found' as const,adopted:false,zones:[{layer:'Strefa Planistyczna',title:'SJ - strefa wielofunkcyjna',fields:{'Maksymalna wysokość zabudowy':'12.0','Maksymalny udział powierzchni zabudowy':'30.0'}}]}}} as never};
  const rf=insightFacts(risky),titles=rf.risks.map(r=>r.title).join(' | ');
  assert.match(titles,/Cmentarz 60 m od działki/);assert.match(titles,/Teren osiada 7 mm\/rok/);assert.match(titles,/Azbest na działce/);
  assert.ok(rf.checks.some(x=>/Plan ogólny gminy \(projekt\): SJ/.test(x)));
  const all=insightSections(risky,rf);
  assert.match(all,/Plan ogólny gminy \(POG\)[\s\S]*Maks\. wysokość zabudowy<\/td><td>12 m/);
  assert.match(all,/Las \(Bank Danych o Lasach\)<\/td><td>5 m · sosna/);
  assert.match(all,/Ruch terenu 2016–2020<\/td><td>-7 mm\/rok/);
  const withSchools={...risky,site:{...(risky as {site:object}).site,insights:{...(risky as {site:{insights:object}}).site.insights,schools:{status:'found' as const,primary:[{name:'SP 1',kind:'Szkoła podstawowa',distance:420,nonPublic:true}],kindergartens:[]}}}} as never;
  const daily=insightSections(withSchools,insightFacts(withSchools));
  assert.match(daily,/Szkoła podstawowa<\/td><td>SP 1 \(niepubliczna\), 420 m/);
  assert.match(daily,/Przedszkole<\/td><td>brak w rejestrze dla powiatu/);
  assert.match(daily,/Rejestr Szkół i Placówek Oświatowych RSPO/);
  const withAds={...risky,site:{...(risky as {site:object}).site,insights:{...(risky as {site:{insights:object}}).site.insights,homes:{houses:{status:'ok' as const,count:5,median:800000,q1:700000,q3:900000,trend:[],sales:[]},flats:{status:'none' as const,count:0,trend:[],sales:[]}},
    homeListings:{houses:{status:'ok' as const,count:2,medianPrice:1000000,medianPerM2:6000,items:[{source:'OLX' as const,title:'Dom 150 m²',url:'https://www.olx.pl/d/oferta/x.html',price:900000,area:150,perM2:6000,place:'Błonie',distance:1200}]},flats:{status:'error' as const,count:0,items:[]}}}}} as never;
  const ads=insightSections(withAds,insightFacts(withAds));
  assert.match(ads,/Ceny w okolicy[\s\S]*id="t-houses">Domy<\/h3><section class="cards"><div class="card"><small>Cena dziś \(akty notarialne\)<\/small><b>800\s000 zł[\s\S]*Cena ofertowa \(ogłoszenia\)<\/small><b>1\s000\s000 zł<\/b><em>mediana · 2 ogłoszeń · \+25% wobec aktów/);
  assert.doesNotMatch(ads,/Weryfikacja rynkowa/,'plot listings sit with the plot prices');
  assert.match(ads,/<a href="https:\/\/www\.olx\.pl\/d\/oferta\/x\.html">Dom 150 m²<\/a><br><small>OLX · Błonie · 1\s?200 m/);
  assert.match(ads,/id="t-flats">Mieszkania<\/h3><p>Brak transakcji mieszkaniami w rejestrze cen w okolicy\. Portale ogłoszeniowe nie odpowiedziały\.<\/p>/);
});

// Shapes served on 2026-12-02 by GUGiK UUG, PRG WFS, Open-Meteo archive and IMGW hydro (trimmed).
test('address, town limits, climate and river gauge are read as given and refuse empty answers',async()=>{
  assert.deepEqual(readAddress('{"results":{"1":{"city":"Piaseczno","street":"Jana Pawła II","number":"11","code":"05-500","distance":"8.93"}}}'),{status:'found',city:'Piaseczno',number:'11',street:'Jana Pawła II',postcode:'05-500',distance:9});
  assert.deepEqual(readAddress('{"results":{}}'),{status:'none'});
  assert.deepEqual(readTown('<wfs:FeatureCollection numberMatched="1"><wfs:member><ms:A04_Granice_miast><ms:JPT_NAZWA_>Piaseczno - miasto</ms:JPT_NAZWA_></ms:A04_Granice_miast></wfs:member></wfs:FeatureCollection>'),{status:'found',name:'Piaseczno'});
  assert.deepEqual(readTown('<wfs:FeatureCollection numberMatched="0"></wfs:FeatureCollection>'),{status:'none'});
  assert.throws(()=>readTown('<ServiceExceptionReport/>'));
  const days=730,time=Array.from({length:days},(_,i)=>new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10));
  const c=readClimate({daily:{time,temperature_2m_min:time.map((_,i)=>i%10===0?-3:5),precipitation_sum:time.map(()=>2),snowfall_sum:time.map((_,i)=>i%73===0?10:0),wind_gusts_10m_max:time.map((_,i)=>i===5?101.4:40)}});
  assert.deepEqual(c,{years:'2024–2025',frostDays:37,rainMm:731,snowCm:50,maxGustKmh:101});
  assert.throws(()=>readClimate({daily:{time:[]}}));
  const at=geographicPoint([500000,500000]),near=geographicPoint([503000,500000]),far=geographicPoint([520000,500000]);
  const st=(name:string,[lon,lat]:[number,number],level:string|null)=>({stacja:name,rzeka:'Jeziorka',lon:String(lon),lat:String(lat),stan_wody:level,stan_ostrzegawczy:'300',stan_alarmowy:'350',stan_wody_data_pomiaru:'2026-12-02 16:20:00'});
  assert.deepEqual(readRiver([st('Daleko',far,'100'),st('Bez odczytu',at,null),st('Piaseczno',near,'310')],[500000,500000]),{status:'found',station:'Piaseczno',river:'Jeziorka',distance:3000,level:310,warning:300,alarm:350,at:'2026-12-02 16:20:00'});
  assert.deepEqual(readRiver([st('Daleko',far,'100')],[500000,500000]),{status:'none'});
  // The report: town limits lift the farmland conversion risk; climate, address, gauge and network shares are shown.
  const {insightFacts,insightSections}=await import('../public/core/report-insights.ts');
  const scene=parseScene({plot:[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:0,y:20}]});
  const empty={status:'none' as const,features:[]},layers={...Object.fromEntries(['planning','utilities','environment','flood','groundwater','landslides','mining','wells','heritage'].map(id=>[id,empty])),cadastre:{status:'found',features:[{attrs:{'Oznaczenie użytku':'RIIIa'}}]}};
  const insights={retrievedAt:'2026-12-02T10:00:00Z',osm:{status:'ok' as const,powerLines:[],nuisance:[]},drives:[],prices:{status:'none' as const,radius:1500,count:0,sales:[]},listings:{status:'none' as const,searched:[],items:[]},
    address:readAddress('{"results":{"1":{"city":"Piaseczno","street":"Jana Pawła II","number":"11","code":"05-500","distance":"8.93"}}}'),town:{status:'found' as const,name:'Piaseczno'},climate:c,river:{status:'found' as const,station:'Piaseczno',river:'Jeziorka',distance:3000,level:310,warning:300,alarm:350,at:'2026-12-02 16:20:00'},
    stats:{unit:'Piaseczno',population:[{year:'2020',val:1},{year:'2025',val:1}],dwellings:[],migration:[],buildMonths:[],sewer:[{year:'2020',val:80.1},{year:'2025',val:87.6}]}};
  const ctx={scene,lang:'pl' as const,area:400,buildable:100,coverage:0,buildings:0,failing:0,site:{layers,networkDistances:{},ortho:{captures:[]},insights} as never};
  const f=insightFacts(ctx),html=insightSections(ctx,f);
  assert.ok(!f.risks.some(r=>/klas I–III/.test(r.title)),'no farmland risk inside town limits');
  assert.ok(f.strengths.some(r=>/w granicach miasta Piaseczno/.test(r.title)));
  assert.ok(f.risks.some(r=>/stanu ostrzegawczego: Piaseczno/.test(r.title)),'gauge above warning is a risk');
  assert.match(html,/Najbliższy adres<\/td><td>Jana Pawła II 11, 05-500 Piaseczno \(9 m\)/);
  assert.match(html,/niewymagane w granicach miasta/);
  assert.match(html,/Dni z przymrozkiem w roku[^<]*<\/td><td>37<\/td>[\s\S]*Najsilniejszy poryw wiatru<\/td><td>101 km\/h/);
  assert.match(html,/Mieszkańcy z kanalizacją \(%\)<\/td><td class="num"><b>87,6<\/b>[\s\S]*?↑ \+7,5 p\.p\./);
  assert.match(html,/Wodowskaz \(IMGW\)<\/td><td>Piaseczno – Jeziorka, 3,0 km: 310 cm, ostrzegawczy 300, alarmowy 350/);
});
