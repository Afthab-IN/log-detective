# Log Detective

A small SIEM that runs entirely in the browser: two weeks of a clinic group's sign-in, admin, file, VPN and mail logs, twelve detection rules you can read and edit, an alert queue to triage, and six planted attacks to find.

**Live demo:** https://afthab-log-detective.vercel.app

Cedarline Health is a fictional outpatient group with 9 clinics and 162 staff. Every person, address and event in the demo is made up, and the data never leaves your browser.

![Case board: the open cases by severity, the fortnight of log volume with alert markers, and the casebook of six sealed cases](docs/screenshots/case-board.png)

## The problem

A clinic group of this size has an IT team of three and no security operations centre. Its identity provider, cloud admin portal, file shares, VPN and mail gateway all write logs, but nobody reads them until something has already gone wrong. When someone finally does look, the questions are always the same:

- Is that burst of failed sign-ins at two in the morning one person who forgot a password, or one address trying a common password against every account?
- Did anyone actually get in? From where, and did they then approve an MFA prompt or create a mail rule?
- Was that admin role granted under a change ticket, or by an account nobody recognises on a Sunday night?
- Is the employee who leaves tomorrow downloading the billing share today?
- Which alerts are real, which are a doctor at a conference in Toronto, and who decided?

Commercial SIEMs answer these, but they are expensive, opaque about what a rule actually does, and hard to show to an auditor or a hiring manager. Log Detective is the same idea made small enough to read end to end.

## What it does

- **Fourteen days of logs, about 19,500 events,** from five sources: identity provider sign-ins (IP, city, country, network type, device, app, result, MFA outcome), admin audit (account creation, role grants, password resets, policy changes), file access, VPN sessions, and mail (deliveries, link clicks, quarantines, inbox rule creation). Normal working patterns, weekends, a Christmas closure, remote staff on the VPN, evening phone check-ins and the odd typo are all there.
- **Six planted attacks** hidden among the noise, and **look-alikes** that trip the same rules for innocent reasons: a nurse locked out after a password change, a physician at a conference in Toronto, the systems administrator's approved Exchange role and archive migration, an employee forwarding mail to a personal address, and a new locum account.
- **Query bar** with a small, forgiving language: `field:value`, `and`, `or`, `not`, parentheses, `field in (a, b)`, wildcards, numeric comparisons (`hour>=20`), field existence (`ticket:*`), free text, and derived fields such as `offhours`, `weekend` and `hour` in US Eastern time. Mistakes are explained in place ("Unknown field 'usr'. Did you mean 'user'?") with the bad part underlined.
- **Histogram and facets.** Event volume across the fortnight with weekends shaded; click a bar or a day to zoom in. Top values per field with one click to filter for or exclude a value. Every event expands to show all of its fields, each with the same filter buttons.
- **Twelve detection rules** written in a short, readable rule language, each mapped to MITRE ATT&CK techniques. Four kinds: single event, threshold over a sliding window (count or distinct values), sequence (this, then that, within a time), and impossible travel (great-circle distance over time between consecutive sign-ins).
- **Rule editor** with live parsing, line-numbered errors and warnings, a plain-English explanation of what the rule will do, a dry run against all the logs before saving, enable and disable, restore the shipped version, and custom rules of your own.
- **Alert queue** with deduplication (repeat hits for the same rule and entity inside the suppression time merge into one case), filters by status, severity, rule and assignee, free-text find, and CSV export.
- **Case file** for each alert: severity, ATT&CK techniques with links to MITRE, the rule's own guidance on what to check, an evidence timeline that can widen to everything the same accounts and addresses did two hours either side, the rule source and why it fired, and triage.
- **Triage** with four states (new, investigating, escalated, closed) and three resolutions (true positive, benign, false positive). Closing needs a resolution and a note; escalating and reopening need a reason. Picking up a case assigns it. Every change and note is kept in a typewritten case history with who and when.
- **Entity pages** for each person and address: activity by day, where they connect from, devices and apps, countries, every alert that involves them, and their latest events.
- **Casebook** on the case board: six sealed case folders with a clue each. Closing a matching alert as a true positive cracks the case and tells the full story. A "Reveal all six" button is there for anyone short on time.
- **Exports:** alerts as CSV, search results as CSV or JSON (up to 5,000 events), a case's evidence as JSON, and a print layout that turns a case file into a clean case report.
- **Start here** panel for first-time visitors, an "Acting as" picker for the three-person IT team, and a Reset demo data button.

