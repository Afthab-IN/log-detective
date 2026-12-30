/** Cedarline Health's directory: 162 fictional staff plus a vendor account, built the same way from a fixed seed every time. */
import { CLINICS, REMOTE_PLACES, type PlaceKey } from './network';
import { createRng } from './prng';
import type { Person } from './types';

export const DOMAIN = 'cedarlinehealth.example';

export interface StaffMember extends Person {
  /** Where they usually are: clinic city or, for the remote team, home city. */
  home: PlaceKey;
  /** Index into the home and mobile address pools. */
  slot: number;
  /** Device they normally use. */
  workDevice: string;
  phone: string;
}

/** Fixed members of the cast who appear in the planted stories and the benign look-alikes. */
interface CastMember {
  first: string;
  last: string;
  title: string;
  dept: string;
  location: string;
  status?: Person['status'];
  lastDay?: string;
  admin?: boolean;
  home?: PlaceKey;
}

const CAST: readonly CastMember[] = [
  { first: 'Noor', last: 'Haddad', title: 'IT Manager', dept: 'IT', location: 'Asheville HQ', admin: true },
  {
    first: 'Jonah',
    last: 'Reyes',
    title: 'Systems Administrator',
    dept: 'IT',
    location: 'Asheville HQ',
    admin: true,
  },
  {
    first: 'Mei',
    last: 'Okafor',
    title: 'Security and Compliance Analyst',
    dept: 'IT',
    location: 'Asheville HQ',
    admin: true,
  },
  {
    first: 'Dana',
    last: 'Whitfield',
    title: 'Front Desk Coordinator',
    dept: 'Front Desk',
    location: 'Greenville SC',
  },
  {
    first: 'Marcus',
    last: 'Bell',
    title: 'Care Coordinator',
    dept: 'Care Coordination',
    location: 'Charlotte',
  },
  {
    first: 'Priya',
    last: 'Raman',
    title: 'Revenue Cycle Analyst',
    dept: 'Billing & Revenue Cycle',
    location: 'Remote',
    home: 'raleigh',
  },
  {
    first: 'Tomás',
    last: 'Herrera',
    title: 'Accounts Payable Specialist',
    dept: 'Finance',
    location: 'Asheville HQ',
  },
  {
    first: 'Gregory',
    last: 'Hale',
    title: 'Billing Specialist',
    dept: 'Billing & Revenue Cycle',
    location: 'Asheville HQ',
    status: 'leaver',
    lastDay: '2026-12-23',
  },
  { first: 'Leon', last: 'Fischer', title: 'Medical Assistant', dept: 'Clinical', location: 'Durham' },
  { first: 'Amara', last: 'Nwosu', title: 'Physician', dept: 'Clinical', location: 'Knoxville' },
  { first: 'Elena', last: 'Vasquez', title: 'Physician', dept: 'Clinical', location: 'Charlotte' },
  { first: 'Kofi', last: 'Mensah', title: 'Care Coordinator', dept: 'Care Coordination', location: 'Durham' },
  { first: 'Rosa', last: 'Delgado', title: 'HR Generalist', dept: 'HR', location: 'Asheville HQ' },
];

const FIRST = [
  'Aaliyah',
  'Abdul',
  'Adaeze',
  'Aiko',
  'Alejandro',
  'Amir',
  'Ana',
  'Anika',
  'Arjun',
  'Beatriz',
  'Bilal',
  'Brooke',
  'Caleb',
  'Camila',
  'Chen',
  'Chiara',
  'Darius',
  'Deepa',
  'Diego',
  'Eamon',
  'Ebony',
  'Elif',
  'Emeka',
  'Esther',
  'Farah',
  'Felipe',
  'Fiona',
  'Gabriel',
  'Grace',
  'Hana',
  'Hassan',
  'Imani',
  'Ingrid',
  'Isaac',
  'Jada',
  'Jamal',
  'Javier',
  'Jin',
  'Joaquin',
  'Kaito',
  'Keisha',
  'Kiran',
  'Lakshmi',
  'Lars',
  'Leila',
  'Lucia',
  'Malik',
  'Mariana',
  'Mateo',
  'Maya',
  'Mohammed',
  'Nadia',
  'Naomi',
  'Nikhil',
  'Olga',
  'Omar',
  'Paloma',
  'Quentin',
  'Rafael',
  'Ravi',
  'Rhea',
  'Ruth',
  'Samir',
  'Sana',
  'Sean',
  'Sofia',
  'Tariq',
  'Tessa',
  'Thanh',
  'Tobias',
  'Valentina',
  'Vikram',
  'Wanjiru',
  'Wesley',
  'Xavier',
  'Yara',
  'Yusuf',
  'Zainab',
  'Zoe',
  'Hollis',
  'Marisol',
  'Desmond',
  'Ines',
  'Calvin',
];

