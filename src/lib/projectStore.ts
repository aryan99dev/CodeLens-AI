import type { Project } from "@/lib/types";

/**
 * Persists the imported build so closing the app never loses it. The build is
 * only deleted when the user presses "Close build" in the header.
 */
const DB_NAME = "codelens-ai";
const STORE_NAME = "active-build";
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB is unavailable."));
  });
}

function isStoredProject(value: unknown): value is Project {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.sources === "object" &&
    record.sources !== null &&
    typeof record.analysis === "object" &&
    record.analysis !== null
  );
}

export async function loadActiveBuild(): Promise<Project | null> {
  const database = await openDatabase().catch(() => null);
  if (!database) return null;

  try {
    const stored = await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get("project");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return isStoredProject(stored) ? stored : null;
  } catch {
    return null;
  } finally {
    database.close();
  }
}

export async function saveActiveBuild(project: Project): Promise<void> {
  const database = await openDatabase().catch(() => null);
  if (!database) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      // The analysis is small; the sources are the bulk. Structured clone keeps
      // both intact without stringifying several megabytes.
      transaction.objectStore(STORE_NAME).put(project, "project");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch {
    // Persistence is best effort; the build still works for this session.
  } finally {
    database.close();
  }
}

export async function clearActiveBuild(): Promise<void> {
  const database = await openDatabase().catch(() => null);
  if (!database) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete("project");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch {
    // Nothing else to do: a failed delete is retried on the next close.
  } finally {
    database.close();
  }
}
