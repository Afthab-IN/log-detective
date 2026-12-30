import { describe, expect, it } from 'vitest';
import { editDistance, suggestField } from './fields';
import {
  addFilter,
  compile,
  formatQuery,
  parseQuery,
  predicate,
  quoteValue,
  referencedFields,
  searchText,
  tokenize,
} from './query';
import { T0, U, events, min } from './testkit';
import { fromLocal } from './time';

const fmt = (q: string) => {
  const r = parseQuery(q);
  if (!r.ok) throw new Error(r.error.message);
  return formatQuery(r.ast);
};
const err = (q: string) => {
  const r = parseQuery(q);
  if (r.ok) throw new Error(`expected an error for ${q}`);
  return r.error;
};

const sample = events(
  {
    ts: T0,
    user: U('dwhitfield'),
    result: 'failure',
    reason: 'Invalid password',
    ip: '203.0.113.77',
    city: 'Amsterdam',
    country: 'NL',
    ip_class: 'hosting',
  },
  {
    ts: T0 + min(1),
    user: U('mbell'),
    result: 'success',
    ip: '192.0.2.12',
    city: 'Charlotte',
    country: 'US',
    ip_class: 'office',
    mfa: 'push_approved',
  },
  {
    ts: T0 + min(2),
    source: 'admin',
    action: 'role.assign',
    user: U('nhaddad'),
    target: U('jreyes'),
    role: 'Exchange Administrator',
    ticket: 'CHG-2291',
  },
  {
    ts: T0 + min(3),
    source: 'file',
    action: 'file.download',
    user: U('ghale'),
    object: '/Billing/Remittances/2026-12/ERA-50001.pdf',
    bytes: 2_500_000,
    user_status: 'leaver',
  },
  {
    ts: T0 + min(4),
    source: 'mail',
    action: 'inbox_rule.create',
    user: U('therrera'),
    forward_to: 'ap-archive@quickmail-relay.example',
    external: true,
  },
  {
    ts: T0 + min(5),
    source: 'signin',
    user: U('praman'),
    ip: '2001:db8:4c::a',
    ip_class: 'mobile',
    result: 'success',
  },
);
const ids = (q: string) => sample.filter(predicate(q)).map((e) => e.id);

describe('tokenizer', () => {
  it('splits terms, words, keywords and punctuation with positions', () => {
    const t = tokenize('source:signin and (user:"a b" or -ip:1.2.3.4)');
    expect(t.map((x) => x.kind)).toEqual(['term', 'and', 'lparen', 'term', 'or', 'not', 'term', 'rparen']);
    expect(t[0]).toMatchObject({ field: 'source', op: ':', value: 'signin', start: 0, end: 13 });
    expect(t[3]).toMatchObject({ value: 'a b', quoted: true });
  });

  it('reads two-character operators', () => {
    expect(tokenize('hour>=20 bytes<=5 a!=b').map((x) => (x.kind === 'term' ? x.op : x.kind))).toEqual([
      '>=',
      '<=',
      '!=',
    ]);
  });

  it('keeps IPv6 addresses and times whole as values and as free text', () => {
    expect(tokenize('ip:2001:db8::1')[0]).toMatchObject({ kind: 'term', value: '2001:db8::1' });
    expect(tokenize('2001:db8::1')[0]).toMatchObject({ kind: 'word', value: '2001:db8::1' });
  });

  it('treats a dash inside a word as part of the word, and at the start as negation', () => {
    expect(tokenize('svc-reporting')[0]).toMatchObject({ kind: 'word', value: 'svc-reporting' });
    expect(tokenize('-svc')[0]?.kind).toBe('not');
  });

  it('unescapes quotes inside quoted strings', () => {
    expect(tokenize('subject:"say \\"hi\\""')[0]).toMatchObject({ value: 'say "hi"' });
  });
});

describe('parser', () => {
  it('treats an empty query as match-all', () => {
    expect(parseQuery('   ')).toEqual({ ok: true, ast: { type: 'all' } });
  });

  it('gives AND higher precedence than OR, with implicit AND between terms', () => {
    expect(fmt('user:a ip:b or city:c')).toBe('user:a and ip:b or city:c');
    expect(fmt('user:a (ip:b or city:c)')).toBe('user:a and (ip:b or city:c)');
  });

  it('parses precedence into the right tree', () => {
    const r = parseQuery('source:signin result:failure or source:vpn');
    expect(r.ok && r.ast.type).toBe('or');
    const g = parseQuery('source:signin (result:failure or source:vpn)');
    expect(g.ok && g.ast.type).toBe('and');
  });

  it('round-trips through the canonical form', () => {
    for (const q of [
      'source:signin and result:failure',
      'not ip_class:vpn',
      'role in ("Global Administrator", "Exchange Administrator")',
      'hour>=20 or weekend:true',
      'forward_to:*',
      '(user:a or user:b) and not (ip:x or ip:y)',
    ]) {
      expect(fmt(fmt(q))).toBe(fmt(q));
    }
    expect(fmt('-ip_class:vpn')).toBe('not ip_class:vpn');
    expect(fmt('SOURCE:signin AND NOT result:success')).toBe('source:signin and not result:success');
  });

  it('reports unknown fields with a suggestion and the position of the field name', () => {
    const e = err('source:signin usr:mbell');
    expect(e.message).toBe("Unknown field 'usr'. Did you mean 'user'?");
    expect([e.start, e.end]).toEqual([14, 17]);
    expect(err('colour:red').message).toBe("Unknown field 'colour'");
  });

  it('rejects comparisons on text fields and non-numbers on number fields', () => {
    expect(err('user>5').message).toMatch(/only works on number fields/);
    expect(err('hour>=late').message).toMatch(/number field/);
    expect(err('external:maybe').message).toMatch(/true or false/);
  });

  it('reports structural mistakes', () => {
    expect(err('(source:signin').message).toBe("Missing ')'");
    expect(err('source:signin)').message).toMatch(/no matching/);
    expect(err('source:signin or').message).toMatch(/after 'or'/);
    expect(err('not').message).toMatch(/after 'not'/);
    expect(err('()').message).toBe('Empty parentheses');
    expect(err('user:').message).toMatch(/Expected a value/);
    expect(err('subject:"open').message).toBe('Missing closing quote');
    expect(err('role:(a, b)').message).toMatch(/role in \(a, b\)/);
    expect(err('role in (a b)').message).toMatch(/Expected ',' or '\)'/);
    expect(err('user!mbell').message).toMatch(/!=/);
  });

  it('lists the fields a query depends on', () => {
    const r = parseQuery('source:signin (ip:x or not city:y) role in (a) forward_to:* "free text"');
    expect(r.ok && referencedFields(r.ast).sort()).toEqual(['city', 'forward_to', 'ip', 'role', 'source']);
  });
});

