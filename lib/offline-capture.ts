export type QueuedIdea = {
  id: string;
  name: string;
  description: string;
  url: string;
  createdAt: string;
  projectId?: string;
  error?: string;
};
async function database() {
  return await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("harbor-capture", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("ideas", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function queuedIdeas() {
  const db = await database();
  try {
    return await new Promise<QueuedIdea[]>((resolve, reject) => {
      const tx = db.transaction("ideas", "readonly");
      const req = tx.objectStore("ideas").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
export async function saveIdea(idea: QueuedIdea) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("ideas", "readwrite");
      tx.objectStore("ideas").put(idea);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function removeIdea(id: string) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("ideas", "readwrite");
      tx.objectStore("ideas").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function sendIdea(idea: QueuedIdea) {
  const request = async (path: string, body: unknown, key: string) => {
    const response = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(body),
      redirect: "error",
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error ?? "Capture could not be sent.");
    return data;
  };
  // A single canonical capture endpoint preserves the retry key and URL atomically.
  await request(
    "capture",
    { name: idea.name, description: idea.description, url: idea.url },
    idea.id,
  );
  await removeIdea(idea.id);
}