![Case file for the MFA fatigue alert: facts, ATT&CK techniques, guidance, the evidence timeline and the triage panel](docs/screenshots/case-file.png)

### The planted stories and the rules that catch them

| #   | Story                                                                                                                                                                                                        | Caught by                                                                                                                                           | MITRE ATT&CK                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | **Password spray.** At 02:06 on Wed 16 Dec a hosting address in Amsterdam tries common passwords against 46 accounts. A front desk coordinator with no MFA registered falls at 02:44.                        | LD-001 Password spray from one address; LD-002 Successful sign-in after a password spray; LD-003 Impossible travel (Amsterdam, then Greenville SC)  | T1110.003 Password Spraying; T1078 Valid Accounts                                               |
| 2   | **Impossible travel.** A care coordinator signs in from Charlotte at 08:52 on Fri 18 Dec and from a Bucharest hosting address 39 minutes later, then downloads referral files.                               | LD-003 Impossible travel between sign-ins                                                                                                           | T1078 Valid Accounts; T1078.004 Cloud Accounts                                                  |
| 3   | **MFA fatigue.** From 23:04 on Mon 21 Dec someone with a remote biller's password sends her fifteen push prompts from Frankfurt. She approves one at 23:33 and the account downloads 25 remittance files.    | LD-004 MFA fatigue, push denials then an approval; LD-003 Impossible travel (Raleigh, then Frankfurt)                                               | T1621 Multi-Factor Authentication Request Generation; T1078 Valid Accounts                      |
| 4   | **Phish, then a forwarding rule.** A fake remittance email on Tue 22 Dec. The finance lead clicks at 10:09; at 10:31 a sign-in from Sao Paulo creates a rule forwarding invoice mail to an outside address.  | LD-006 Phishing link click followed by a forwarding rule; LD-005 Inbox rule forwarding mail outside the company; LD-003 (Asheville, then Sao Paulo) | T1566.002 Spearphishing Link; T1114.003 Email Forwarding Rule                                   |
| 5   | **Leaver downloads.** On the afternoon before his last day, a billing specialist downloads 612 files from the billing share in under an hour.                                                                | LD-007 Leaver downloading files in bulk; LD-012 Bulk download by any account                                                                        | T1530 Data from Cloud Storage; T1213 Data from Information Repositories                         |
| 6   | **Off-hours admin grant.** At 02:14 on Sun 20 Dec the managed service provider's support account, signed in from Singapore, creates `svc-reporting` and three minutes later makes it a Global Administrator. | LD-010 New account given an admin role within an hour; LD-009 Privileged role granted out of hours                                                  | T1136.003 Create Account: Cloud Account; T1098.003 Account Manipulation: Additional Cloud Roles |

