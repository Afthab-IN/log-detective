/** The shipped detection rules, written in the rule DSL exactly as the editor shows them. */

const PRIVILEGED_ROLES =
  '("Global Administrator", "Privileged Role Administrator", "Exchange Administrator", "Security Administrator")';

export const BUILTIN_RULES: readonly string[] = [
  `id: LD-001
title: Password spray from one address
severity: high
attack: T1110.003
description: One address tries a few passwords against many different accounts, staying under per-account lockout. Check whether any attempt succeeded and block the address.
match: source:signin result:failure reason:"Invalid password"
group_by: ip
window: 30m
threshold: distinct(user) >= 10
suppress: 12h`,

  `id: LD-002
title: Successful sign-in after a password spray
severity: critical
attack: T1110.003, T1078
description: The spraying address got in. Treat the account as compromised: revoke sessions, reset the password and enrol MFA.
match: source:signin result:failure reason:"Invalid password"
group_by: ip
window: 30m
threshold: distinct(user) >= 10
then: source:signin result:success
within: 2h
suppress: 12h`,

  `id: LD-003
title: Impossible travel between sign-ins
severity: high
attack: T1078, T1078.004
description: Two successful sign-ins for one account from places no one could travel between in the time. The corporate VPN egress is excluded because it moves users' apparent location to Virginia.
match: source:signin result:success not ip_class:vpn
group_by: user
detect: impossible_travel
max_speed_kmh: 900
min_distance_km: 500
suppress: 24h`,

  `id: LD-004
title: MFA fatigue, push denials then an approval
severity: critical
attack: T1621, T1078
description: Repeated MFA prompts the user did not start, followed by an approval. Users approve to make the prompts stop. Call the user on a known number before anything else.
match: source:signin mfa in (push_denied, push_timeout)
group_by: user
window: 30m
threshold: count >= 5
then: source:signin result:success mfa:push_approved
within: 30m
suppress: 12h`,

  `id: LD-005
title: Inbox rule forwarding mail outside the company
severity: high
attack: T1114.003
description: A mailbox rule that forwards mail to an outside address. A common step after a phish, and against Cedarline policy for mailboxes that receive PHI.
match: source:mail action:inbox_rule.create external:true
group_by: user
suppress: 7d`,

  `id: LD-006
title: Phishing link click followed by a forwarding rule
severity: critical
attack: T1566.002, T1114.003
description: The user clicked a link later classed as phishing and a forwarding rule appeared in the same mailbox within a day. The click probably gave away the session.
match: source:mail action:mail.click verdict:phish
group_by: user
then: source:mail action:inbox_rule.create forward_to:*
within: 24h
suppress: 7d`,

  `id: LD-007
title: Leaver downloading files in bulk
severity: high
attack: T1530, T1213
description: An account in its notice period downloads far more than its normal daily volume. Check the files against the person's role and talk to HR before the last day.
match: source:file action:file.download user_status:leaver
group_by: user
window: 1h
threshold: count >= 50
suppress: 24h`,

  `id: LD-008
title: Repeated bad passwords on one account
severity: medium
attack: T1110.001
description: Many wrong passwords for one account in a short time. Often a phone with an old saved password, sometimes guessing. Check the source address and device.
match: source:signin result:failure reason:"Invalid password"
group_by: user
window: 10m
threshold: count >= 10
suppress: 12h`,

  `id: LD-009
title: Privileged role granted out of hours
severity: high
attack: T1098.003, T1098
description: A top-level admin role was granted before 07:00, from 20:00, or at the weekend (US Eastern). Confirm there is an approved change ticket.
match: source:admin action:role.assign role in ${PRIVILEGED_ROLES} offhours:true
group_by: target
suppress: 24h`,

  `id: LD-010
title: New account given an admin role within an hour
severity: critical
attack: T1136.003, T1098.003
description: An account was created and granted a top-level admin role soon after. A classic persistence move. Disable the account until the request is verified.
match: source:admin action:user.create
group_by: target
then: source:admin action:role.assign role in ${PRIVILEGED_ROLES}
within: 1h
suppress: 24h`,

  `id: LD-011
title: VPN session from outside the US
severity: low
attack: T1133
description: Cedarline staff work in the US. A VPN session from abroad is either approved travel or a stolen credential. Check the travel register.
match: source:vpn action:vpn.connect country!=US
group_by: user
suppress: 3d`,

  `id: LD-012
title: Bulk download by any account
severity: medium
attack: T1530
description: Hundreds of different files downloaded in an hour by one account. Backups and migrations do this too, so check for a change ticket.
match: source:file action:file.download
group_by: user
window: 1h
threshold: distinct(object) >= 300
suppress: 24h`,
];
