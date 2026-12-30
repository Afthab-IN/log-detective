/**
 * The MITRE ATT&CK (Enterprise) techniques the shipped rules cite. Only techniques the rules actually
 * use are listed, with their names and tactics as published by MITRE.
 */

export interface Technique {
  id: string;
  name: string;
  tactics: string[];
}

export const TECHNIQUES: readonly Technique[] = [
  {
    id: 'T1078',
    name: 'Valid Accounts',
    tactics: ['Initial Access', 'Persistence', 'Privilege Escalation', 'Defense Evasion'],
  },
  {
    id: 'T1078.004',
    name: 'Valid Accounts: Cloud Accounts',
    tactics: ['Initial Access', 'Persistence', 'Privilege Escalation', 'Defense Evasion'],
  },
  { id: 'T1098', name: 'Account Manipulation', tactics: ['Persistence', 'Privilege Escalation'] },
  {
    id: 'T1098.003',
    name: 'Account Manipulation: Additional Cloud Roles',
    tactics: ['Persistence', 'Privilege Escalation'],
  },
  { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] },
  { id: 'T1110.001', name: 'Brute Force: Password Guessing', tactics: ['Credential Access'] },
  { id: 'T1110.003', name: 'Brute Force: Password Spraying', tactics: ['Credential Access'] },
  { id: 'T1114.003', name: 'Email Collection: Email Forwarding Rule', tactics: ['Collection'] },
  { id: 'T1133', name: 'External Remote Services', tactics: ['Initial Access', 'Persistence'] },
  { id: 'T1136.003', name: 'Create Account: Cloud Account', tactics: ['Persistence'] },
  { id: 'T1213', name: 'Data from Information Repositories', tactics: ['Collection'] },
  { id: 'T1530', name: 'Data from Cloud Storage', tactics: ['Collection'] },
  { id: 'T1566.002', name: 'Phishing: Spearphishing Link', tactics: ['Initial Access'] },
  { id: 'T1621', name: 'Multi-Factor Authentication Request Generation', tactics: ['Credential Access'] },
];

const BY_ID = new Map(TECHNIQUES.map((t) => [t.id, t]));

export const TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;

export function technique(id: string): Technique | undefined {
  return BY_ID.get(id);
}

/** Link to the technique page on attack.mitre.org (sub-techniques use a slash in the path). */
export function techniqueUrl(id: string): string {
  return `https://attack.mitre.org/techniques/${id.replace('.', '/')}/`;
}

export const TACTIC_ORDER = [
  'Initial Access',
  'Persistence',
  'Privilege Escalation',
  'Defense Evasion',
  'Credential Access',
  'Collection',
] as const;
