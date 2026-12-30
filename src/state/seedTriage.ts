/** Two cases already in progress when the demo opens, so the queue looks like a working day. */
import type { Alert } from '../domain/detect';
import { fromLocal } from '../domain/time';
import type { TriageState } from '../domain/triage';

export const ANALYSTS = ['Mei Okafor', 'Jonah Reyes', 'Noor Haddad'] as const;

export function seededTriage(alerts: readonly Alert[]): Record<string, TriageState> {
  const out: Record<string, TriageState> = {};
  const find = (ruleId: string, key: string) => alerts.find((a) => a.ruleId === ruleId && a.key === key);

  const vpn = find('LD-011', 'anwosu@cedarlinehealth.example');
  if (vpn) {
    const t = fromLocal(2026, 12, 17, 9, 14);
    out[vpn.id] = {
      status: 'closed',
      resolution: 'benign',
      assignee: 'Mei Okafor',
      history: [
        { at: t, by: 'Mei Okafor', kind: 'assign', assignee: 'Mei Okafor' },
        { at: t, by: 'Mei Okafor', kind: 'status', from: 'new', to: 'investigating' },
        {
          at: t + 22 * 60_000,
          by: 'Mei Okafor',
          kind: 'status',
          from: 'investigating',
          to: 'closed',
          resolution: 'benign',
          note: 'Travel register shows Dr. Nwosu presenting at a conference in Toronto, 16 to 18 Dec, approved by the CMO. Same laptop as usual and the hotel network matches her booking.',
        },
      ],
    };
  }

  const pw = find('LD-008', 'lfischer@cedarlinehealth.example');
  if (pw) {
    const t = fromLocal(2026, 12, 15, 8, 20);
    out[pw.id] = {
      status: 'investigating',
      assignee: 'Jonah Reyes',
      history: [
        { at: t, by: 'Jonah Reyes', kind: 'assign', assignee: 'Jonah Reyes' },
        { at: t, by: 'Jonah Reyes', kind: 'status', from: 'new', to: 'investigating' },
        {
          at: t + 6 * 60_000,
          by: 'Jonah Reyes',
          kind: 'note',
          note: 'Leon says his phone kept asking for his password after Monday. Reset at 07:58 under INC-5530. Waiting for him to confirm the phone has the new one before closing.',
        },
      ],
    };
  }
  return out;
}
