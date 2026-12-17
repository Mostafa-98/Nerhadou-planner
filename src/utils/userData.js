import { getFirebaseClient } from "../firebase/client";

// Every key the planner keeps in localStorage starts with this prefix.
export const DATA_PREFIX = "visit-planner-";

// Look-and-feel choices belong to the device, not to the account.
const DEVICE_ONLY_KEYS = new Set([
    "visit-planner-theme",
    "visit-planner-language",
]);

const ROOT_COLLECTION = "plannerUsers";
const DATA_COLLECTION = "data";
const SAVE_DELAY_MS = 1200;

// A Firestore document is capped at 1 MiB. A generated plan can get close to
// that, so anything larger is split across documents named "key#0", "key#1",
// with the main document holding only the count.
const MAX_CHUNK_CHARS = 250000;
const chunkCounts = new Map();

let activeUid = null;
const pendingSaves = new Map();
const lastKnownValues = new Map();

export function setActiveUser(uid) {
    activeUid = uid;
}

export function getActiveUser() {
    return activeUid;
}

export function isSyncedKey(key) {
    return (
        typeof key === "string" &&
        key.startsWith(DATA_PREFIX) &&
        !DEVICE_ONLY_KEYS.has(key)
    );
}

export function listLocalData() {
    const data = {};
    for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (isSyncedKey(key)) data[key] = localStorage.getItem(key);
    }
    return data;
}

export function hasLocalData() {
    return Object.keys(listLocalData()).length > 0;
}

export function applyLocalData(data) {
    Object.entries(data || {}).forEach(([key, value]) => {
        if (!isSyncedKey(key) || typeof value !== "string") return;
        localStorage.setItem(key, value);
        lastKnownValues.set(key, value);
    });
}

export function clearLocalData() {
    Object.keys(listLocalData()).forEach((key) => localStorage.removeItem(key));
    lastKnownValues.clear();
}

function dataCollection(client, uid) {
    return client.storeModule.collection(client.db, ROOT_COLLECTION, uid, DATA_COLLECTION);
}

export async function loadCloudData(uid) {
    const client = await getFirebaseClient();
    if (!client || !uid) return {};
    const snapshot = await client.storeModule.getDocs(dataCollection(client, uid));

    const documents = {};
    snapshot.forEach((docSnap) => {
        documents[docSnap.id] = docSnap.data() || {};
    });

    const data = {};
    Object.entries(documents).forEach(([id, payload]) => {
        if (id.includes("#")) return;
        const count = Number(payload.chunks || 0);
        if (count > 0) {
            const parts = [];
            for (let index = 0; index < count; index += 1) {
                const part = documents[`${id}#${index}`];
                if (!part || typeof part.value !== "string") return;
                parts.push(part.value);
            }
            data[id] = parts.join("");
            chunkCounts.set(id, count);
            return;
        }
        if (typeof payload.value === "string") {
            data[id] = payload.value;
            chunkCounts.set(id, 0);
        }
    });
    return data;
}

async function writeKey(client, uid, key, rawValue) {
    const { doc, setDoc, deleteDoc, serverTimestamp } = client.storeModule;
    const previousCount = chunkCounts.get(key) || 0;
    const parts = [];
    for (let index = 0; index < rawValue.length; index += MAX_CHUNK_CHARS) {
        parts.push(rawValue.slice(index, index + MAX_CHUNK_CHARS));
    }

    if (parts.length <= 1) {
        await setDoc(
            doc(client.db, ROOT_COLLECTION, uid, DATA_COLLECTION, key),
            { value: rawValue, chunks: 0, updatedAt: serverTimestamp() },
            { merge: true }
        );
    } else {
        await setDoc(
            doc(client.db, ROOT_COLLECTION, uid, DATA_COLLECTION, key),
            { chunks: parts.length, value: "", updatedAt: serverTimestamp() },
            { merge: true }
        );
        for (let index = 0; index < parts.length; index += 1) {
            await setDoc(
                doc(client.db, ROOT_COLLECTION, uid, DATA_COLLECTION, `${key}#${index}`),
                { value: parts[index] }
            );
        }
    }

    // Drop parts left over from a larger earlier value.
    for (let index = parts.length; index < previousCount; index += 1) {
        try {
            await deleteDoc(
                doc(client.db, ROOT_COLLECTION, uid, DATA_COLLECTION, `${key}#${index}`)
            );
        } catch (error) {
            console.warn("Could not remove an old data part.", error);
        }
    }

    chunkCounts.set(key, Math.max(parts.length, 1) === 1 ? 0 : parts.length);
    lastKnownValues.set(key, rawValue);
}

export async function saveKey(key, rawValue) {
    if (!activeUid || !isSyncedKey(key)) return;
    const uid = activeUid;
    try {
        const client = await getFirebaseClient();
        if (!client) return;
        await writeKey(client, uid, key, rawValue);
    } catch (error) {
        // Offline or rules problem: the browser copy is still current, and the
        // next change to this key tries again.
        console.warn("Cloud save failed for", key, error);
    }
}

export function queueSave(key, rawValue) {
    if (!activeUid || !isSyncedKey(key)) return;
    if (lastKnownValues.get(key) === rawValue) return;

    const existing = pendingSaves.get(key);
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => {
        pendingSaves.delete(key);
        saveKey(key, rawValue);
    }, SAVE_DELAY_MS);

    pendingSaves.set(key, { timer, value: rawValue });
}

export async function flushPendingSaves() {
    const entries = [...pendingSaves.entries()];
    pendingSaves.clear();
    for (const [key, item] of entries) {
        clearTimeout(item.timer);
        await saveKey(key, item.value);
    }
}

export async function clearCloudData(uid) {
    const client = await getFirebaseClient();
    if (!client || !uid) return 0;
    const { getDocs, deleteDoc } = client.storeModule;
    const snapshot = await getDocs(dataCollection(client, uid));
    let removed = 0;
    for (const docSnap of snapshot.docs) {
        await deleteDoc(docSnap.ref);
        removed += 1;
    }
    chunkCounts.clear();
    lastKnownValues.clear();
    return removed;
}

export async function uploadLocalData(uid) {
    const data = listLocalData();
    const keys = Object.keys(data);
    if (!uid || keys.length === 0) return 0;

    const client = await getFirebaseClient();
    if (!client) return 0;

    let saved = 0;
    for (const key of keys) {
        await writeKey(client, uid, key, data[key]);
        saved += 1;
    }
    return saved;
}
