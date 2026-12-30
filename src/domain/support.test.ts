import { describe, expect, it } from 'vitest';
import { TECHNIQUES, technique, techniqueUrl } from './attack';
import { countWord, headline, queueStats, storyStatus } from './casebook';
import { csvCell, toCsv } from './csv';
import type { Alert } from './detect';
import { eventsForIp, eventsForUser, profile } from './entity';
import { T0, U, events, min } from './testkit';
import { DAY, fromLocal } from './time';
import type { TriageState } from './triage';
import type { Story } from './types';

describe('ATT&CK catalogue', () => {
  it('names the techniques the rules cite, with correct ids', () => {
    expect(technique('T1110.003')?.name).toBe('Brute Force: Password Spraying');
    expect(technique('T1621')?.name).toBe('Multi-Factor Authentication Request Generation');
    expect(technique('T1114.003')?.name).toBe('Email Collection: Email Forwarding Rule');
    expect(technique('T1098.003')?.name).toBe('Account Manipulation: Additional Cloud Roles');
    expect(technique('T1530')?.name).toBe('Data from Cloud Storage');
    expect(new Set(TECHNIQUES.map((t) => t.id)).size).toBe(TECHNIQUES.length);
  });

  it('links sub-techniques with a slash', () => {
    expect(techniqueUrl('T1110.003')).toBe('https://attack.mitre.org/techniques/T1110/003/');
    expect(techniqueUrl('T1078')).toBe('https://attack.mitre.org/techniques/T1078/');
  });
});

describe('CSV', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(42)).toBe('42');
  });

  it('defuses values that a spreadsheet would run as formulas', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('builds a file with a header row and a trailing newline', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          [1, 'x'],
          [2, 'y,z'],
        ],
      ),
    ).toBe('a,b\n1,x\n2,"y,z"\n');
  });
});

describe('entity profiles', () => {
  const evs = events(
    {
      ts: T0,
      user: U('a'),
      ip: '1.1.1.1',
      city: 'Charlotte',
      country: 'US',
      result: 'failure',
      device: 'iOS mobile',
      app: 'Mail',
    },
    {
      ts: T0 + min(1),
      user: U('a'),
      ip: '1.1.1.1',
      city: 'Charlotte',
      country: 'US',
      device: 'iOS mobile',
      app: 'Mail',
    },
    { ts: T0 + DAY, user: U('b'), ip: '2.2.2.2', country: 'RO', app: 'Files' },
    { ts: fromLocal(2026, 12, 20, 2, 0), source: 'admin', user: U('c'), target: U('a'), ip: '2.2.2.2' },
  );

  it('summarises activity, addresses, countries, devices and apps', () => {
    const p = profile(evs, fromLocal(2026, 12, 14), 14);
    expect(p.total).toBe(4);
    expect(p.failures).toBe(1);
    expect(p.offHours).toBe(1);
    expect(p.bySource).toEqual({ signin: 3, admin: 1 });
    expect(p.daily[2]).toBe(2);
    expect(p.daily[3]).toBe(1);
    expect(p.daily[6]).toBe(1);
    expect(p.ips[0]).toMatchObject({ ip: '1.1.1.1', count: 2, failures: 1, city: 'Charlotte' });
    expect(p.countries).toEqual([
      { country: 'US', count: 2 },
      { country: 'RO', count: 1 },
    ]);
    expect(p.devices).toEqual([{ device: 'iOS mobile', count: 2 }]);
    expect(p.apps[0]).toEqual({ app: 'Mail', count: 2 });
    expect(p.accounts.find((x) => x.user === U('a'))).toMatchObject({ count: 2, failures: 1, successes: 1 });
    expect(p.first).toBe(T0);
  });

  it('includes events where the account is the target', () => {
    expect(eventsForUser(evs, U('a')).map((e) => e.id)).toEqual([0, 1, 3]);
    expect(eventsForIp(evs, '2.2.2.2').map((e) => e.id)).toEqual([2, 3]);
  });

  it('handles an empty profile', () => {
    const p = profile([], T0, 14);
    expect(p).toMatchObject({ total: 0, first: undefined, ips: [] });
    expect(p.daily).toHaveLength(14);
  });
});

describe('casebook', () => {
  const alert = (id: string, severity: Alert['severity'], eventIds: number[]): Alert =>
    ({
      id,
      severity,
      eventIds,
      ruleId: 'LD-1',
      title: '',
      attack: [],
      groupBy: 'user',
      key: 'k',
      first: 0,
      last: 0,
      hits: 1,
      summary: '',
      users: [],
      ips: [],
    }) as Alert;
  const alerts = [alert('A', 'critical', [1, 2]), alert('B', 'high', [3]), alert('C', 'low', [9])];
  const story: Story = {
    id: 's',
    title: 'S',
    plot: '',
    hint: '',
    ruleIds: ['LD-1'],
    attack: [],
    eventIds: [2, 3],
  };

  it('links stories to the alerts that contain their events and marks them solved on a true positive', () => {
    const open = storyStatus([story], alerts, {});
    expect(open[0]).toMatchObject({ detected: true, solved: false });
    expect(open[0]?.alerts.map((a) => a.id)).toEqual(['A', 'B']);
    const benign: Record<string, TriageState> = {
      A: { status: 'closed', resolution: 'benign', history: [] },
    };
    expect(storyStatus([story], alerts, benign)[0]?.solved).toBe(false);
    const tp: Record<string, TriageState> = {
      B: { status: 'closed', resolution: 'true_positive', history: [] },
    };
    expect(storyStatus([story], alerts, tp)[0]?.solved).toBe(true);
    expect(storyStatus([{ ...story, eventIds: [100] }], alerts, {})[0]?.detected).toBe(false);
  });

  it('counts the queue by severity and status', () => {
    const triage: Record<string, TriageState> = {
      A: { status: 'investigating', assignee: 'Mei Okafor', history: [] },
      C: { status: 'closed', resolution: 'false_positive', history: [] },
    };
    const s = queueStats(alerts, triage);
    expect(s).toMatchObject({ total: 3, open: 2, unassignedOpen: 1, closedTruePositive: 0, closedNoise: 1 });
    expect(s.byStatus).toEqual({ new: 1, investigating: 1, escalated: 0, closed: 1 });
    expect(s.bySeverity.critical).toEqual({ open: 1, total: 1 });
    expect(s.bySeverity.low).toEqual({ open: 0, total: 1 });
  });

  it('writes the headline from the numbers', () => {
    const base = queueStats(alerts, {});
    expect(headline(base)).toBe('Three open cases. One is critical');
    expect(headline(queueStats([alerts[1]!], {}))).toBe('One open case, none critical');
    expect(headline(queueStats([], {}))).toBe('No alerts. Every rule is quiet');
    expect(
      headline(queueStats([alerts[2]!], { C: { status: 'closed', resolution: 'benign', history: [] } })),
    ).toBe('Every case is closed');
    expect(countWord(18)).toBe('18');
  });
});
