// Local storage in the browser (IndexedDB). Nothing leaves the device.
const DB_NAME = 'formlab', VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('athletes')) db.createObjectStore('athletes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('athlete', 'athleteId');
      if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos');
      if (!db.objectStoreNames.contains('poses')) db.createObjectStore('poses');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage aborted (browser storage may be full)'));
  });
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const db = {
  athletes: () => open().then((d) => req(d.transaction('athletes').objectStore('athletes').getAll())),
  athlete: (id) => open().then((d) => req(d.transaction('athletes').objectStore('athletes').get(id))),
  putAthlete: (a) => tx('athletes', 'readwrite', (s) => s.put(a)),
  sessions: (athleteId) => open().then((d) => req(d.transaction('sessions').objectStore('sessions').index('athlete').getAll(athleteId))),
  allSessions: () => open().then((d) => req(d.transaction('sessions').objectStore('sessions').getAll())),
  session: (id) => open().then((d) => req(d.transaction('sessions').objectStore('sessions').get(id))),
  putSession: (s) => tx('sessions', 'readwrite', (st) => st.put(s)),
  video: (clipId) => open().then((d) => req(d.transaction('videos').objectStore('videos').get(clipId))),
  putVideo: (clipId, blob) => tx('videos', 'readwrite', (s) => s.put(blob, clipId)),
  pose: (clipId) => open().then((d) => req(d.transaction('poses').objectStore('poses').get(clipId))),
  putPose: (clipId, p) => tx('poses', 'readwrite', (s) => s.put(p, clipId)),
  async deleteSession(id) {
    const s = await db.session(id);
    if (!s) return;
    for (const c of s.clips) { await tx('videos', 'readwrite', (st) => st.delete(c.id)); await tx('poses', 'readwrite', (st) => st.delete(c.id)); }
    await tx('sessions', 'readwrite', (st) => st.delete(id));
  },
  async deleteAthlete(id) {
    for (const s of await db.sessions(id)) await db.deleteSession(s.id);
    await tx('athletes', 'readwrite', (st) => st.delete(id));
  },
  async deleteVideos(sessionId) {
    const s = await db.session(sessionId);
    for (const c of s.clips) await tx('videos', 'readwrite', (st) => st.delete(c.id));
    s.videosDeleted = true;
    await db.putSession(s);
  },
  async usage() {
    if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); return e; }
    return null;
  },
};
