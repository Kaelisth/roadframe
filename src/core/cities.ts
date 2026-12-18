import { starts } from '../data/norway/alignment.json'
import { MAX_MERCATOR_LAT, SPAWN } from './geo'

/** The sign of the lateral offset from a road's direction of travel. */
export type DriveSide = 1 | -1

export type CircuitId='monaco'|'rainbow'|'shibaura'
export type BayCircuit=Exclude<CircuitId,'monaco'>

export interface Destination {
  readonly id: string
  readonly city: string
  readonly district: string
  readonly country: string
  readonly countryCode: string
  readonly lat: number
  readonly lon: number
  readonly driveSide: DriveSide
  readonly heading?:number
  /** Alternate drop within a district, sharing its map and travel stamps. */
  readonly stop?:string
  readonly laneOffset?:number
  /** A closed road event is distinct from the public city below it. */
  readonly circuit?:CircuitId
}

export const DESTINATIONS: readonly Destination[] = [
  { id: 'tokyo', city: 'Tokyo', district: 'Shibuya', country: 'Japan', countryCode: 'JP',
    ...SPAWN, driveSide: 1 },
  { id: 'san-francisco', city: 'San Francisco', district: 'Financial District', country: 'United States', countryCode: 'US',
    lat: 37.7913, lon: -122.4014, driveSide: -1 },
  { id: 'new-york', city: 'New York', district: 'Manhattan', country: 'United States', countryCode: 'US',
    lat: 40.7580, lon: -73.9855, driveSide: -1 },
  { id: 'paris', city: 'Paris', district: 'Arc de Triomphe', country: 'France', countryCode: 'FR',
    lat: 48.8738, lon: 2.2950, driveSide: -1 },
]

export function customDestination(lat: number, lon: number, driveSide: DriveSide = -1): Destination | null {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null
  // Polar latitudes project to the northernmost/southernmost Mercator tile.
  return { id: 'custom', city: 'Coordinates', district: 'Custom location', country: '', countryCode: '',
    lat: Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)), lon, driveSide }
}

/** Optional scenic departures. Headings are clockwise from true north. Each
 * point is on a rendered carriageway; RoadConstraint is still authoritative. */
export const EXCURSIONS:readonly Destination[]=[
  { id:'gate',city:'San Francisco',district:'Golden Gate Bridge',country:'United States',countryCode:'US',
    lat:37.81157,lon:-122.47755,driveSide:-1,heading:-.092 },
  { id:'fuji',city:'Fujikawaguchiko',district:'Lake Kawaguchi',country:'Japan',countryCode:'JP',
    lat:35.5129363,lon:138.7656247,driveSide:1,heading:3.766 },
  { id:'eiffel',city:'Paris',district:'Eiffel Tower',country:'France',countryCode:'FR',
    lat:48.8600083,lon:2.2916235,driveSide:-1,heading:2.34 },
  { id:'brooklyn',city:'New York',district:'Brooklyn Bridge',country:'United States',countryCode:'US',
    lat:40.703236,lon:-73.993116,driveSide:-1,heading:-.761 },
  { id:'tokyo-tower',city:'Tokyo',district:'Tokyo Tower',country:'Japan',countryCode:'JP',
    lat:35.6560136,lon:139.7458275,driveSide:1,heading:.05 },
]
export const ROAD_TRIPS:readonly Destination[]=[
  { id:'bixby',city:'Big Sur',district:'Bixby Creek Bridge',country:'United States',countryCode:'US',
    lat:36.37297168,lon:-121.90391101,driveSide:-1,heading:1.977,laneOffset:-1.74 },
  { id:'iroha',city:'Nikkō',district:'Irohazaka',country:'Japan',countryCode:'JP',
    lat:36.74489369,lon:139.50788674,driveSide:1,heading:1.071 },
  { id:'monument',city:'Monument Valley',district:'US Route 163',country:'United States',countryCode:'US',
    lat:37.10246842,lon:-109.98931622,driveSide:-1,heading:4.01260135,laneOffset:-1.77 },
  { id:'furka',city:'Furka Pass',district:'Hôtel Belvédère',country:'Switzerland',countryCode:'CH',
    lat:46.57637126,lon:8.38856973,driveSide:-1,heading:-.81,laneOffset:-1.42 },
]
export const CIRCUITS:readonly Destination[]=[
  {id:'monaco',city:'Monaco',district:'Harbour circuit',country:'Monaco',countryCode:'MC',
    lat:43.7350269,lon:7.4212652,heading:-.08991,driveSide:-1,circuit:'monaco'},
]
export const ATLANTIC:Destination={
  id:'atlantic',city:'Atlantic Road',district:'Storseisund Bridge',country:'Norway',countryCode:'NO',
  driveSide:-1,laneOffset:-1.57,...starts.atlantic,
}
export const OSM_DISTRICTS=[...DESTINATIONS,...EXCURSIONS,...ROAD_TRIPS,...CIRCUITS]
export const DEPARTURES=[...OSM_DISTRICTS,ATLANTIC]