const LAST = [
  'Abernathy',
  'Achebe',
  'Alvarez',
  'Banerjee',
  'Barros',
  'Benedetti',
  'Brandt',
  'Calloway',
  'Castillo',
  'Chowdhury',
  'Coleman',
  'Dalton',
  'Diallo',
  'Dubois',
  'Eriksen',
  'Esposito',
  'Farouk',
  'Fitzgerald',
  'Garza',
  'Greer',
  'Gutierrez',
  'Hamid',
  'Harlow',
  'Hoang',
  'Ibarra',
  'Iyer',
  'Jansen',
  'Jefferson',
  'Kamara',
  'Kapoor',
  'Kowalski',
  'Lindqvist',
  'Lowery',
  'Maddox',
  'Mahmoud',
  'Marchetti',
  'McAllister',
  'Medina',
  'Montgomery',
  'Nakamura',
  'Navarro',
  'Ndiaye',
  'Novak',
  'Obi',
  'Ochoa',
  'Oyelaran',
  'Pacheco',
  'Park',
  'Petrov',
  'Pham',
  'Quintero',
  'Rahman',
  'Rasmussen',
  'Rivera',
  'Rosales',
  'Saito',
  'Salazar',
  'Sandoval',
  'Shah',
  'Sinclair',
  'Soto',
  'Strand',
  'Suleiman',
  'Takahashi',
  'Thornton',
  'Torres',
  'Underwood',
  'Valdez',
  'Varga',
  'Velasquez',
  'Wallace',
  'Whitaker',
  'Yamamoto',
  'Yilmaz',
  'Zamora',
  'Zhou',
  'Ashby',
  'Kincaid',
  'Ostrowski',
  'Prescott',
];

/** Department sizes (162 in total) and job titles. */
const SHAPE: readonly { dept: string; count: number; titles: readonly string[]; hq?: boolean }[] = [
  {
    dept: 'Leadership',
    count: 5,
    titles: [
      'Chief Executive Officer',
      'Chief Operating Officer',
      'Chief Financial Officer',
      'Chief Medical Officer',
      'Director of Compliance',
    ],
    hq: true,
  },
  { dept: 'IT', count: 3, titles: [], hq: true },
  {
    dept: 'HR',
    count: 5,
    titles: ['HR Generalist', 'Benefits Specialist', 'Recruiter', 'HR Director', 'Payroll Specialist'],
    hq: true,
  },
  {
    dept: 'Finance',
    count: 6,
    titles: ['Staff Accountant', 'Controller', 'Accounts Payable Specialist', 'Financial Analyst'],
    hq: true,
  },
  {
    dept: 'Billing & Revenue Cycle',
    count: 20,
    titles: [
      'Billing Specialist',
      'Coding Specialist',
      'Revenue Cycle Analyst',
      'Claims Specialist',
      'Billing Supervisor',
    ],
  },
  {
    dept: 'Care Coordination',
    count: 12,
    titles: ['Care Coordinator', 'Referral Coordinator', 'Social Worker'],
  },
  {
    dept: 'Front Desk',
    count: 27,
    titles: ['Front Desk Coordinator', 'Patient Access Representative', 'Scheduler'],
  },
  { dept: 'Clinical', count: 84, titles: ['Physician', 'Nurse', 'Medical Assistant'] },
];

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

export function upnFor(first: string, last: string, taken: Set<string>): string {
  const base = `${ascii(first).charAt(0)}${ascii(last)}`;
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) candidate = `${base}${n}`;
  taken.add(candidate);
  return `${candidate}@${DOMAIN}`;
}

export const upnLocal = (upn: string) => upn.split('@')[0] ?? upn;

