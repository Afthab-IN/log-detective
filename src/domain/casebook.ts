/** Joins alerts, triage and the planted stories into the numbers the front page and reports show. */
import type { Alert } from './detect';
import { INITIAL_TRIAGE, isOpen, type TriageState, type TriageStatus } from './triage';
import { SEVERITIES, type Severity, type Story } from './types';

export interface StoryStatus {
  story: Story;
  /** Alerts whose evidence includes at least one of the story's planted events. */
  alerts: Alert[];
  detected: boolean;
  /** Someone closed one of those alerts as a true positive. */
  solved: boolean;
}

export function storyStatus(
  stories: readonly Story[],
  alerts: readonly Alert[],
  triage: Readonly<Record<string, TriageState>>,
): StoryStatus[] {
  return stories.map((story) => {
    const planted = new Set(story.eventIds);
    const hits = alerts.filter((a) => a.eventIds.some((id) => planted.has(id)));
    const solved = hits.some(
      (a) => triage[a.id]?.status === 'closed' && triage[a.id]?.resolution === 'true_positive',
    );
    return { story, alerts: hits, detected: hits.length > 0, solved };
  });
}

export interface QueueStats {
  total: number;
  open: number;
  bySeverity: Record<Severity, { open: number; total: number }>;
  byStatus: Record<TriageStatus, number>;
  unassignedOpen: number;
  closedTruePositive: number;
  closedNoise: number;
}

export function queueStats(
  alerts: readonly Alert[],
  triage: Readonly<Record<string, TriageState>>,
): QueueStats {
  const bySeverity = Object.fromEntries(
    SEVERITIES.map((s) => [s, { open: 0, total: 0 }]),
  ) as QueueStats['bySeverity'];
  const byStatus: Record<TriageStatus, number> = { new: 0, investigating: 0, escalated: 0, closed: 0 };
  let open = 0;
  let unassignedOpen = 0;
  let closedTruePositive = 0;
  let closedNoise = 0;
  for (const a of alerts) {
    const t = triage[a.id] ?? INITIAL_TRIAGE;
    bySeverity[a.severity].total++;
    byStatus[t.status]++;
    if (isOpen(t)) {
      open++;
      bySeverity[a.severity].open++;
      if (!t.assignee) unassignedOpen++;
    } else if (t.resolution === 'true_positive') closedTruePositive++;
    else closedNoise++;
  }
  return {
    total: alerts.length,
    open,
    bySeverity,
    byStatus,
    unassignedOpen,
    closedTruePositive,
    closedNoise,
  };
}

const WORDS = [
  'No',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
];

export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** The front page headline, worked out from the queue. */
export function headline(stats: QueueStats): string {
  if (stats.total === 0) return 'No alerts. Every rule is quiet';
  if (stats.open === 0) return 'Every case is closed';
  const crit = stats.bySeverity.critical.open;
  const lead = `${countWord(stats.open)} open case${stats.open === 1 ? '' : 's'}`;
  if (crit === 0) return `${lead}, none critical`;
  return `${lead}. ${countWord(crit)} ${crit === 1 ? 'is' : 'are'} critical`;
}
