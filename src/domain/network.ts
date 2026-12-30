/**
 * A tiny, fictional IP geolocation table. Every public address comes from the documentation ranges
 * (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32), so no real network is named.
 */
import type { IpClass } from './types';

export interface Place {
  city: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
}

export const PLACES = {
  asheville: { city: 'Asheville', region: 'NC', country: 'US', lat: 35.5951, lon: -82.5515 },
  charlotte: { city: 'Charlotte', region: 'NC', country: 'US', lat: 35.2271, lon: -80.8431 },
  durham: { city: 'Durham', region: 'NC', country: 'US', lat: 35.994, lon: -78.8986 },
  greenville: { city: 'Greenville', region: 'SC', country: 'US', lat: 34.8526, lon: -82.394 },
  knoxville: { city: 'Knoxville', region: 'TN', country: 'US', lat: 35.9606, lon: -83.9207 },
  roanoke: { city: 'Roanoke', region: 'VA', country: 'US', lat: 37.271, lon: -79.9414 },
  chattanooga: { city: 'Chattanooga', region: 'TN', country: 'US', lat: 35.0456, lon: -85.3097 },
  spartanburg: { city: 'Spartanburg', region: 'SC', country: 'US', lat: 34.9496, lon: -81.932 },
  boone: { city: 'Boone', region: 'NC', country: 'US', lat: 36.2168, lon: -81.6746 },
  raleigh: { city: 'Raleigh', region: 'NC', country: 'US', lat: 35.7796, lon: -78.6382 },
  atlanta: { city: 'Atlanta', region: 'GA', country: 'US', lat: 33.749, lon: -84.388 },
  columbia: { city: 'Columbia', region: 'SC', country: 'US', lat: 34.0007, lon: -81.0348 },
  richmond: { city: 'Richmond', region: 'VA', country: 'US', lat: 37.5407, lon: -77.436 },
  greensboro: { city: 'Greensboro', region: 'NC', country: 'US', lat: 36.0726, lon: -79.792 },
  ashburn: { city: 'Ashburn', region: 'VA', country: 'US', lat: 39.0438, lon: -77.4874 },
  denver: { city: 'Denver', region: 'CO', country: 'US', lat: 39.7392, lon: -104.9903 },
  toronto: { city: 'Toronto', region: 'ON', country: 'CA', lat: 43.6532, lon: -79.3832 },
  amsterdam: { city: 'Amsterdam', region: 'NH', country: 'NL', lat: 52.3676, lon: 4.9041 },
  bucharest: { city: 'Bucharest', region: 'B', country: 'RO', lat: 44.4268, lon: 26.1025 },
  frankfurt: { city: 'Frankfurt', region: 'HE', country: 'DE', lat: 50.1109, lon: 8.6821 },
  saopaulo: { city: 'Sao Paulo', region: 'SP', country: 'BR', lat: -23.5505, lon: -46.6333 },
  singapore: { city: 'Singapore', region: 'SG', country: 'SG', lat: 1.3521, lon: 103.8198 },
} as const satisfies Record<string, Place>;

export type PlaceKey = keyof typeof PLACES;

/** Where an event came from: an address plus its geolocation and owner. */
export interface Spot {
  ip: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  isp: string;
  ip_class: IpClass;
}

export function spot(ip: string, where: PlaceKey, isp: string, ipClass: IpClass): Spot {
  const p = PLACES[where];
  return { ip, city: p.city, country: p.country, lat: p.lat, lon: p.lon, isp, ip_class: ipClass };
}

/** Clinic locations and the place key of each. */
export const CLINICS: readonly { name: string; place: PlaceKey }[] = [
  { name: 'Asheville HQ', place: 'asheville' },
  { name: 'Charlotte', place: 'charlotte' },
  { name: 'Durham', place: 'durham' },
  { name: 'Greenville SC', place: 'greenville' },
  { name: 'Knoxville', place: 'knoxville' },
  { name: 'Roanoke', place: 'roanoke' },
  { name: 'Chattanooga', place: 'chattanooga' },
  { name: 'Spartanburg', place: 'spartanburg' },
  { name: 'Boone', place: 'boone' },
];

export const REMOTE_PLACES: readonly PlaceKey[] = ['raleigh', 'atlanta', 'columbia', 'richmond'];

export function officeSpot(location: string): Spot {
  const idx = CLINICS.findIndex((c) => c.name === location);
  const clinic = CLINICS[idx] ?? CLINICS[0];
  if (!clinic) throw new Error('no clinics');
  return spot(`192.0.2.${11 + Math.max(0, idx)}`, clinic.place, 'Cedarline Health clinic network', 'office');
}

export const VPN_EGRESS = spot('192.0.2.200', 'ashburn', 'Cedarline VPN egress', 'vpn');
export const VENDOR_OFFICE = spot('192.0.2.150', 'greensboro', 'Bluestone IT Partners', 'office');

const ISPS = [
  'Blue Ridge Fiber',
  'Piedmont Cable',
  'Carolina Broadband',
  'Appalachian Telecom',
  'Southline Internet',
];

/** Home broadband for the nth person (198.51.100.1 to .180). */
export function homeSpot(n: number, where: PlaceKey): Spot {
  if (n < 0 || n >= 180) throw new Error('home address pool exhausted');
  return spot(`198.51.100.${n + 1}`, where, ISPS[n % ISPS.length] as string, 'residential');
}

/** Phone on mobile data for the nth person. */
export function mobileSpot(n: number, where: PlaceKey): Spot {
  return spot(`2001:db8:4c::${(n + 1).toString(16)}`, where, 'Southeast Wireless', 'mobile');
}

/** Addresses used by the planted stories (attackers, hotels). */
export const STORY_SPOTS = {
  spray: spot('203.0.113.77', 'amsterdam', 'Kestrel VPS', 'hosting'),
  travel: spot('198.51.100.201', 'bucharest', 'Danube Hosting', 'hosting'),
  fatigue: spot('203.0.113.140', 'frankfurt', 'Mainline Hosting', 'hosting'),
  phish: spot('203.0.113.66', 'saopaulo', 'Atlantica Cloud', 'hosting'),
  msp: spot('203.0.113.9', 'singapore', 'Straits Compute', 'hosting'),
  toronto: spot('203.0.113.210', 'toronto', 'Harbourfront Hotel Wi-Fi', 'hotel'),
  denver: spot('203.0.113.220', 'denver', 'Front Range Inn Wi-Fi', 'hotel'),
} as const;
