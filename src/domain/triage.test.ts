import { describe, expect, it } from 'vitest';
import { INITIAL_TRIAGE, addNote, allowedNext, assign, isOpen, transition, type TriageState } from './triage';

const NOOR = 'Noor Haddad';
const MEI = 'Mei Okafor';
const step = (s: TriageState, input: Parameters<typeof transition>[1]): TriageState => {
  const r = transition(s, input);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe('triage state machine', () => {
  it('lists the allowed next states', () => {
    expect(allowedNext('new')).toEqual(['investigating', 'escalated', 'closed']);
    expect(allowedNext('investigating')).toEqual(['escalated', 'closed']);
    expect(allowedNext('escalated')).toEqual(['investigating', 'closed']);
    expect(allowedNext('closed')).toEqual(['investigating']);
  });

  it('picking up an unassigned case assigns it to the person who picked it up', () => {
    const s = step(INITIAL_TRIAGE, { to: 'investigating', by: MEI, at: 1 });
    expect(s).toMatchObject({ status: 'investigating', assignee: MEI });
    expect(s.history.map((h) => h.kind)).toEqual(['assign', 'status']);
  });

  it('does not take over a case someone else already owns', () => {
    const owned = { ...INITIAL_TRIAGE, assignee: NOOR };
    expect(step(owned, { to: 'investigating', by: MEI, at: 1 }).assignee).toBe(NOOR);
  });

  it('refuses transitions that are not allowed', () => {
    const s = step(INITIAL_TRIAGE, { to: 'investigating', by: MEI, at: 1 });
    const r = transition(s, { to: 'new', by: MEI, at: 2 });
    expect(r).toEqual({ ok: false, error: 'Cannot move from Investigating to New' });
    expect(transition(s, { to: 'investigating', by: MEI, at: 2 }).ok).toBe(false);
  });

  it('needs a resolution and a real note to close', () => {
    expect(
      transition(INITIAL_TRIAGE, { to: 'closed', by: MEI, at: 1, note: 'Confirmed with the user by phone.' }),
    ).toEqual({
      ok: false,
      error: 'Choose a resolution before closing',
    });
    const short = transition(INITIAL_TRIAGE, {
      to: 'closed',
      by: MEI,
      at: 1,
      resolution: 'benign',
      note: 'ok',
    });
    expect(short.ok).toBe(false);
    const blank = transition(INITIAL_TRIAGE, {
      to: 'closed',
      by: MEI,
      at: 1,
      resolution: 'benign',
      note: '           ',
    });
    expect(blank.ok).toBe(false);
    const done = step(INITIAL_TRIAGE, {
      to: 'closed',
      by: MEI,
      at: 1,
      resolution: 'benign',
      note: '  Approved travel, confirmed.  ',
    });
    expect(done).toMatchObject({ status: 'closed', resolution: 'benign' });
    expect(done.history.at(-1)).toMatchObject({
      kind: 'status',
      from: 'new',
      to: 'closed',
      note: 'Approved travel, confirmed.',
    });
    // Closing straight from New does not assign anyone.
    expect(done.assignee).toBeUndefined();
  });

  it('needs a reason to escalate and to reopen', () => {
    expect(transition(INITIAL_TRIAGE, { to: 'escalated', by: NOOR, at: 1 }).ok).toBe(false);
    const esc = step(INITIAL_TRIAGE, {
      to: 'escalated',
      by: NOOR,
      at: 1,
      note: 'Account compromised, calling the CISO.',
    });
    expect(esc).toMatchObject({ status: 'escalated', assignee: NOOR });
    const closed = step(esc, {
      to: 'closed',
      by: NOOR,
      at: 2,
      resolution: 'true_positive',
      note: 'Sessions revoked and password reset.',
    });
    expect(transition(closed, { to: 'investigating', by: MEI, at: 3 }).ok).toBe(false);
    const reopened = step(closed, {
      to: 'investigating',
      by: MEI,
      at: 3,
      note: 'Same address seen again today.',
    });
    expect(reopened).toMatchObject({ status: 'investigating', assignee: NOOR });
    expect(reopened.resolution).toBeUndefined();
  });

  it('keeps the full history in order', () => {
    let s = step(INITIAL_TRIAGE, { to: 'investigating', by: MEI, at: 1 });
    s = step(s, { to: 'escalated', by: MEI, at: 2, note: 'Needs the IT manager.' });
    s = step(s, {
      to: 'closed',
      by: NOOR,
      at: 3,
      resolution: 'true_positive',
      note: 'Contained and reported.',
    });
    expect(s.history.map((h) => [h.at, h.kind, h.to ?? h.assignee])).toEqual([
      [1, 'assign', MEI],
      [1, 'status', 'investigating'],
      [2, 'status', 'escalated'],
      [3, 'status', 'closed'],
    ]);
    expect(isOpen(s)).toBe(false);
    expect(isOpen(undefined)).toBe(true);
  });

  it('does not mutate the previous state', () => {
    const before = structuredClone(INITIAL_TRIAGE);
    step(INITIAL_TRIAGE, { to: 'investigating', by: MEI, at: 1 });
    expect(INITIAL_TRIAGE).toEqual(before);
  });
});

describe('assignment and notes', () => {
  it('reassigns and records who did it', () => {
    const r = assign(INITIAL_TRIAGE, NOOR, MEI, 5);
    expect(r.ok && r.state.assignee).toBe(NOOR);
    expect(r.ok && r.state.history[0]).toEqual({ at: 5, by: MEI, kind: 'assign', assignee: NOOR });
    if (r.ok) expect(assign(r.state, NOOR, MEI, 6)).toEqual({ ok: false, error: 'Already assigned to them' });
  });

  it('can unassign, but not reassign a closed case', () => {
    const owned = { ...INITIAL_TRIAGE, assignee: NOOR };
    const r = assign(owned, undefined, NOOR, 1);
    expect(r.ok && r.state.assignee).toBeUndefined();
    const closed: TriageState = { status: 'closed', resolution: 'benign', history: [] };
    expect(assign(closed, MEI, NOOR, 1).ok).toBe(false);
  });

  it('adds trimmed notes and rejects empty or huge ones', () => {
    const r = addNote(INITIAL_TRIAGE, '  Called Priya on her desk phone.  ', MEI, 9);
    expect(r.ok && r.state.history).toEqual([
      { at: 9, by: MEI, kind: 'note', note: 'Called Priya on her desk phone.' },
    ]);
    expect(addNote(INITIAL_TRIAGE, '   ', MEI, 9).ok).toBe(false);
    expect(addNote(INITIAL_TRIAGE, 'x'.repeat(2001), MEI, 9).ok).toBe(false);
  });
});
