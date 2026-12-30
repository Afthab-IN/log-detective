/**
 * Deterministic log generator: fourteen days of Cedarline Health activity (about 20,000 events) with
 * six attack stories and five harmless look-alikes planted in it. Same seed, same logs, every load.
 */
import {
  STORY_SPOTS,
  VENDOR_OFFICE,
  VPN_EGRESS,
  homeSpot,
  mobileSpot,
  officeSpot,
  type Spot,
} from './network';
import {
  LOCUM_ACCOUNT,
  ROGUE_ACCOUNT,
  VENDOR_ACCOUNT,
  buildDirectory,
  toPerson,
  type StaffMember,
} from './people';
import { createRng, type Rng } from './prng';
import { MINUTE, fromLocal } from './time';
import type { Dataset, LogEvent, Person, Story } from './types';

export const SEED = 20261214;
export const DAYS = 14;
/** Monday 14 December 2026, 00:00 US Eastern. */
export const WINDOW_START = fromLocal(2026, 12, 14);
/** Monday 28 December 2026, 00:00 US Eastern (exclusive). */
export const WINDOW_END = fromLocal(2026, 12, 28);

type Draft = Omit<LogEvent, 'id'>;

const at = (day: number, h: number, m: number, s = 0) => fromLocal(2026, 12, 14 + day, h, m, s);

const where = (s: Spot) => ({
  ip: s.ip,
  city: s.city,
  country: s.country,
  lat: s.lat,
  lon: s.lon,
  isp: s.isp,
  ip_class: s.ip_class,
});

const APPS: Record<string, readonly (readonly [string, number])[]> = {
  Clinical: [
    ['ChartWell EHR', 6],
    ['Mail', 3],
    ['Files', 1],
    ['HR portal', 0.4],
  ],
  'Front Desk': [
    ['ChartWell EHR', 5],
    ['Mail', 3],
    ['Files', 1],
  ],
  'Billing & Revenue Cycle': [
    ['Billing portal', 4],
    ['ChartWell EHR', 3],
    ['Mail', 3],
    ['Files', 2],
  ],
  Finance: [
    ['Mail', 4],
    ['Files', 3],
    ['ERP', 3],
  ],
  HR: [
    ['HR portal', 5],
    ['Mail', 3],
    ['Files', 2],
  ],
  IT: [
    ['Admin center', 5],
    ['Mail', 2],
    ['Files', 1],
  ],
  Leadership: [
    ['Mail', 5],
    ['Files', 3],
    ['Board portal', 1],
  ],
  'Care Coordination': [
    ['ChartWell EHR', 5],
    ['Mail', 3],
    ['Files', 1],
  ],
};

/** Typical file events per working day, by department. */
const FILE_RATE: Record<string, readonly [number, number]> = {
  Clinical: [1, 5],
  'Front Desk': [1, 6],
  'Billing & Revenue Cycle': [5, 14],
  Finance: [4, 12],
  HR: [3, 10],
  IT: [2, 9],
  Leadership: [2, 8],
  'Care Coordination': [3, 10],
};

function fileObject(rng: Rng, dept: string, day: number): { site: string; object: string } {
  const dd = String(14 + day).padStart(2, '0');
  const n = rng.int(10000, 99999);
  switch (dept) {
    case 'Billing & Revenue Cycle':
      return rng.pick([
        { site: 'Billing', object: `/Billing/Remittances/2026-12/ERA-${n}.pdf` },
        { site: 'Billing', object: `/Billing/Denials/2026-12-${dd} denials worklist.xlsx` },
        { site: 'Billing', object: `/Billing/Patient Statements/2026-12/STMT-${n}.pdf` },
      ]);
    case 'Finance':
      return rng.pick([
        { site: 'Finance', object: `/Finance/AP/Invoices/INV-${n}.pdf` },
        { site: 'Finance', object: '/Finance/Close/2026-12 month-end close.xlsx' },
        { site: 'Finance', object: '/Finance/Budget/FY2027 budget draft v4.xlsx' },
      ]);
    case 'HR':
      return rng.pick([
        { site: 'HR', object: `/HR/Onboarding/Checklist ${n}.docx` },
        { site: 'HR', object: '/HR/Benefits/2027 plan summary.pdf' },
        { site: 'HR', object: '/HR/Payroll/2026-12-18 payroll register.xlsx' },
      ]);
    case 'IT':
      return rng.pick([
        { site: 'IT', object: '/IT/Runbooks/Joiner mover leaver.docx' },
        { site: 'IT', object: '/IT/Asset register.xlsx' },
        { site: 'IT', object: `/IT/Change records/CHG-${rng.int(2200, 2300)}.docx` },
      ]);
    case 'Leadership':
      return rng.pick([
        { site: 'Leadership', object: '/Leadership/Board/2026-Q4 board pack.pdf' },
        { site: 'Leadership', object: '/Leadership/Strategy/2027 clinic expansion.pptx' },
      ]);
    case 'Care Coordination':
      return { site: 'Care Coordination', object: `/Care Coordination/Referrals/REF-${n}.pdf` };
    case 'Front Desk':
      return rng.pick([
        { site: 'Front Desk', object: `/Front Desk/Schedules/2026-12-${dd} day sheet.xlsx` },
        { site: 'Front Desk', object: '/Front Desk/Forms/Patient intake form v7.pdf' },
      ]);
    default:
      return rng.pick([
        { site: 'Clinical Policies', object: '/Clinical Policies/Infection control protocol.pdf' },
        { site: 'Clinical Policies', object: '/Clinical Policies/Medication storage SOP.pdf' },
        { site: 'Policies', object: '/Policies/Acceptable use policy.pdf' },
      ]);
  }
}

