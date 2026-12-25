"use client";
// Finished in-app recordings used to live only in page memory: leaving the
// Upload step before pressing Transcribe erased them, although the recorder
// said SAVED (found on the live site 2026-12-25). Every finished take is now
// also kept in this browser until it has been transcribed or removed.
// Best effort by design: with storage blocked or full, recording still works
// and the leave warning on the page is the remaining protection.

const DB_NAME = "ds-recordings";
const STORE = "takes";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface StoredTake {
  key: string;
  projectId: string;
  name: string;
  type: string;
  blob: Blob;
  savedAt: number;
}

const takeKey = (projectId: string, name: string) => `${projectId}:${name}`;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("recording store blocked"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      // Resolve on commit, not on request success: only then is the take on disk.
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Keep a finished take on this device. False when the browser refused. */
export async function keepTake(projectId: string, file: File): Promise<boolean> {
  try {
    const take: StoredTake = {
      key: takeKey(projectId, file.name),
      projectId,
      name: file.name,
      type: file.type,
      blob: file,
      savedAt: Date.now(),
    };
    await run("readwrite", (s) => s.put(take));
    return true;
  } catch (err) {
    console.error("Could not keep the recording on this device:", err);
    return false;
  }
}

export interface UploadRow { file_name: string; status: string; created_at: string }
const IN_FLIGHT_MS = 30 * 60 * 1000;

/** The server finishes (and bills) a transcription even when the page that
 *  asked for it is gone, so a kept take must be checked against the project's
 *  uploads before it is offered again. Take names carry their timestamp. */
export function takeState(name: string, uploads: UploadRow[], now = Date.now()): "unsent" | "sending" | "transcribed" {
  const rows = uploads.filter((u) => u.file_name === name);
  if (rows.some((u) => u.status === "transcribed")) return "transcribed";
  const sending = rows.some((u) => u.status === "transcribing" && now - Date.parse(u.created_at) < IN_FLIGHT_MS);
  return sending ? "sending" : "unsent";
}

/** Takes for this project kept on this device, oldest first. */
export async function loadTakes(projectId: string): Promise<File[]> {
  try {
    const all = (await run("readonly", (s) => s.getAll())) as StoredTake[];
    const cutoff = Date.now() - MAX_AGE_MS;
    for (const old of all.filter((t) => t.savedAt < cutoff)) void dropTake(old.projectId, old.name);
    return all
      .filter((t) => t.projectId === projectId && t.savedAt >= cutoff)
      .sort((a, b) => a.savedAt - b.savedAt)
      .map((t) => new File([t.blob], t.name, { type: t.type }));
  } catch {
    return [];
  }
}

/** Forget a take: it has been transcribed, or the writer removed it. */
export async function dropTake(projectId: string, name: string): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(takeKey(projectId, name)));
  } catch { /* nothing stored, or storage blocked */ }
}
