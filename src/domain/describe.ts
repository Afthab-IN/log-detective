/** One plain-English line per log event, for timelines and tables. */
import { formatDuration } from './time';
import type { LogEvent } from './types';

export type NameOf = (upn: string) => string;

const plainName: NameOf = (upn) => upn.split('@')[0] ?? upn;

export function placeOf(e: LogEvent): string {
  const where = [e.city, e.country].filter(Boolean).join(', ');
  return where || e.ip || 'unknown place';
}

function megabytes(bytes: number | undefined): string {
  if (bytes === undefined) return '';
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export function describeEvent(e: LogEvent, nameOf: NameOf = plainName): string {
  const who = (upn?: string) => (upn ? nameOf(upn) : 'an account');
  switch (e.source) {
    case 'signin': {
      const app = e.app ? ` to ${e.app}` : '';
      if (e.result === 'failure')
        return `Failed sign-in${app} from ${placeOf(e)}: ${e.reason ?? 'unknown reason'}`;
      const mfa =
        e.mfa === 'push_approved'
          ? ', MFA push approved'
          : e.mfa === 'not_registered'
            ? ', no MFA registered'
            : e.mfa === 'totp'
              ? ', MFA code'
              : e.reason
                ? `, ${e.reason.toLowerCase()}`
                : '';
      return `Signed in${app} from ${placeOf(e)}${mfa}`;
    }
    case 'admin':
      switch (e.action) {
        case 'role.assign':
          return `Granted ${e.role ?? 'a role'} to ${who(e.target)}${e.ticket ? ` (${e.ticket})` : ''}`;
        case 'role.remove':
          return `Removed ${e.role ?? 'a role'} from ${who(e.target)}${e.ticket ? ` (${e.ticket})` : ''}`;
        case 'user.create':
          return `Created account ${who(e.target)}${e.ticket ? ` (${e.ticket})` : ''}`;
        case 'user.disable':
          return `Disabled account ${who(e.target)}${e.ticket ? ` (${e.ticket})` : ''}`;
        case 'user.password_reset':
          return `Reset the password for ${who(e.target)}${e.ticket ? ` (${e.ticket})` : ''}`;
        case 'group.add':
          return `Added ${who(e.target)} to ${e.object ?? 'a group'}`;
        case 'device.enroll':
          return `Enrolled a device for ${who(e.target)}`;
        case 'policy.update':
          return `Changed policy: ${e.object ?? 'unnamed'}`;
        case 'audit.export':
          return `Exported ${e.object ?? 'audit logs'}`;
        default:
          return `Admin action ${e.action}`;
      }
    case 'file': {
      const verb =
        e.action === 'file.download'
          ? 'Downloaded'
          : e.action === 'file.upload'
            ? 'Uploaded'
            : e.action === 'file.share'
              ? 'Shared'
              : 'Viewed';
      return `${verb} ${e.object ?? 'a file'}`;
    }
    case 'vpn':
      return `VPN session from ${placeOf(e)}${e.duration_s ? `, ${formatDuration(e.duration_s * 1000)}` : ''}${e.bytes ? `, ${megabytes(e.bytes)}` : ''}`;
    case 'mail':
      switch (e.action) {
        case 'mail.click':
          return `Clicked ${e.object ?? 'a link'}${e.verdict === 'phish' ? ' (phishing)' : ''}`;
        case 'mail.delivered':
          return `Received "${e.subject ?? 'no subject'}" from ${e.sender ?? 'unknown sender'}${e.verdict === 'phish' ? ', later classed as phishing' : ''}`;
        case 'mail.quarantine':
          return `Quarantined ${e.verdict ?? 'mail'} from ${e.sender ?? 'unknown sender'}`;
        case 'inbox_rule.create':
          return `Created inbox rule ${e.object ?? ''}${e.forward_to ? `, forwarding to ${e.forward_to}${e.external ? ' (outside the company)' : ''}` : ''}`.replace(
            '  ',
            ' ',
          );
        default:
          return `Mail event ${e.action}`;
      }
  }
}