const SPAM_SENDERS = [
  'deals@bulk-offers.example',
  'invoice@unpaid-notice.example',
  'promo@medsupply-discounts.example',
  'no-reply@prize-center.example',
];
const SPAM_SUBJECTS = [
  'Your invoice is overdue',
  'Exclusive year-end discount',
  'You have a parcel waiting',
  'Claim your reward',
];
const CLEAN_LINKS = [
  'https://training.cedarlinehealth.example/hipaa-refresher',
  'https://chartwell.example/release-notes',
  'https://benefits.cedarlinehealth.example/open-enrollment',
  'https://northgate-billing.example/portal',
];

interface Ctx {
  rng: Rng;
  emit: (d: Draft) => Draft;
}

function signIn(ctx: Ctx, p: StaffMember | Person, ts: number, s: Spot, extra: Partial<Draft>): Draft {
  return ctx.emit({
    ts,
    source: 'signin',
    action: 'signin',
    user: p.upn,
    result: 'success',
    ...where(s),
    ...extra,
  });
}

/** Day 11 is Friday 25 December. The clinics are closed, so it looks like a weekend. */
const CHRISTMAS = 11;
const closedDay = (day: number) => day % 7 >= 5 || day === CHRISTMAS;

function normalDay(ctx: Ctx, p: StaffMember, day: number, staff: readonly StaffMember[]): void {
  const { rng, emit } = ctx;
  const weekend = closedDay(day);
  const office = officeSpot(p.location);
  const home = homeSpot(p.slot, p.home);
  const mobile = mobileSpot(p.slot, p.home);
  const remote = p.location === 'Remote';

  if (weekend) {
    const chance = p.dept === 'Clinical' ? 0.14 : p.dept === 'IT' ? 0.3 : 0.05;
    if (rng.chance(chance)) {
      signIn(ctx, p, at(day, rng.int(9, 20), rng.int(0, 59), rng.int(0, 59)), mobile, {
        app: 'Mail',
        device: p.phone,
        mfa: 'remembered',
      });
    }
    return;
  }

  const clinicalHours = ['Clinical', 'Front Desk', 'Care Coordination'].includes(p.dept);
  const startMin = clinicalHours ? rng.int(7 * 60 + 10, 8 * 60 + 20) : rng.int(7 * 60 + 45, 9 * 60 + 10);
  const endMin = startMin + rng.int(8 * 60, 9 * 60 + 30);
  const minuteTs = (m: number) => at(day, 0, 0) + m * MINUTE + rng.int(0, 59) * 1000;
  const work = remote ? VPN_EGRESS : office;
  const apps = APPS[p.dept] ?? APPS.Clinical ?? [];

  if (remote || (p.dept === 'IT' && rng.chance(0.15))) {
    const length = (endMin - startMin) * 60;
    emit({
      ts: minuteTs(startMin - 3),
      source: 'vpn',
      action: 'vpn.connect',
      user: p.upn,
      result: 'success',
      ...where(home),
      device: p.workDevice,
      duration_s: length,
      bytes: rng.int(80, 900) * 1_000_000,
    });
  }

  const signIns = rng.int(3, 8);
  for (let i = 0; i < signIns; i++) {
    const m = i === 0 ? startMin : rng.int(startMin + 20, endMin);
    const ts = minuteTs(m);
    const s = i === 0 && remote ? home : work;
    const app = rng.weighted(apps);
    if (rng.chance(0.035)) {
      const fails = rng.chance(0.2) ? 2 : 1;
      for (let f = fails; f >= 1; f--) {
        signIn(ctx, p, ts - f * rng.int(12, 40) * 1000, s, {
          result: 'failure',
          reason: 'Invalid password',
          app,
          device: p.workDevice,
        });
      }
    }
    if (i === 0 && rng.chance(0.015)) {
      signIn(ctx, p, ts - rng.int(20, 50) * 1000, s, {
        result: 'failure',
        reason: 'MFA denied by user',
        mfa: 'push_denied',
        app,
        device: p.workDevice,
      });
    }
    signIn(ctx, p, ts, s, {
      app,
      device: p.workDevice,
      mfa: i === 0 ? (rng.chance(0.15) ? 'totp' : 'push_approved') : 'remembered',
    });
  }

  if (rng.chance(0.25)) {
    signIn(ctx, p, at(day, rng.int(19, 22), rng.int(0, 59), rng.int(0, 59)), mobile, {
      app: 'Mail',
      device: p.phone,
      mfa: 'remembered',
    });
  }

  const [lo, hi] = FILE_RATE[p.dept] ?? [1, 4];
  const files = rng.int(lo, hi);
  for (let i = 0; i < files; i++) {
    const { site, object } = fileObject(rng, p.dept, day);
    const action = rng.weighted([
      ['file.view', 60],
      ['file.download', 25],
      ['file.upload', 10],
      ['file.share', 5],
    ] as const);
    emit({
      ts: minuteTs(rng.int(startMin + 5, endMin)),
      source: 'file',
      action,
      user: p.upn,
      result: 'success',
      ...where(work),
      device: p.workDevice,
      site,
      object,
      bytes: rng.int(40, 4000) * 1000,
    });
  }

  const clicks = rng.chance(0.7) ? rng.int(1, 3) : 0;
  for (let i = 0; i < clicks; i++) {
    emit({
      ts: minuteTs(rng.int(startMin, endMin)),
      source: 'mail',
      action: 'mail.click',
      user: p.upn,
      result: 'success',
      ...where(work),
      verdict: 'clean',
      object: rng.pick(CLEAN_LINKS),
    });
  }
  if (rng.chance(0.3)) {
    emit({
      ts: minuteTs(rng.int(0, 24 * 60 - 1)),
      source: 'mail',
      action: 'mail.quarantine',
      user: p.upn,
      result: 'info',
      verdict: 'spam',
      sender: rng.pick(SPAM_SENDERS),
      subject: rng.pick(SPAM_SUBJECTS),
    });
  }

  const eveningVpn =
    p.title === 'Physician'
      ? 0.35
      : ['IT', 'Finance', 'Leadership', 'Billing & Revenue Cycle'].includes(p.dept)
        ? 0.15
        : 0;
  if (!remote && rng.chance(eveningVpn)) {
    emit({
      ts: at(day, rng.int(19, 21), rng.int(0, 59), rng.int(0, 59)),
      source: 'vpn',
      action: 'vpn.connect',
      user: p.upn,
      result: 'success',
      ...where(home),
      device: p.workDevice,
      duration_s: rng.int(20, 95) * 60,
      bytes: rng.int(10, 300) * 1_000_000,
    });
  }

  if (p.dept === 'IT') {
    const n = rng.int(2, 6);
    const others = staff.filter((s) => s.dept !== 'IT');
    for (let i = 0; i < n; i++) {
      const target = rng.pick(others);
      const action = rng.weighted([
        ['user.password_reset', 5],
        ['group.add', 4],
        ['device.enroll', 2],
        ['policy.update', 1],
        ['role.assign', 1],
        ['audit.export', 1],
      ] as const);
      const extra: Partial<Draft> =
        action === 'group.add'
          ? { target: target.upn, object: `group: ${target.dept}` }
          : action === 'device.enroll'
            ? { target: target.upn, object: target.workDevice }
            : action === 'policy.update'
              ? {
                  object: rng.pick([
                    'Conditional access: require MFA',
                    'Device compliance: disk encryption',
                    'Mail: block auto-forward to external',
                  ]),
                }
              : action === 'role.assign'
                ? {
                    target: target.upn,
                    role: rng.pick([
                      'Helpdesk Administrator',
                      'Reports Reader',
                      'Billing Administrator',
                      'User Administrator',
                    ]),
                  }
                : action === 'audit.export'
                  ? { object: 'Sign-in logs, previous 7 days' }
                  : { target: target.upn };
      emit({
        ts: at(day, rng.int(9, 17), rng.int(0, 59), rng.int(0, 59)),
        source: 'admin',
        action,
        user: p.upn,
        result: 'success',
        ...where(office),
        app: 'Admin center',
        ...extra,
      });
    }
  }
}

