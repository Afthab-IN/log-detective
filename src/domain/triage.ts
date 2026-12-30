/**
 * Alert triage as a small state machine. Every change is an entry in the alert's history, so the case
 * file shows who did what and why, which is the evidence an auditor asks for (SOC 2 CC7.3 and CC7.4).
 *
 *   new ──> investigating ──> escalated
 *    │           │  ▲            │
 *    └──────> closed <───────────┘      closed ──> investigating (reopen)
 */

export type TriageStatus = 'new' | 'investigating' | 'escalated' | 'closed';

export type Resolution = 'true_positive' | 'benign' | 'false_positive';

export const STATUS_LABEL: Record<TriageStatus, string> = {
  new: 'New',
  investigating: 'Investigating',
  escalated: 'Escalated',
  closed: 'Closed',
};

export const RESOLUTION_LABEL: Record<Resolution, string> = {
  true_positive: 'True positive',
  benign: 'Benign (expected activity)',
  false_positive: 'False positive (rule misfired)',
};

export interface TriageEntry {
  at: number;
  by: string;
  kind: 'status' | 'assign' | 'note';
  from?: TriageStatus;
  to?: TriageStatus;
  resolution?: Resolution;
  assignee?: string;
  note?: string;
}

export interface TriageState {
  status: TriageStatus;
  resolution?: Resolution;
  assignee?: string;
  history: TriageEntry[];
}

export const INITIAL_TRIAGE: TriageState = { status: 'new', history: [] };

const ALLOWED: Record<TriageStatus, readonly TriageStatus[]> = {
  new: ['investigating', 'escalated', 'closed'],
  investigating: ['escalated', 'closed'],
  escalated: ['investigating', 'closed'],
  closed: ['investigating'],
};

export function allowedNext(status: TriageStatus): readonly TriageStatus[] {
  return ALLOWED[status];
}

export const MIN_NOTE = 10;

export interface TransitionInput {
  to: TriageStatus;
  by: string;
  at: number;
  note?: string;
  resolution?: Resolution;
}

export type TriageResult = { ok: true; state: TriageState } | { ok: false; error: string };

export function transition(state: TriageState, input: TransitionInput): TriageResult {
  const note = input.note?.trim() ?? '';
  if (!ALLOWED[state.status].includes(input.to)) {
    return {
      ok: false,
      error: `Cannot move from ${STATUS_LABEL[state.status]} to ${STATUS_LABEL[input.to]}`,
    };
  }
  if (input.to === 'closed') {
    if (!input.resolution) return { ok: false, error: 'Choose a resolution before closing' };
    if (note.length < MIN_NOTE)
      return { ok: false, error: 'Write a closing note (at least 10 characters) saying what you found' };
  }
  if (input.to === 'escalated' && note.length < MIN_NOTE) {
    return { ok: false, error: 'Say why you are escalating (at least 10 characters)' };
  }
  if (state.status === 'closed' && note.length < MIN_NOTE) {
    return { ok: false, error: 'Say why the case is being reopened (at least 10 characters)' };
  }
  const history = [...state.history];
  let assignee = state.assignee;
  // Picking up an unassigned case assigns it to whoever picked it up.
  if (!assignee && (input.to === 'investigating' || input.to === 'escalated')) {
    assignee = input.by;
    history.push({ at: input.at, by: input.by, kind: 'assign', assignee });
  }
  history.push({
    at: input.at,
    by: input.by,
    kind: 'status',
    from: state.status,
    to: input.to,
    resolution: input.to === 'closed' ? input.resolution : undefined,
    note: note || undefined,
  });
  return {
    ok: true,
    state: {
      status: input.to,
      resolution: input.to === 'closed' ? input.resolution : undefined,
      assignee,
      history,
    },
  };
}

export function assign(
  state: TriageState,
  assignee: string | undefined,
  by: string,
  at: number,
): TriageResult {
  if (state.assignee === assignee) return { ok: false, error: 'Already assigned to them' };
  if (state.status === 'closed') return { ok: false, error: 'Reopen the case before reassigning it' };
  return {
    ok: true,
    state: { ...state, assignee, history: [...state.history, { at, by, kind: 'assign', assignee }] },
  };
}

export function addNote(state: TriageState, note: string, by: string, at: number): TriageResult {
  const text = note.trim();
  if (text.length === 0) return { ok: false, error: 'The note is empty' };
  if (text.length > 2000) return { ok: false, error: 'Keep notes under 2,000 characters' };
  return { ok: true, state: { ...state, history: [...state.history, { at, by, kind: 'note', note: text }] } };
}

export function isOpen(state: TriageState | undefined): boolean {
  return (state?.status ?? 'new') !== 'closed';
}
