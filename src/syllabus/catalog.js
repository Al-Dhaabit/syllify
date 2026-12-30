const api = "/api/syllabi/";
const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("syllify-library", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("library");
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
}).catch(() => null);

async function read(key) {
  const db = await database;
  if (!db) return;
  return new Promise(resolve => {
    const request = db.transaction("library").objectStore("library").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve();
  });
}

async function save(key, value) {
  const db = await database;
  if (!db) return;
  const store = db.transaction("library", "readwrite").objectStore("library");
  const current = store.get(key);
  current.onsuccess = () => {
    if (!current.result || current.result.version < value.version) store.put(value, key);
  };
}

async function get(path) {
  const response = await fetch(api + path);
  if (!response.ok) throw new Error("Library unavailable");
  return response;
}

export async function sync(show) {
  const cached = await read("index");
  if (cached) show(cached.entries);
  const manifest = await (await get("manifest")).json();
  if (cached?.version === manifest.version) return;
  const incremental = cached?.version > 0 && cached.version < manifest.version;
  const response = await get(incremental ? "index?since=" + cached.version : "index");
  const version = Number(response.headers.get("X-Catalog-Version"));
  const entries = new Map(incremental ? cached.entries.map(item => [item.id, item]) : []);
  for (const item of await response.json()) {
    if (item.version) entries.set(item.id, item);
    else entries.delete(item.id);
  }
  const result = Array.from(entries.values()).sort((a, b) => a.id.localeCompare(b.id));
  show(result);
  await save("index", { version, entries: result });
}

export async function detail(course) {
  const key = "course:" + course.id;
  const cached = await read(key);
  if (cached?.version === course.version) return cached;
  const data = await (await get("courses/" + encodeURIComponent(course.id))).json();
  if (data.version !== course.version) throw new Error("Syllabus changed");
  await save(key, data);
  return data;
}
