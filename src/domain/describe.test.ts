import { describe, expect, it } from 'vitest';
import { describeEvent, placeOf } from './describe';
import { T0, U, events } from './testkit';

const one = (spec: Parameters<typeof events>[0]) => events(spec)[0]!;
const names = (upn: string) => ({ [U('jreyes')]: 'Jonah Reyes', [U('svc')]: 'svc-reporting' })[upn] ?? upn;

describe('event descriptions', () => {
  it('describes sign-ins with place, app and MFA', () => {
    expect(
      describeEvent(one({ ts: T0, app: 'Mail', city: 'Bucharest', country: 'RO', mfa: 'push_approved' })),
    ).toBe('Signed in to Mail from Bucharest, RO, MFA push approved');
    expect(
      describeEvent(one({ ts: T0, result: 'failure', reason: 'Invalid password', ip: '203.0.113.77' })),
    ).toBe('Failed sign-in from 203.0.113.77: Invalid password');
    expect(
      describeEvent(
        one({ ts: T0, city: 'Sao Paulo', country: 'BR', mfa: 'remembered', reason: 'Session token reused' }),
      ),
    ).toBe('Signed in from Sao Paulo, BR, session token reused');
  });

  it('names the people in admin events', () => {
    expect(
      describeEvent(
        one({
          ts: T0,
          source: 'admin',
          action: 'role.assign',
          role: 'Exchange Administrator',
          target: U('jreyes'),
          ticket: 'CHG-2291',
        }),
        names,
      ),
    ).toBe('Granted Exchange Administrator to Jonah Reyes (CHG-2291)');
    expect(
      describeEvent(one({ ts: T0, source: 'admin', action: 'user.create', target: U('svc') }), names),
    ).toBe('Created account svc-reporting');
    expect(describeEvent(one({ ts: T0, source: 'admin', action: 'mystery' }))).toBe('Admin action mystery');
  });

  it('describes files, VPN and mail', () => {
    expect(
      describeEvent(one({ ts: T0, source: 'file', action: 'file.download', object: '/Billing/a.pdf' })),
    ).toBe('Downloaded /Billing/a.pdf');
    expect(
      describeEvent(
        one({ ts: T0, source: 'vpn', city: 'Toronto', country: 'CA', duration_s: 3600, bytes: 120_000_000 }),
      ),
    ).toBe('VPN session from Toronto, CA, 1h, 120 MB');
    expect(
      describeEvent(
        one({
          ts: T0,
          source: 'mail',
          action: 'inbox_rule.create',
          object: 'Rule ".."',
          forward_to: 'x@y.example',
          external: true,
        }),
      ),
    ).toBe('Created inbox rule Rule "..", forwarding to x@y.example (outside the company)');
    expect(
      describeEvent(
        one({ ts: T0, source: 'mail', action: 'mail.click', object: 'https://x.example', verdict: 'phish' }),
      ),
    ).toBe('Clicked https://x.example (phishing)');
  });

  it('falls back to the IP when there is no geolocation', () => {
    expect(placeOf(one({ ts: T0, ip: '192.0.2.1' }))).toBe('192.0.2.1');
    expect(placeOf(one({ ts: T0 }))).toBe('unknown place');
  });
});