describe('evaluation', () => {
  it('matches field values case-insensitively', () => {
    expect(ids('result:FAILURE')).toEqual([0]);
    expect(ids('city:charlotte')).toEqual([1]);
  });

  it('supports wildcards anywhere in the value', () => {
    expect(ids('user:*hale*')).toEqual([3]);
    expect(ids('object:/Billing/*')).toEqual([3]);
    expect(ids('ip:203.0.113.*')).toEqual([0]);
  });

  it('negates, including events where the field is missing', () => {
    expect(ids('not ip_class:hosting')).toEqual([1, 2, 3, 4, 5]);
    expect(ids('ip_class!=hosting')).toEqual([1, 2, 3, 4, 5]);
  });

  it('tests presence with field:*', () => {
    expect(ids('ticket:*')).toEqual([2]);
    expect(ids('not forward_to:*')).toEqual([0, 1, 2, 3, 5]);
  });

  it('compares numbers and ignores events without the field', () => {
    expect(ids('bytes>1000000')).toEqual([3]);
    expect(ids('bytes<1000000')).toEqual([]);
    expect(ids('bytes>=2500000 and bytes<=2500000')).toEqual([3]);
  });

  it('matches booleans', () => {
    expect(ids('external:true')).toEqual([4]);
    expect(ids('external:yes')).toEqual([4]);
    expect(ids('external:false')).toEqual([]);
  });

  it('matches any value of an in-list', () => {
    expect(ids('user in (mbell@cedarlinehealth.example, ghale@cedarlinehealth.example)')).toEqual([1, 3]);
    expect(ids('role in ("Global Administrator", "exchange administrator")')).toEqual([2]);
  });

  it('searches free text across text fields', () => {
    expect(ids('amsterdam')).toEqual([0]);
    expect(ids('"Exchange Administrator"')).toEqual([2]);
    expect(ids('quickmail')).toEqual([4]);
    expect(ids('2001:db8:4c::a')).toEqual([5]);
    expect(searchText(sample[0]!)).toContain('invalid password');
  });

  it('combines AND, OR and NOT as written', () => {
    expect(ids('source:signin (result:failure or mfa:push_approved)')).toEqual([0, 1]);
    expect(ids('source:signin result:failure or mfa:push_approved')).toEqual([0, 1]);
    expect(ids('source:signin not (result:failure or mfa:push_approved)')).toEqual([5]);
  });

  it('uses derived Eastern-time fields', () => {
    const late = events(
      { ts: fromLocal(2026, 12, 20, 2, 17) },
      { ts: fromLocal(2026, 12, 17, 20, 35) },
      { ts: fromLocal(2026, 12, 17, 10, 0) },
    );
    const run = (q: string) => late.filter(predicate(q)).map((e) => e.id);
    // Sorted: Thu 10:00 (0), Thu 20:35 (1), Sun 02:17 (2).
    expect(run('offhours:true')).toEqual([1, 2]);
    expect(run('weekend:true')).toEqual([2]);
    expect(run('hour>=20')).toEqual([1]);
    expect(run('weekday:thu')).toEqual([0, 1]);
    expect(run('date:2026-12-20')).toEqual([2]);
  });

  it('match-all matches everything', () => {
    const r = parseQuery('');
    expect(r.ok && sample.filter(compile(r.ast)).length).toBe(sample.length);
  });
});

describe('pivots and quoting', () => {
  it('quotes values that need it', () => {
    expect(quoteValue('mbell')).toBe('mbell');
    expect(quoteValue('Global Administrator')).toBe('"Global Administrator"');
    expect(quoteValue('or')).toBe('"or"');
    expect(quoteValue('a"b')).toBe('"a\\"b"');
    expect(quoteValue('')).toBe('""');
  });

  it('adds a filter without changing what the existing query means', () => {
    expect(addFilter('', 'user', 'mbell')).toBe('user:mbell');
    expect(addFilter('source:signin', 'city', 'Sao Paulo')).toBe('source:signin city:"Sao Paulo"');
    expect(addFilter('user:a or user:b', 'result', 'failure')).toBe('(user:a or user:b) result:failure');
    expect(addFilter('source:signin', 'ip_class', 'vpn', true)).toBe('source:signin not ip_class:vpn');
  });

  it('suggests field names for typos and prefixes', () => {
    expect(suggestField('usr')).toBe('user');
    expect(suggestField('forward')).toBe('forward_to');
    expect(suggestField('zzzzzz')).toBeUndefined();
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});