The ATT&CK column lists the techniques each story plays out; every rule also carries its own ids, shown on the Rules page. Thirteen of the 18 alerts belong to the stories. The other five are the look-alikes. Two arrive already triaged (the Toronto VPN sessions closed as benign, the nurse's lockout under investigation) so the queue looks lived in. The rule-to-story matrix above is asserted by a unit test, so the README and the detections cannot drift apart.

![Search: a query for failed sign-ins with the fortnight histogram, day zoom, facets and the event table](docs/screenshots/search.png)

## How it works

```mermaid
flowchart LR
  S[Fixed seed] ==> G[Log generator<br/>staff, schedules, stories]
  G ==> E[(19,548 events<br/>sorted, indexed by id)]
  R[Rule text<br/>in IndexedDB] ==> P[Rule parser<br/>errors by line]
  P ==> D[Detection engine<br/>single, threshold,<br/>sequence, travel]
  E ==> D
  D ==> A[Alerts<br/>deduplicated by rule + entity]
  Q[Query bar] ==> C[Query parser<br/>and compiler]
  C ==> F[Search: rows,<br/>histogram, facets]
  E ==> F
  A ==> UI[Case board, queue,<br/>case files, entities]
  F ==> UI
  T[Triage and notes<br/>in IndexedDB] ==> UI
  subgraph Web Worker
    G
    E
    D
    C
    F
  end
```

At startup a Web Worker builds the fortnight of logs from a fixed seed (about 70 ms), indexes them, and runs every enabled rule (about 40 ms). Searches, dry runs, evidence lookups and entity profiles are all requests to that worker, so typing a query or editing a rule never blocks the page. The same seed always produces the same events, the same alerts and the same alert IDs.

A rule is a few lines of `key: value` text. The `match` and `then` lines use the same query language as the search bar:

```yaml
id: LD-004
title: MFA fatigue, push denials then an approval
severity: critical
attack: T1621, T1078
match: source:signin mfa in (push_denied, push_timeout)
group_by: user
window: 30m
threshold: count >= 5
then: source:signin result:success mfa:push_approved
within: 30m
suppress: 12h
```

Rules, queries, detection, triage and the log generator live in `src/domain/` as pure TypeScript with no React, browser or storage code, which is what the unit tests exercise. The worker, the IndexedDB store and the React views are thin layers over it. The query language compiles to plain functions; nothing is ever passed to `eval` or `new Function`.

### Project layout

```
src/domain/      query language, rule language, detection engine, triage state machine,
                 search, ATT&CK catalogue, entity profiles, CSV, and the seeded logs
src/worker/      the engine worker and its typed request protocol
src/state/       Dexie (IndexedDB) storage for rules, triage and settings; the React store
src/views/       case board, alert queue, case file, search, rules, rule editor, entities
src/components/  shell, histogram, event table and shared UI
e2e/             Playwright smoke tests and the screenshot script
```

![Rule editor for LD-004 with the rule text, its plain-English explanation, a dry run against the logs and the rule key reference](docs/screenshots/rule-editor.png)

## Framework mapping

| Feature                                                                       | HIPAA (45 CFR)                                                                     | SOC 2 (2017 TSC)                                                      | ISO/IEC 27001:2022 Annex A                                               | NIST CSF 2.0                                    |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| Central collection and search of sign-in, admin, file, VPN and mail logs      | 164.312(b) Audit controls; 164.308(a)(1)(ii)(D) Information system activity review | CC7.2 Monitors system components for anomalies                        | A.8.15 Logging; A.8.16 Monitoring activities                             | DE.CM-03 Personnel activity monitored; DE.AE-03 |
| Sign-in detections: spray, bad passwords, impossible travel, MFA fatigue, VPN | 164.308(a)(5)(ii)(C) Log-in monitoring; 164.312(d) Person or entity authentication | CC6.1 Logical access security; CC7.2                                  | A.8.5 Secure authentication; A.8.16                                      | DE.CM-03; DE.AE-02 Adverse events analysed      |
| Privilege detections: out-of-hours admin roles, new account made admin        | 164.308(a)(4)(ii)(C) Access establishment and modification                         | CC6.2 Registration and authorisation; CC6.3 Role-based access         | A.8.2 Privileged access rights; A.5.18 Access rights                     | DE.CM-03                                        |
| Data and mail detections: leaver bulk downloads, external forwarding rules    | 164.308(a)(3)(ii)(C) Termination procedures; 164.312(b)                            | CC6.7 Restricts transmission and movement of data; CC7.2              | A.8.12 Data leakage prevention; A.6.5 Responsibilities after termination | DE.CM-03; DE.CM-09                              |
| Rules as readable code, mapped to ATT&CK, tested before they are saved        | 164.308(a)(1)(ii)(D)                                                               | CC7.2; CC8.1 Change management                                        | A.5.7 Threat intelligence; A.8.16                                        | DE.AE-07 Threat intelligence integrated         |
| Alert queue, triage states, resolutions, assignment and notes                 | 164.308(a)(6)(ii) Security incident response and reporting                         | CC7.3 Evaluates security events; CC7.4 Responds to security incidents | A.5.25 Assessment and decision on events; A.5.26 Response to incidents   | DE.AE-08 Incidents declared; RS.MA-02 Triage    |
| Evidence timeline, case history, printed case report and evidence export      | 164.308(a)(6)(ii) (document incidents and outcomes); 164.316(b)(1) Documentation   | CC7.4                                                                 | A.5.28 Collection of evidence                                            | RS.AN-03 Analysis performed; RS.AN-06 Records   |

The mapping is a practical reading of which control each feature gives evidence for. It is not legal advice and does not make an organisation compliant on its own.

## Run it locally

Requires Node 22 and pnpm.

```sh
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install
pnpm dev          # http://localhost:5402
```

Other scripts:

| Script             | What it does                                                                       |
| ------------------ | ---------------------------------------------------------------------------------- |
| `pnpm build`       | Typecheck and build the static site into `dist/`                                   |
| `pnpm preview`     | Serve the build on port 5402 with the same security headers as production          |
| `pnpm lint`        | ESLint and Prettier check                                                          |
| `pnpm typecheck`   | TypeScript in strict mode, no emit                                                 |
| `pnpm test`        | Unit tests (Vitest)                                                                |
| `pnpm test:e2e`    | Builds, serves and runs the Playwright smoke tests in your installed Google Chrome |
| `pnpm screenshots` | Regenerates the README screenshots                                                 |

No environment variables, keys or accounts are needed.

## Tests

- **175 unit tests** in `src/domain/` cover:
  - the query language: tokenising (IPv6 addresses, times, quoted strings, a dash as negation), precedence of `and` over `or`, round-tripping, errors with positions and suggestions for unknown fields, type checks on text and number fields, wildcards, negation of missing fields, existence, numeric comparisons, in-lists, free text, derived Eastern-time fields, and adding a filter without changing the meaning of the existing query;
  - the rule language: every key, continuation lines and comments, line-numbered errors, warnings, durations, thresholds and their plain-English explanation, the new-rule template, and every shipped rule parsing cleanly;
  - the detection engine: sliding windows at exactly the window length and one millisecond over, bursts that restart, distinct counts that slide out, `>` and `=`, sequences that are too late, out of order or for someone else, a first step never reused as its own follow-up, threshold-then-sequence rules, impossible travel on consecutive events only and on both legs, and alert deduplication, suppression gaps, stable IDs and severity ordering;
  - each of the twelve shipped rules with positive and negative fixtures (for example nine accounts instead of ten, ten accounts over 31 minutes, four MFA denials, an approval after 30 minutes, 49 downloads, an internal forwarding rule, the VPN egress that would trip impossible travel without its exclusion);
  - great-circle distance against published city distances, the antimeridian, speed, and the impossible-travel verdict at its exact limits;
  - the triage state machine: allowed transitions, notes and resolutions required to close, escalate and reopen, auto-assignment, history order and immutability;
  - search paging, time ranges, histogram buckets that add up to the total, facets and exports; entity profiles; the casebook; CSV quoting and formula-injection guards; ATT&CK ids;
  - the seeded logs: volume and sources, documentation-only IP ranges, office hours, and the rule-to-story matrix in the table above.
- **23 Playwright smoke tests** run against the production build served with the production Content Security Policy, so the Web Worker runs under `worker-src 'self'`. They cover the case board and Start here panel, alert filters and CSV export, closing a case (refused without a resolution, then without a note) and the casebook cracking, escalation with auto-assignment, search errors, facets, day zoom and export, editing a rule and watching the queue change, a broken rule that cannot be saved, creating, disabling and deleting a custom rule, entity pages, the printed case report, not-found pages, the skip link and focus ring, no sideways scrolling at 375px on ten pages, the response headers, and a check that the built HTML has no inline scripts or styles. Any console error or CSP violation fails the test.
- CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, unit tests, build and the smoke tests on every push.

## Security notes

- **No server, no data leaves the browser.** Logs are built in the browser from a seed; rules, triage and notes are stored in this browser's IndexedDB. There is no analytics, tracking or third-party request.
- **Strict headers** (see `vercel.json`, also applied by `pnpm preview`):
  - `Content-Security-Policy` with `default-src 'self'`, `script-src 'self'`, `style-src 'self'` and `worker-src 'self'` (no `unsafe-inline`, no `unsafe-eval`), `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`.
  - `Strict-Transport-Security` (two years, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.
  - `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` set to `same-origin`.
  - `Permissions-Policy` disabling camera, microphone, geolocation, payment, USB, serial and Bluetooth.
- **No inline scripts or style attributes.** Charts are SVG drawn with attributes and class names, so the strict `style-src` holds. The worker is a same-origin module script.
- **User input is never executed.** Queries and rules are parsed into a small syntax tree and compiled to ordinary functions. Rule text is shown as text, never as HTML.
- **CSV exports guard against formula injection**: cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed so spreadsheet apps treat them as text.
- **Only reserved addresses and domains.** Every IP comes from the documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32) and every domain ends in `.example`.
- **Fonts are self-hosted** (Archivo, JetBrains Mono and Courier Prime via Fontsource). No font CDN.
- **Honest limits.** This is a single-user demo with no sign-in. "Acting as" is a picker, so who closed a case is chosen rather than proven, and anyone with the browser can reset the data. Fourteen days of one small organisation fits in memory; a real deployment would ship logs to a store built for it, keep them as long as the retention policy requires, and protect the audit trail from the people it records.

## Built by

Built by [Syed Afthab](https://afthab-in.github.io/).

MIT licensed. See [LICENSE](LICENSE).
