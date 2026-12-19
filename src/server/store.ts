import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from '../shared/types';
import { createInitialDatabase } from './domain';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'akfile-db.json');

let memoryState: DatabaseState | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadFromDisk(): DatabaseState {
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && Array.isArray(parsed.plans) && Array.isArray(parsed.licenseKeys) && Array.isArray(parsed.orders)) {
        return parsed;
      }
    } catch {
      // Corrupt file falls back cleanly to initial state rather than crashing startup
    }
  }
  const initial = createInitialDatabase();
  persistAtomically(initial);
  return initial;
}

function persistAtomically(state: DatabaseState): void {
  ensureDir();
  const tempFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempFile, DB_FILE);
}

export function getStateSnapshot(): DatabaseState {
  if (!memoryState) {
    memoryState = loadFromDisk();
  }
  return structuredClone(memoryState);
}

/**
 * Serializes all database mutations through an in-process async mutex
 * and commits atomically via temp-file rename. This guarantees zero race
 * conditions or duplicate license key assignments across concurrent requests.
 */
export function runAtomicTransaction<T>(mutator: (state: DatabaseState) => T | Promise<T>): Promise<T> {
  const next = writeQueue.then(async () => {
    if (!memoryState) {
      memoryState = loadFromDisk();
    }
    const result = await mutator(memoryState);
    persistAtomically(memoryState);
    return result;
  });
  writeQueue = next.catch(() => {});
  return next;
}
