/**
 * The query language used by the search bar and by the `match` and `then` lines of detection rules.
 *
 *   source:signin result:failure            implicit AND between terms
 *   user:dwhitfield or user:mbell           OR, with AND binding tighter
 *   not ip_class:vpn   or   -ip_class:vpn   negation
 *   (a or b) and c                          grouping
 *   role in ("Global Administrator", "Exchange Administrator")
 *   user:*adm*                              wildcards, case-insensitive
 *   hour>=20  bytes>1000000                 numeric comparison
 *   forward_to:*                            field is present
 *   "remittance advice"                     free text across text fields
 */
import { FIELDS, TEXT_FIELDS, field as lookupField, suggestField, type FieldDef } from './fields';
import type { LogEvent } from './types';

export type CmpOp = 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le';

export type QueryNode =
  | { type: 'all' }
  | { type: 'and'; items: QueryNode[] }
  | { type: 'or'; items: QueryNode[] }
  | { type: 'not'; item: QueryNode }
  | { type: 'cmp'; field: string; op: CmpOp; value: string }
  | { type: 'exists'; field: string }
  | { type: 'in'; field: string; values: string[] }
  | { type: 'text'; value: string };

export interface QueryError {
  message: string;
  /** 0-based character offsets into the query text. */
  start: number;
  end: number;
}

export type ParseResult = { ok: true; ast: QueryNode } | { ok: false; error: QueryError };

type Token =
  | { kind: 'lparen' | 'rparen' | 'comma' | 'and' | 'or' | 'not'; start: number; end: number }
  | {
      kind: 'term';
      field: string;
      op: string;
      value: string;
      quoted: boolean;
      start: number;
      end: number;
      fieldEnd: number;
    }
  | { kind: 'word'; value: string; quoted: boolean; start: number; end: number };