function vendorDay(ctx: Ctx, day: number, staff: readonly StaffMember[]): void {
  const { rng, emit } = ctx;
  if (closedDay(day) || !rng.chance(0.5)) return;
  const ts = at(day, rng.int(10, 14), rng.int(0, 59), rng.int(0, 59));
  signIn(ctx, VENDOR_ACCOUNT, ts, VENDOR_OFFICE, {
    app: 'Admin center',
    device: 'Windows workstation',
    mfa: 'totp',
  });
  for (let i = 0; i < rng.int(1, 2); i++) {
    emit({
      ts: ts + rng.int(3, 50) * MINUTE,
      source: 'admin',
      action: 'user.password_reset',
      user: VENDOR_ACCOUNT.upn,
      result: 'success',
      ...where(VENDOR_OFFICE),
      app: 'Admin center',
      target: rng.pick(staff).upn,
    });
  }
}

/** Days a person is away from their usual pattern because a story or look-alike replaces it. */
function skipNormal(p: StaffMember, day: number): boolean {
  const local = p.upn.split('@')[0];
  if (local === 'anwosu') return day >= 2 && day <= 4; // conference in Toronto, Wed 16 to Fri 18 Dec
  if (local === 'evasquez') return day === 3 || day === 4; // trip to Denver, Thu 17 and Fri 18 Dec
  if (p.status === 'leaver' && p.lastDay) return day >= 10; // account disabled after the last day
  return false;
}

