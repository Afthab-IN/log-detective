/** Core shapes shared by the generator, the query engine, the rule engine and the UI. */

export type Source = 'signin' | 'admin' | 'file' | 'vpn' | 'mail';

export type Result = 'success' | 'failure' | 'info';

export type IpClass = 'office' | 'residential' | 'mobile' | 'vpn' | 'hosting' | 'hotel';

export type MfaOutcome =
  'push_approved' | 'push_denied' | 'push_timeout' | 'remembered' | 'totp' | 'not_registered';

export type UserStatus = 'active' | 'leaver';

/**
 * One normalised log line. Every source shares the same flat shape (like an ECS-style index), so one
 * query language and one rule engine work across sign-ins, admin audit, file access, VPN and mail.
 * Fields a source does not use are left undefined.
 */
export interface LogEvent {
  id: number;
  /** Milliseconds since the epoch (UTC). */
  ts: number;
  source: Source;
  action: string;
  /** Acting account (UPN). */
  user: string;
  result: Result;
  ip?: string;
  country?: string;
  city?: string;
  lat?: number;
  lon?: number;
  isp?: string;
  ip_class?: IpClass;
  device?: string;
  app?: string;
  mfa?: MfaOutcome;
  reason?: string;
  /** Account or object acted on (admin events, inbox rules). */
  target?: string;
  role?: string;
  /** File path for file events. */
  object?: string;
  site?: string;
  bytes?: number;
  forward_to?: string;
  external?: boolean;
  verdict?: 'clean' | 'phish' | 'spam';
  sender?: string;
  subject?: string;
  ticket?: string;
  duration_s?: number;
  /** Enrichment from the directory at ingest time. */
  dept?: string;
  location?: string;
  user_status?: UserStatus;
}

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export const SEVERITIES: readonly Severity[] = ['low', 'medium', 'high', 'critical'];

export const SEVERITY_RANK: Record<Severity, number> = { low: 1, medium: 2, high: 3, critical: 4 };

export interface Person {
  upn: string;
  name: string;
  title: string;
  dept: string;
  location: string;
  status: UserStatus;
  /** Last working day for leavers (YYYY-MM-DD). */
  lastDay?: string;
  admin: boolean;
  /** Not a person: service or vendor account. */
  kind: 'staff' | 'vendor' | 'service';
}

export interface Story {
  id: string;
  title: string;
  /** One-sentence plot, shown once the case is solved. */
  plot: string;
  /** Teaser shown while the case is still sealed. */
  hint: string;
  ruleIds: string[];
  attack: string[];
  /** The planted events (attacker activity) for this story. */
  eventIds: number[];
}

export interface Dataset {
  events: LogEvent[];
  people: Person[];
  stories: Story[];
  start: number;
  end: number;
}