class QuerySyntaxError extends Error {
  constructor(
    message: string,
    readonly start: number,
    readonly end: number,
  ) {
    super(message);
  }
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STOP = new Set([' ', '\t', '\n', '\r', '(', ')', ',', '"']);
const OP_CHARS = new Set([':', '=', '!', '<', '>']);
const OPS: Record<string, CmpOp> = {
  ':': 'eq',
  '=': 'eq',
  '!=': 'ne',
  '>': 'gt',
  '>=': 'ge',
  '<': 'lt',
  '<=': 'le',
};

function readQuoted(src: string, i: number): { value: string; end: number } {
  // src[i] is the opening quote.
  let out = '';
  let j = i + 1;
  while (j < src.length) {
    const c = src[j] as string;
    if (c === '\\' && j + 1 < src.length) {
      out += src[j + 1];
      j += 2;
      continue;
    }
    if (c === '"') return { value: out, end: j + 1 };
    out += c;
    j++;
  }
  throw new QuerySyntaxError('Missing closing quote', i, src.length);
}

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const atTermStart = () => {
    const prev = tokens[tokens.length - 1];
    return i === 0 || /\s/.test(src[i - 1] ?? '') || prev?.kind === 'lparen';
  };
  while (i < src.length) {
    const c = src[i] as string;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(' || c === ')' || c === ',') {
      tokens.push({ kind: c === '(' ? 'lparen' : c === ')' ? 'rparen' : 'comma', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (c === '"') {
      const q = readQuoted(src, i);
      tokens.push({ kind: 'word', value: q.value, quoted: true, start: i, end: q.end });
      i = q.end;
      continue;
    }
    if (c === '-' && atTermStart() && i + 1 < src.length && !/[\s()]/.test(src[i + 1] as string)) {
      tokens.push({ kind: 'not', start: i, end: i + 1 });
      i++;
      continue;
    }
    // A word, possibly followed by an operator and a value.
    const start = i;
    let j = i;
    while (j < src.length && !STOP.has(src[j] as string) && !OP_CHARS.has(src[j] as string)) j++;
    const word = src.slice(start, j);
    if (j < src.length && OP_CHARS.has(src[j] as string) && IDENT.test(word)) {
      let op = src[j] as string;
      if ((op === '!' || op === '<' || op === '>') && src[j + 1] === '=') op += '=';
      if (op === '!') throw new QuerySyntaxError("Use '!=' for not equal", j, j + 1);
      const opEnd = j + op.length;
      if (src[opEnd] === '"') {
        const q = readQuoted(src, opEnd);
        tokens.push({
          kind: 'term',
          field: word,
          op,
          value: q.value,
          quoted: true,
          start,
          end: q.end,
          fieldEnd: j,
        });
        i = q.end;
        continue;
      }
      let k = opEnd;
      while (k < src.length && !/[\s(),]/.test(src[k] as string)) k++;
      const value = src.slice(opEnd, k);
      if (value === '' && src[opEnd] === '(') {
        throw new QuerySyntaxError(`For a list of values write '${word} in (a, b)'`, start, opEnd + 1);
      }
      if (value === '') throw new QuerySyntaxError(`Expected a value after '${word}${op}'`, start, opEnd);
      tokens.push({ kind: 'term', field: word, op, value, quoted: false, start, end: k, fieldEnd: j });
      i = k;
      continue;
    }
    // Plain word: read through operator characters too (times, IPv6 addresses, URLs).
    while (j < src.length && !/[\s()",]/.test(src[j] as string)) j++;
    const text = src.slice(start, j);
    const lower = text.toLowerCase();
    if (lower === 'and' || lower === 'or' || lower === 'not') {
      tokens.push({ kind: lower, start, end: j });
    } else {
      tokens.push({ kind: 'word', value: text, quoted: false, start, end: j });
    }
    i = j;
  }
  return tokens;
}

const NUMERIC = /^-?\d+(\.\d+)?$/;
const BOOLS: Record<string, boolean> = { true: true, false: false, yes: true, no: false };

function resolveField(name: string, start: number, end: number): FieldDef {
  const def = lookupField(name);
  if (!def) {
    const hint = suggestField(name);
    throw new QuerySyntaxError(
      hint ? `Unknown field '${name}'. Did you mean '${hint}'?` : `Unknown field '${name}'`,
      start,
      end,
    );
  }
  return def;
}

function checkValue(def: FieldDef, value: string, start: number, end: number): void {
  if (def.type === 'number' && !NUMERIC.test(value) && !value.includes('*')) {
    throw new QuerySyntaxError(
      `'${def.name}' is a number field, so '${value}' needs to be a number`,
      start,
      end,
    );
  }
  if (def.type === 'boolean' && !(value.toLowerCase() in BOOLS)) {
    throw new QuerySyntaxError(`'${def.name}' is true or false, not '${value}'`, start, end);
  }
}

class Parser {
  private pos = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly length: number,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  parse(): QueryNode {
    if (this.tokens.length === 0) return { type: 'all' };
    const node = this.or();
    const extra = this.peek();
    if (extra) {
      throw new QuerySyntaxError(
        extra.kind === 'rparen' ? "Unexpected ')' with no matching '('" : 'Unexpected input',
        extra.start,
        extra.end,
      );
    }
    return node;
  }

  private or(): QueryNode {
    const items = [this.and()];
    while (this.peek()?.kind === 'or') {
      const t = this.tokens[this.pos++] as Token;
      if (!this.startsUnary()) throw new QuerySyntaxError("Expected a term after 'or'", t.start, t.end);
      items.push(this.and());
    }
    return items.length === 1 ? (items[0] as QueryNode) : { type: 'or', items };
  }

  private startsUnary(): boolean {
    const k = this.peek()?.kind;
    return k === 'term' || k === 'word' || k === 'lparen' || k === 'not';
  }

  private and(): QueryNode {
    const items = [this.unary()];
    for (;;) {
      const t = this.peek();
      if (t?.kind === 'and') {
        this.pos++;
        if (!this.startsUnary()) throw new QuerySyntaxError("Expected a term after 'and'", t.start, t.end);
        items.push(this.unary());
      } else if (this.startsUnary()) {
        items.push(this.unary());
      } else break;
    }
    return items.length === 1 ? (items[0] as QueryNode) : { type: 'and', items };
  }

  private unary(): QueryNode {
    const t = this.peek();
    if (t?.kind === 'not') {
      this.pos++;
      if (!this.startsUnary()) throw new QuerySyntaxError("Expected a term after 'not'", t.start, t.end);
      return { type: 'not', item: this.unary() };
    }
    return this.primary();
  }

  private primary(): QueryNode {
    const t = this.tokens[this.pos++];
    if (!t) throw new QuerySyntaxError('Unexpected end of query', this.length, this.length);
    if (t.kind === 'lparen') {
      if (this.peek()?.kind === 'rparen') throw new QuerySyntaxError('Empty parentheses', t.start, t.end + 1);
      const inner = this.or();
      const close = this.tokens[this.pos++];
      if (close?.kind !== 'rparen') throw new QuerySyntaxError("Missing ')'", t.start, t.end);
      return inner;
    }
    if (t.kind === 'term') {
      const def = resolveField(t.field, t.start, t.fieldEnd);
      const op = OPS[t.op] as CmpOp;
      if (!t.quoted && t.value === '*') {
        if (op !== 'eq')
          throw new QuerySyntaxError("Use 'field:*' to test that a field is present", t.start, t.end);
        return { type: 'exists', field: def.name };
      }
      if ((op === 'gt' || op === 'ge' || op === 'lt' || op === 'le') && def.type !== 'number') {
        const numeric = FIELDS.filter((f) => f.type === 'number').map((f) => f.name);
        throw new QuerySyntaxError(
          `'${t.op}' only works on number fields (${numeric.join(', ')})`,
          t.start,
          t.end,
        );
      }
      checkValue(def, t.value, t.fieldEnd + t.op.length, t.end);
      return { type: 'cmp', field: def.name, op, value: t.value };
    }
    if (t.kind === 'word') {
      const next = this.peek();
      const after = this.tokens[this.pos + 1];
      if (
        !t.quoted &&
        next?.kind === 'word' &&
        !next.quoted &&
        next.value.toLowerCase() === 'in' &&
        after?.kind === 'lparen'
      ) {
        const def = resolveField(t.value, t.start, t.end);
        this.pos += 2;
        const values: string[] = [];
        for (;;) {
          const v = this.tokens[this.pos++];
          if (!v || v.kind !== 'word') {
            throw new QuerySyntaxError(
              `Expected a value in the list for '${def.name}'`,
              v?.start ?? this.length,
              v?.end ?? this.length,
            );
          }
          checkValue(def, v.value, v.start, v.end);
          values.push(v.value);
          const sep = this.tokens[this.pos++];
          if (sep?.kind === 'rparen') break;
          if (sep?.kind !== 'comma') {
            throw new QuerySyntaxError(
              "Expected ',' or ')' in the list",
              sep?.start ?? this.length,
              sep?.end ?? this.length,
            );
          }
        }
        if (def.type === 'boolean')
          throw new QuerySyntaxError(`Use '${def.name}:true' or '${def.name}:false'`, t.start, t.end);
        return { type: 'in', field: def.name, values };
      }
      return { type: 'text', value: t.value };
    }
    if (t.kind === 'rparen')
      throw new QuerySyntaxError("Unexpected ')' with no matching '('", t.start, t.end);
    throw new QuerySyntaxError(`Unexpected '${t.kind}'`, t.start, t.end);
  }
}

export function parseQuery(src: string): ParseResult {
  try {
    const ast = new Parser(tokenize(src), src.length).parse();
    return { ok: true, ast };
  } catch (e) {
    if (e instanceof QuerySyntaxError)
      return { ok: false, error: { message: e.message, start: e.start, end: e.end } };
    throw e;
  }
}

export type Predicate = (e: LogEvent) => boolean;

const textCache = new WeakMap<LogEvent, string>();

/** Lower-cased text of the searchable fields, cached per event. */
export function searchText(e: LogEvent): string {
  let t = textCache.get(e);
  if (t === undefined) {
    t = TEXT_FIELDS.map((f) => f.get(e))
      .filter((v) => v !== undefined && v !== '')
      .join(' ')
      .toLowerCase();
    textCache.set(e, t);
  }
  return t;
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function equalsMatcher(def: FieldDef, raw: string): Predicate {
  if (def.type === 'number') {
    if (raw.includes('*')) {
      const re = globToRegExp(raw);
      return (e) => {
        const v = def.get(e);
        return v !== undefined && re.test(String(v));
      };
    }
    const n = Number(raw);
    return (e) => def.get(e) === n;
  }
  if (def.type === 'boolean') {
    const b = BOOLS[raw.toLowerCase()];
    return (e) => def.get(e) === b;
  }
  if (raw.includes('*')) {
    const re = globToRegExp(raw);
    return (e) => {
      const v = def.get(e);
      return v !== undefined && re.test(String(v));
    };
  }
  const want = raw.toLowerCase();
  return (e) => {
    const v = def.get(e);
    return v !== undefined && String(v).toLowerCase() === want;
  };
}

export function compile(node: QueryNode): Predicate {
  switch (node.type) {
    case 'all':
      return () => true;
    case 'and': {
      const parts = node.items.map(compile);
      return (e) => parts.every((p) => p(e));
    }
    case 'or': {
      const parts = node.items.map(compile);
      return (e) => parts.some((p) => p(e));
    }
    case 'not': {
      const inner = compile(node.item);
      return (e) => !inner(e);
    }
    case 'exists': {
      const def = lookupField(node.field) as FieldDef;
      return (e) => {
        const v = def.get(e);
        return v !== undefined && v !== '';
      };
    }
    case 'in': {
      const def = lookupField(node.field) as FieldDef;
      const parts = node.values.map((v) => equalsMatcher(def, v));
      return (e) => parts.some((p) => p(e));
    }
    case 'text': {
      const needle = node.value.replace(/\*/g, '').toLowerCase();
      return (e) => searchText(e).includes(needle);
    }
    case 'cmp': {
      const def = lookupField(node.field) as FieldDef;
      if (node.op === 'eq') return equalsMatcher(def, node.value);
      if (node.op === 'ne') {
        const eq = equalsMatcher(def, node.value);
        return (e) => !eq(e);
      }
      const n = Number(node.value);
      const op = node.op;
      return (e) => {
        const v = def.get(e);
        if (typeof v !== 'number') return false;
        return op === 'gt' ? v > n : op === 'ge' ? v >= n : op === 'lt' ? v < n : v <= n;
      };
    }
  }
}

/** Parse and compile in one step; throws a readable error for invalid input. */
export function predicate(src: string): Predicate {
  const r = parseQuery(src);
  if (!r.ok) throw new Error(r.error.message);
  return compile(r.ast);
}

const NEEDS_QUOTES = /[\s()",]|^$/;

export function quoteValue(value: string): string {
  const lower = value.toLowerCase();
  if (NEEDS_QUOTES.test(value) || lower === 'and' || lower === 'or' || lower === 'not' || lower === 'in') {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return value;
}

/** Adds `field:value` (or its negation) to an existing query, keeping the existing meaning intact. */
export function addFilter(query: string, fieldName: string, value: string, negate = false): string {
  const term = `${negate ? 'not ' : ''}${fieldName}:${quoteValue(value)}`;
  const q = query.trim();
  if (!q) return term;
  const parsed = parseQuery(q);
  const wrap = parsed.ok && parsed.ast.type === 'or';
  return `${wrap ? `(${q})` : q} ${term}`;
}

/** Canonical text for an AST (used in tests and for showing how a query was understood). */
export function formatQuery(node: QueryNode): string {
  switch (node.type) {
    case 'all':
      return '*';
    case 'and':
      return node.items.map((n) => (n.type === 'or' ? `(${formatQuery(n)})` : formatQuery(n))).join(' and ');
    case 'or':
      return node.items.map(formatQuery).join(' or ');
    case 'not':
      return `not ${node.item.type === 'and' || node.item.type === 'or' ? `(${formatQuery(node.item)})` : formatQuery(node.item)}`;
    case 'exists':
      return `${node.field}:*`;
    case 'in':
      return `${node.field} in (${node.values.map(quoteValue).join(', ')})`;
    case 'text':
      return quoteValue(node.value);
    case 'cmp': {
      const sym = { eq: ':', ne: '!=', gt: '>', ge: '>=', lt: '<', le: '<=' }[node.op];
      return `${node.field}${sym}${quoteValue(node.value)}`;
    }
  }
}

/** Field names referenced by a query (for showing which fields a rule depends on). */
export function referencedFields(node: QueryNode): string[] {
  const out = new Set<string>();
  const walk = (n: QueryNode) => {
    if (n.type === 'and' || n.type === 'or') n.items.forEach(walk);
    else if (n.type === 'not') walk(n.item);
    else if (n.type === 'cmp' || n.type === 'exists' || n.type === 'in') out.add(n.field);
  };
  walk(node);
  return [...out];
}