export const BAY_CIRCUITS:readonly Destination[]=[
  {...EXCURSIONS[4],stop:'rainbow',circuit:'rainbow',district:'Rainbow Express',
    lat:35.63500424,lon:139.76796642,heading:-1.22648},
  {...EXCURSIONS[4],stop:'shibaura',circuit:'shibaura',district:'Shibaura Spiral',
    lat:35.63651864,lon:139.75755829,heading:-2.48734},
]

export const STREET_STARTS:readonly Destination[]=[
  ...BAY_CIRCUITS,
  {...DESTINATIONS[0],stop:'shuto',district:'Shibuya Route 3',lat:35.65814285,lon:139.70440236,heading:-1.6449,laneOffset:1.62},
  {...DESTINATIONS[0],stop:'meiji',district:'Meiji-dōri',lat:35.66025458,lon:139.70237338,heading:3.0819,laneOffset:-.92},
  {...ATLANTIC,stop:'vevang',district:'Vevang',...starts.vevang},
  {...ATLANTIC,stop:'karvag',district:'Kårvåg',...starts.karvag},
  {...CIRCUITS[0],stop:'monte-carlo',district:'Monte Carlo',circuit:undefined,lat:43.739476,lon:7.427199,heading:.66},
  {...ROAD_TRIPS[0],stop:'rocky-creek',district:'Rocky Creek Bridge',lat:36.38063097,lon:-121.90121765,heading:3.659},
  {...ROAD_TRIPS[3],stop:'belvedere',district:'Glacier terrace',lat:46.57718055,lon:8.3878588,heading:2.409,laneOffset:0},
  {...ROAD_TRIPS[3],stop:'gletsch',district:'Gletsch',lat:46.56229392,lon:8.36160655,heading:1.0601},
  {...EXCURSIONS[1],stop:'tenjo',district:'Tenjō waterfront',lat:35.5034666,lon:138.77023246,heading:.98757,laneOffset:1.82},
  {...EXCURSIONS[3],stop:'manhattan-bridge',district:'Manhattan Bridge',lat:40.70197181,lon:-73.98753402,heading:-.39865,laneOffset:-1.74},
  {...DESTINATIONS[1],stop:'bay-bridge',district:'Bay Bridge',lat:37.80721991,lon:-122.36816332,heading:-2.43916},
  {...DESTINATIONS[1],stop:'skyway',district:'Oakland Skyway',lat:37.82204565,lon:-122.32944746,heading:-1.69257},
  {...DESTINATIONS[1],stop:'eastbound',district:'Lower deck',lat:37.78750879,lon:-122.38927809,heading:.70243},
  {...DESTINATIONS[1],stop:'embarcadero',district:'Embarcadero',lat:37.79423786,lon:-122.39289952,heading:-.71004,laneOffset:-1.73},
  {...DESTINATIONS[1],stop:'hyde',district:'Hyde Street',lat:37.79280097,lon:-122.41777211,heading:-.15789,laneOffset:-1.35},
  {...DESTINATIONS[1],stop:'nob-hill',district:'Nob Hill',lat:37.79212018,lon:-122.40861746,heading:1.4117,laneOffset:-4.96},
]

export function departureByName(code:string|null){
  return DEPARTURES.find(d=>d.id===code)??STREET_STARTS.find(d=>d.stop===code)
}