export function buildDirectory(seed = 1214): StaffMember[] {
  const rng = createRng(seed);
  const taken = new Set<string>();
  const usedNames = new Set<string>();
  const staff: StaffMember[] = [];
  let slot = 0;

  const add = (
    p: Omit<StaffMember, 'upn' | 'name' | 'slot' | 'home' | 'workDevice' | 'phone'> & {
      first: string;
      last: string;
      homeAt?: PlaceKey;
    },
  ) => {
    const { first, last, homeAt, ...rest } = p;
    const remote = rest.location === 'Remote';
    const usual: PlaceKey = remote
      ? (REMOTE_PLACES[slot % REMOTE_PLACES.length] as PlaceKey)
      : (CLINICS.find((c) => c.name === rest.location)?.place ?? 'asheville');
    const home = homeAt ?? usual;
    const member: StaffMember = {
      ...rest,
      name: `${first} ${last}`,
      upn: upnFor(first, last, taken),
      home,
      slot,
      workDevice: rng.weighted([
        ['Windows workstation', 6],
        ['macOS laptop', 2],
        ['Windows laptop', 3],
      ] as const),
      phone: rng.chance(0.55) ? 'iOS mobile' : 'Android mobile',
    };
    usedNames.add(member.name);
    staff.push(member);
    slot++;
  };

  // The fixed cast first, so their account names are stable.
  for (const c of CAST) {
    add({
      first: c.first,
      last: c.last,
      homeAt: c.home,
      title: c.title,
      dept: c.dept,
      location: c.location,
      status: c.status ?? 'active',
      lastDay: c.lastDay,
      admin: c.admin ?? false,
      kind: 'staff',
    });
  }

  const nextName = (): { first: string; last: string } => {
    for (;;) {
      const first = rng.pick(FIRST);
      const last = rng.pick(LAST);
      if (!usedNames.has(`${first} ${last}`)) return { first, last };
    }
  };

  const clinicNames = CLINICS.map((c) => c.name);
  for (const shape of SHAPE) {
    const already = staff.filter((s) => s.dept === shape.dept);
    const remaining = shape.count - already.length;
    for (let i = 0; i < remaining; i++) {
      const { first, last } = nextName();
      let location: string;
      let title: string;
      if (shape.dept === 'Billing & Revenue Cycle') {
        // 8 at HQ, 12 on the remote revenue-cycle team.
        const atHq = staff.filter((s) => s.dept === shape.dept && s.location === 'Asheville HQ').length;
        location = atHq < 8 ? 'Asheville HQ' : 'Remote';
        title = shape.titles[i % shape.titles.length] as string;
      } else if (shape.hq) {
        location = 'Asheville HQ';
        title = shape.titles[(already.length + i) % shape.titles.length] as string;
      } else if (shape.dept === 'Front Desk') {
        // Three per clinic.
        const perClinic = clinicNames.map(
          (n) => staff.filter((s) => s.dept === 'Front Desk' && s.location === n).length,
        );
        const idx = perClinic.findIndex((n) => n < 3);
        location = clinicNames[idx] as string;
        title = shape.titles[i % shape.titles.length] as string;
      } else if (shape.dept === 'Clinical') {
        // 18 physicians, 30 nurses, the rest medical assistants.
        const have = (t: string) => staff.filter((s) => s.dept === 'Clinical' && s.title === t).length;
        title = have('Physician') < 18 ? 'Physician' : have('Nurse') < 30 ? 'Nurse' : 'Medical Assistant';
        location = clinicNames[i % clinicNames.length] as string;
      } else {
        location = clinicNames[(i + 1) % clinicNames.length] as string;
        title = shape.titles[i % shape.titles.length] as string;
      }
      add({ first, last, title, dept: shape.dept, location, status: 'active', admin: false, kind: 'staff' });
    }
  }
  return staff;
}

/** Accounts that are not employees: the IT support vendor, and the account created in one story. */
export const VENDOR_ACCOUNT: Person = {
  upn: `msp.support@${DOMAIN}`,
  name: 'Bluestone IT Partners (support)',
  title: 'Managed service provider, after-hours support',
  dept: 'Vendor',
  location: 'Greensboro, NC',
  status: 'active',
  admin: true,
  kind: 'vendor',
};

export const ROGUE_ACCOUNT: Person = {
  upn: `svc-reporting@${DOMAIN}`,
  name: 'svc-reporting',
  title: 'Service account (created Sun 20 Dec)',
  dept: 'None recorded',
  location: 'None recorded',
  status: 'active',
  admin: false,
  kind: 'service',
};

/** A locum physician whose account is created during the fortnight, the harmless twin of LD-010. */
export const LOCUM_ACCOUNT: Person = {
  upn: `tbaptiste.locum@${DOMAIN}`,
  name: 'Theo Baptiste',
  title: 'Locum Physician (from 21 Dec)',
  dept: 'Clinical',
  location: 'Roanoke',
  status: 'active',
  admin: false,
  kind: 'staff',
};

export function toPerson(s: StaffMember): Person {
  const { upn, name, title, dept, location, status, lastDay, admin, kind } = s;
  return { upn, name, title, dept, location, status, lastDay, admin, kind };
}
