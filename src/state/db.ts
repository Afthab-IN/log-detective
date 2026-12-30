/** Browser storage: rule edits, triage state and settings live in IndexedDB. The logs are regenerated. */
import Dexie, { type Table } from 'dexie';
import type { TriageState } from '../domain/triage';

export interface RuleRecord {
  id: string;
  source: string;
  enabled: boolean;
  builtin: boolean;
  order: number;
  updatedAt?: number;
  updatedBy?: string;
}

export interface TriageRecord {
  alertId: string;
  state: TriageState;
}

export interface SettingRecord {
  key: string;
  value: string | boolean;
}

class LogDetectiveDb extends Dexie {
  rules!: Table<RuleRecord, string>;
  triage!: Table<TriageRecord, string>;
  settings!: Table<SettingRecord, string>;

  constructor() {
    super('log-detective');
    this.version(1).stores({ rules: 'id, order', triage: 'alertId', settings: 'key' });
  }
}

export const db = new LogDetectiveDb();
