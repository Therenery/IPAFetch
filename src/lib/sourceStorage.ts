import type { AltStoreRepoEntry } from '../types/app';
import { foldRepoAppsByBundleId } from './altstore';
import { CUSTOM_REPOS_STORAGE_KEY, loadCustomRepos, saveCustomRepos } from './storage';

const DB_NAME = 'ipafetch_db';
const DB_VERSION = 1;
const STORE_NAME = 'source_catalogs';
const REPOS_KEY = 'custom_repos_v1';

function openSourceDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function foldStoredRepos(repos: AltStoreRepoEntry[]): AltStoreRepoEntry[] {
  return repos.map((repo) => {
    const folded = foldRepoAppsByBundleId(Array.isArray(repo.apps) ? repo.apps : []);
    return {
      ...repo,
      apps: folded,
      appsCount: folded.length,
    };
  });
}

async function idbGetRepos(db: IDBDatabase): Promise<AltStoreRepoEntry[] | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(REPOS_KEY);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as AltStoreRepoEntry[]) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutRepos(db: IDBDatabase, repos: AltStoreRepoEntry[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(repos, REPOS_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadCustomReposAsync(): Promise<AltStoreRepoEntry[]> {
  const legacy = loadCustomRepos();
  const db = await openSourceDb();
  if (!db) {
    return foldStoredRepos(legacy);
  }
  try {
    const stored = await idbGetRepos(db);
    if (stored && stored.length > 0) {
      if (legacy.length > 0) {
        try {
          window.localStorage.removeItem(CUSTOM_REPOS_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return foldStoredRepos(stored);
    }
    if (legacy.length > 0) {
      const foldedLegacy = foldStoredRepos(legacy);
      const migrated = await idbPutRepos(db, foldedLegacy);
      if (migrated) {
        try {
          window.localStorage.removeItem(CUSTOM_REPOS_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return foldedLegacy;
    }
    return [];
  } finally {
    db.close();
  }
}

export async function saveCustomReposAsync(repos: AltStoreRepoEntry[]): Promise<void> {
  const db = await openSourceDb();
  if (!db) {
    saveCustomRepos(repos);
    return;
  }
  try {
    const ok = await idbPutRepos(db, repos);
    if (ok) {
      try {
        window.localStorage.removeItem(CUSTOM_REPOS_STORAGE_KEY);
      } catch {
        // ignore
      }
    } else {
      saveCustomRepos(repos);
    }
  } finally {
    db.close();
  }
}