export function generateDataset(seed = SEED): Dataset {
  const rng = createRng(seed);
  const drafts: Draft[] = [];
  const emit = (d: Draft) => {
    drafts.push(d);
    return d;
  };
  const ctx: Ctx = { rng, emit };
  const staff = buildDirectory();
  const by = (local: string): StaffMember => {
    const p = staff.find((s) => s.upn.startsWith(`${local}@`));
    if (!p) throw new Error(`no staff member ${local}`);
    return p;
  };

  for (let day = 0; day < DAYS; day++) {
    for (const p of staff) if (!skipNormal(p, day)) normalDay(ctx, p, day, staff);
    vendorDay(ctx, day, staff);
  }

  const stories: { story: Omit<Story, 'eventIds'>; drafts: Draft[] }[] = [];
  const story = (s: Omit<Story, 'eventIds'>, fn: (out: Draft[]) => void) => {
    const out: Draft[] = [];
    fn(out);
    stories.push({ story: s, drafts: out });
  };

  // 1. Password spray from a hosting address, Wed 16 Dec 02:06. One account has no MFA and falls.
  const dana = by('dwhitfield');
  story(
    {
      id: 'spray',
      title: 'The two in the morning spray',
      plot: 'At 02:06 on Wed 16 Dec a hosting address in Amsterdam tried one or two passwords against 46 accounts. Dana Whitfield, a front desk coordinator with no MFA registered, fell at 02:44 and the intruder read and downloaded Front Desk schedules for twenty minutes.',
      hint: 'Dozens of accounts failed to sign in within half an hour, all from one address.',
      ruleIds: ['LD-001', 'LD-002'],
      attack: ['T1110.003', 'T1078'],
    },
    (out) => {
      const s = STORY_SPOTS.spray;
      const pool = rng.shuffle(staff.filter((p) => p.dept !== 'IT' && p.upn !== dana.upn)).slice(0, 45);
      pool.splice(29, 0, dana);
      let ts = at(2, 2, 6, 10);
      for (const target of pool) {
        const tries = rng.chance(0.4) || target === dana ? 2 : 1;
        for (let t = 0; t < tries; t++) {
          out.push(
            signIn(ctx, target, ts, s, {
              result: 'failure',
              reason: 'Invalid password',
              app: 'Mail',
              device: 'Linux, python-requests',
            }),
          );
          ts += rng.int(18, 30) * 1000;
        }
      }
      const inside = at(2, 2, 44, 12);
      out.push(
        signIn(ctx, dana, inside, s, {
          app: 'Mail',
          device: 'Linux, python-requests',
          mfa: 'not_registered',
        }),
      );
      for (let i = 0; i < 9; i++) {
        const day = String(16 + (i % 3)).padStart(2, '0');
        out.push(
          emit({
            ts: inside + (3 + i * 2) * MINUTE,
            source: 'file',
            action: i % 3 === 2 ? 'file.download' : 'file.view',
            user: dana.upn,
            result: 'success',
            ...where(s),
            device: 'Linux, python-requests',
            site: 'Front Desk',
            object: `/Front Desk/Schedules/2026-12-${day} day sheet.xlsx`,
            bytes: rng.int(200, 900) * 1000,
          }),
        );
      }
    },
  );

  // 2. Impossible travel: Charlotte at 08:52, Bucharest at 09:31 on Fri 18 Dec.
  const marcus = by('mbell');
  story(
    {
      id: 'travel',
      title: 'Charlotte to Bucharest in 39 minutes',
      plot: 'Marcus Bell signed in at the Charlotte clinic at 08:52 on Fri 18 Dec. At 09:31 his account signed in from a hosting network in Bucharest and downloaded a dozen referral letters. He was at his desk in Charlotte the whole time.',
      hint: 'One account was in two places no plane could connect.',
      ruleIds: ['LD-003'],
      attack: ['T1078', 'T1078.004'],
    },
    (out) => {
      const office = officeSpot(marcus.location);
      out.push(
        signIn(ctx, marcus, at(4, 8, 52, 4), office, {
          app: 'ChartWell EHR',
          device: marcus.workDevice,
          mfa: 'push_approved',
        }),
      );
      const s = STORY_SPOTS.travel;
      const t = at(4, 9, 31, 40);
      out.push(signIn(ctx, marcus, t, s, { app: 'Mail', device: 'Windows, Chrome', mfa: 'push_approved' }));
      for (let i = 0; i < 12; i++) {
        out.push(
          emit({
            ts: t + (4 + i) * MINUTE + rng.int(0, 50) * 1000,
            source: 'file',
            action: 'file.download',
            user: marcus.upn,
            result: 'success',
            ...where(s),
            device: 'Windows, Chrome',
            site: 'Care Coordination',
            object: `/Care Coordination/Referrals/REF-${rng.int(10000, 99999)}.pdf`,
            bytes: rng.int(150, 700) * 1000,
          }),
        );
      }
      out.push(
        signIn(ctx, marcus, at(4, 10, 2, 30), office, {
          app: 'ChartWell EHR',
          device: marcus.workDevice,
          mfa: 'remembered',
        }),
      );
    },
  );

  // 3. MFA fatigue: fifteen pushes late on Mon 21 Dec, then an approval.
  const priya = by('praman');
  story(
    {
      id: 'fatigue',
      title: 'Fifteen pushes before midnight',
      plot: "From 23:04 on Mon 21 Dec someone with Priya Raman's password sent her fifteen MFA prompts from Frankfurt. At 23:33 she approved one to make them stop, and the account downloaded 25 remittance files.",
      hint: 'A phone buzzed again and again late at night until someone said yes.',
      ruleIds: ['LD-004'],
      attack: ['T1621', 'T1078'],
    },
    (out) => {
      const s = STORY_SPOTS.fatigue;
      // She checked mail on her phone at home earlier that evening. Not part of the attack, but it puts
      // her in Raleigh two hours before the Frankfurt sign-in.
      signIn(ctx, priya, at(7, 21, 37, 12), mobileSpot(priya.slot, priya.home), {
        app: 'Mail',
        device: priya.phone,
        mfa: 'push_approved',
      });
      let ts = at(7, 23, 4, 20);
      for (let i = 0; i < 15; i++) {
        const timeout = i % 4 === 3;
        out.push(
          signIn(ctx, priya, ts, s, {
            result: 'failure',
            reason: timeout ? 'MFA request timed out' : 'MFA denied by user',
            mfa: timeout ? 'push_timeout' : 'push_denied',
            app: 'Mail',
            device: 'Windows, Chrome',
          }),
        );
        ts += rng.int(95, 130) * 1000;
      }
      const inside = at(7, 23, 33, 2);
      out.push(
        signIn(ctx, priya, inside, s, { app: 'Mail', device: 'Windows, Chrome', mfa: 'push_approved' }),
      );
      for (let i = 0; i < 25; i++) {
        out.push(
          emit({
            ts: inside + 3 * MINUTE + i * 38_000,
            source: 'file',
            action: 'file.download',
            user: priya.upn,
            result: 'success',
            ...where(s),
            device: 'Windows, Chrome',
            site: 'Billing',
            object: `/Billing/Remittances/2026-12/ERA-${rng.int(10000, 99999)}.pdf`,
            bytes: rng.int(100, 600) * 1000,
          }),
        );
      }
    },
  );

  // 4. Phish, then a forwarding rule from a stolen session, Tue 22 Dec.
  const tomas = by('therrera');
  story(
    {
      id: 'phish',
      title: 'The remittance advice that was not',
      plot: 'A fake remittance notice reached seven Finance and Billing inboxes on Tue 22 Dec. Tomás Herrera clicked at 10:09. Seventeen minutes later his session was used from Sao Paulo to create a rule forwarding every invoice and payment email to an outside address, plus a rule hiding replies.',
      hint: 'A billing email led to someone else reading the accounts payable mailbox.',
      ruleIds: ['LD-005', 'LD-006'],
      attack: ['T1566.002', 'T1114.003'],
    },
    (out) => {
      const recipients = [
        tomas,
        ...staff
          .filter(
            (p) =>
              (p.dept === 'Finance' || p.dept === 'Billing & Revenue Cycle') &&
              p.location === 'Asheville HQ' &&
              p !== tomas,
          )
          .slice(0, 6),
      ];
      const sent = at(8, 10, 2, 0);
      recipients.forEach((r, i) => {
        out.push(
          emit({
            ts: sent + i * 4000,
            source: 'mail',
            action: 'mail.delivered',
            user: r.upn,
            result: 'info',
            verdict: 'phish',
            reason: 'Verdict changed after delivery (link detonation)',
            sender: 'remittance@northgate-billing-portal.example',
            subject: 'Remittance advice: payment on hold',
          }),
        );
      });
      const office = officeSpot(tomas.location);
      out.push(
        emit({
          ts: at(8, 10, 9, 31),
          source: 'mail',
          action: 'mail.click',
          user: tomas.upn,
          result: 'success',
          ...where(office),
          verdict: 'phish',
          object: 'https://northgate-billing-portal.example/remit/view',
          sender: 'remittance@northgate-billing-portal.example',
        }),
      );
      const second = recipients[3] as StaffMember;
      emit({
        ts: at(8, 10, 21, 5),
        source: 'mail',
        action: 'mail.click',
        user: second.upn,
        result: 'success',
        ...where(officeSpot(second.location)),
        verdict: 'phish',
        object: 'https://northgate-billing-portal.example/remit/view',
        sender: 'remittance@northgate-billing-portal.example',
      });
      const s = STORY_SPOTS.phish;
      out.push(
        signIn(ctx, tomas, at(8, 10, 26, 48), s, {
          app: 'Mail',
          device: 'Windows, Chrome',
          mfa: 'remembered',
          reason: 'Session token reused',
        }),
      );
      out.push(
        emit({
          ts: at(8, 10, 31, 12),
          source: 'mail',
          action: 'inbox_rule.create',
          user: tomas.upn,
          result: 'success',
          ...where(s),
          target: tomas.upn,
          object: 'Rule ".." (subject contains invoice, remittance or payment)',
          forward_to: 'ap-archive@quickmail-relay.example',
          external: true,
        }),
      );
      out.push(
        emit({
          ts: at(8, 10, 33, 40),
          source: 'mail',
          action: 'inbox_rule.create',
          user: tomas.upn,
          result: 'success',
          ...where(s),
          target: tomas.upn,
          object: 'Rule "..." (from northgate: move to RSS Feeds, mark read)',
          external: false,
        }),
      );
    },
  );

  // 5. A leaver takes the remittance archive on his last afternoon, Wed 23 Dec.
  const greg = by('ghale');
  story(
    {
      id: 'leaver',
      title: 'The last afternoon',
      plot: 'Gregory Hale resigned and his last day was Wed 23 Dec. Between 16:40 and 17:36 that day he downloaded 612 remittance files and patient statements, about fifty times his normal daily volume.',
      hint: 'Someone on their way out packed a very large box.',
      ruleIds: ['LD-007', 'LD-012'],
      attack: ['T1530', 'T1213'],
    },
    (out) => {
      const office = officeSpot(greg.location);
      let ts = at(9, 16, 40, 5);
      for (let i = 0; i < 612; i++) {
        const statement = i % 5 === 4;
        out.push(
          emit({
            ts,
            source: 'file',
            action: 'file.download',
            user: greg.upn,
            result: 'success',
            ...where(office),
            device: greg.workDevice,
            site: 'Billing',
            object: statement
              ? `/Billing/Patient Statements/2026-${String(1 + (i % 12)).padStart(2, '0')}/STMT-${30000 + i}.pdf`
              : `/Billing/Remittances/2026-${String(1 + (i % 12)).padStart(2, '0')}/ERA-${50000 + i}.pdf`,
            bytes: rng.int(90, 800) * 1000,
          }),
        );
        ts += rng.int(3, 8) * 1000;
      }
    },
  );
  // The account is disabled the morning after, as it should be.
  const noor = by('nhaddad');
  emit({
    ts: at(10, 9, 12, 40),
    source: 'admin',
    action: 'user.disable',
    user: noor.upn,
    result: 'success',
    ...where(officeSpot(noor.location)),
    app: 'Admin center',
    target: greg.upn,
    ticket: 'HR-0412',
  });

  // 6. Vendor account used at 02:00 on a Sunday to create an account and make it Global Administrator.
  story(
    {
      id: 'offhours',
      title: 'A new administrator on a Sunday night',
      plot: 'At 02:09 on Sun 20 Dec the support account of Bluestone IT Partners, the after-hours IT vendor, signed in from a hosting network in Singapore, created svc-reporting, made it Global Administrator and used it to pull HR and Leadership files.',
      hint: 'Someone handed out the keys to the building while everyone was asleep.',
      ruleIds: ['LD-009', 'LD-010'],
      attack: ['T1136.003', 'T1098.003'],
    },
    (out) => {
      const s = STORY_SPOTS.msp;
      out.push(
        signIn(ctx, VENDOR_ACCOUNT, at(6, 2, 9, 14), s, {
          app: 'Admin center',
          device: 'Windows, Chrome',
          mfa: 'totp',
        }),
      );
      const admin = (ts: number, action: string, extra: Partial<Draft>) =>
        out.push(
          emit({
            ts,
            source: 'admin',
            action,
            user: VENDOR_ACCOUNT.upn,
            result: 'success',
            ...where(s),
            app: 'Admin center',
            ...extra,
          }),
        );
      admin(at(6, 2, 14, 2), 'user.create', { target: ROGUE_ACCOUNT.upn });
      admin(at(6, 2, 17, 45), 'role.assign', { target: ROGUE_ACCOUNT.upn, role: 'Global Administrator' });
      admin(at(6, 2, 19, 30), 'policy.update', {
        object: 'Conditional access: exclude svc-reporting from MFA',
      });
      const inside = at(6, 2, 24, 8);
      out.push(
        signIn(ctx, ROGUE_ACCOUNT, inside, s, {
          app: 'Files',
          device: 'Windows, Chrome',
          mfa: 'not_registered',
        }),
      );
      for (let i = 0; i < 40; i++) {
        const hr = i % 2 === 0;
        out.push(
          emit({
            ts: inside + 2 * MINUTE + i * 29_000,
            source: 'file',
            action: 'file.download',
            user: ROGUE_ACCOUNT.upn,
            result: 'success',
            ...where(s),
            device: 'Windows, Chrome',
            site: hr ? 'HR' : 'Leadership',
            object: hr ? `/HR/Personnel files/EMP-${1000 + i}.pdf` : `/Leadership/Board/Minutes ${i + 1}.pdf`,
            bytes: rng.int(100, 900) * 1000,
          }),
        );
      }
    },
  );

  // Look-alikes: real activity that resembles an attack, so triage has something to decide.
  const leon = by('lfischer');
  for (let i = 0; i < 14; i++) {
    signIn(ctx, leon, at(1, 7, 41, 5) + i * 34_000, mobileSpot(leon.slot, leon.home), {
      result: 'failure',
      reason: 'Invalid password',
      app: 'Mail',
      device: leon.phone,
    });
  }
  const jonah = by('jreyes');
  emit({
    ts: at(1, 7, 58, 20),
    source: 'admin',
    action: 'user.password_reset',
    user: jonah.upn,
    result: 'success',
    ...where(officeSpot(jonah.location)),
    app: 'Admin center',
    target: leon.upn,
    ticket: 'INC-5530',
  });
  signIn(ctx, leon, at(1, 8, 2, 11), mobileSpot(leon.slot, leon.home), {
    app: 'Mail',
    device: leon.phone,
    mfa: 'push_approved',
  });

  const amara = by('anwosu');
  for (const day of [2, 3, 4]) {
    for (const [h, m] of [
      [8, 5],
      [12, 40],
      [19, 32],
    ] as const) {
      signIn(ctx, amara, at(day, h, m, rng.int(0, 59)), STORY_SPOTS.toronto, {
        app: h === 19 ? 'ChartWell EHR' : 'Mail',
        device: amara.workDevice,
        mfa: 'push_approved',
      });
    }
    emit({
      ts: at(day, 19, 30, rng.int(0, 59)),
      source: 'vpn',
      action: 'vpn.connect',
      user: amara.upn,
      result: 'success',
      ...where(STORY_SPOTS.toronto),
      device: amara.workDevice,
      duration_s: rng.int(40, 90) * 60,
      bytes: rng.int(50, 200) * 1_000_000,
    });
  }

  const elena = by('evasquez');
  signIn(ctx, elena, at(3, 7, 31, 12), officeSpot(elena.location), {
    app: 'ChartWell EHR',
    device: elena.workDevice,
    mfa: 'push_approved',
  });
  signIn(ctx, elena, at(3, 13, 44, 50), STORY_SPOTS.denver, {
    app: 'Mail',
    device: elena.phone,
    mfa: 'push_approved',
  });
  signIn(ctx, elena, at(4, 8, 15, 3), STORY_SPOTS.denver, {
    app: 'Mail',
    device: elena.phone,
    mfa: 'remembered',
  });

  emit({
    ts: at(3, 20, 35, 12),
    source: 'admin',
    action: 'role.assign',
    user: noor.upn,
    result: 'success',
    ...where(homeSpot(noor.slot, noor.home)),
    app: 'Admin center',
    target: jonah.upn,
    role: 'Exchange Administrator',
    ticket: 'CHG-2291',
  });
  emit({
    ts: at(4, 9, 3, 55),
    source: 'admin',
    action: 'role.remove',
    user: noor.upn,
    result: 'success',
    ...where(officeSpot(noor.location)),
    app: 'Admin center',
    target: jonah.upn,
    role: 'Exchange Administrator',
    ticket: 'CHG-2291',
  });
  let mig = at(3, 21, 5, 0);
  for (let i = 0; i < 430; i++) {
    emit({
      ts: mig,
      source: 'file',
      action: 'file.download',
      user: jonah.upn,
      result: 'success',
      ...where(VPN_EGRESS),
      device: jonah.workDevice,
      site: 'Archive',
      object: `/Archive/Legacy share/${['Billing', 'HR', 'Finance', 'Clinical'][i % 4]}/archive-${String(i + 1).padStart(4, '0')}.zip`,
      bytes: rng.int(2, 40) * 1_000_000,
    });
    mig += rng.int(4, 8) * 1000;
  }

  const kofi = by('kmensah');
  emit({
    ts: at(2, 13, 20, 41),
    source: 'mail',
    action: 'inbox_rule.create',
    user: kofi.upn,
    result: 'success',
    ...where(officeSpot(kofi.location)),
    target: kofi.upn,
    object: 'Rule "Home copy" (all mail)',
    forward_to: 'kofi.mensah.home@personalmail.example',
    external: true,
  });
  const rosa = by('rdelgado');
  emit({
    ts: at(1, 11, 2, 9),
    source: 'mail',
    action: 'inbox_rule.create',
    user: rosa.upn,
    result: 'success',
    ...where(officeSpot(rosa.location)),
    target: rosa.upn,
    object: 'Rule "Benefits questions" (subject contains benefits)',
    forward_to: 'benefits@cedarlinehealth.example',
    external: false,
  });

  // A locum physician's account is created on Mon 21 Dec and given ordinary access: LD-010 stays quiet.
  emit({
    ts: at(7, 10, 5, 0),
    source: 'admin',
    action: 'user.create',
    user: noor.upn,
    result: 'success',
    ...where(officeSpot(noor.location)),
    app: 'Admin center',
    target: LOCUM_ACCOUNT.upn,
    ticket: 'HR-0420',
  });
  emit({
    ts: at(7, 10, 7, 30),
    source: 'admin',
    action: 'group.add',
    user: noor.upn,
    result: 'success',
    ...where(officeSpot(noor.location)),
    app: 'Admin center',
    target: LOCUM_ACCOUNT.upn,
    object: 'group: Clinical',
  });
  emit({
    ts: at(7, 10, 9, 10),
    source: 'admin',
    action: 'role.assign',
    user: noor.upn,
    result: 'success',
    ...where(officeSpot(noor.location)),
    app: 'Admin center',
    target: LOCUM_ACCOUNT.upn,
    role: 'Reports Reader',
  });
  const roanoke = officeSpot('Roanoke');
  for (const day of [7, 8, 9]) {
    for (let i = 0; i < 3; i++) {
      signIn(ctx, LOCUM_ACCOUNT, at(day, 8 + i * 3, rng.int(0, 59), rng.int(0, 59)), roanoke, {
        app: 'ChartWell EHR',
        device: 'Windows workstation',
        mfa: i === 0 ? 'push_approved' : 'remembered',
      });
    }
  }

  // Sort, number and enrich.
  drafts.sort((a, b) => a.ts - b.ts);
  const people: Person[] = [...staff.map(toPerson), LOCUM_ACCOUNT, VENDOR_ACCOUNT, ROGUE_ACCOUNT];
  const directory = new Map(people.map((p) => [p.upn, p]));
  const ids = new Map<Draft, number>();
  const events: LogEvent[] = drafts.map((d, id) => {
    ids.set(d, id);
    const person = directory.get(d.user);
    return {
      id,
      ...d,
      dept: person?.dept,
      location: person?.location,
      user_status: person?.status,
    };
  });
  return {
    events,
    people,
    stories: stories.map(({ story: s, drafts: ds }) => ({
      ...s,
      eventIds: ds.map((d) => ids.get(d) as number).sort((a, b) => a - b),
    })),
    start: WINDOW_START,
    end: WINDOW_END,
  };
}
