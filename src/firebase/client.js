import { firebaseConfig, isFirebaseConfigured } from "./config";

let clientPromise = null;

async function createClient() {
    const [appModule, authModule, storeModule] = await Promise.all([
        import("firebase/app"),
        import("firebase/auth"),
        import("firebase/firestore"),
    ]);

    const app = appModule.initializeApp(firebaseConfig);

    let db;
    try {
        // Keep a local copy of the account data so the app still opens and
        // works when the connection drops, and so writes queue up offline.
        db = storeModule.initializeFirestore(app, {
            localCache: storeModule.persistentLocalCache({
                tabManager: storeModule.persistentMultipleTabManager(),
            }),
        });
    } catch (error) {
        console.warn("Firestore persistent cache is unavailable, using the default cache.", error);
        db = storeModule.getFirestore(app);
    }

    return {
        app,
        auth: authModule.getAuth(app),
        db,
        authModule,
        storeModule,
    };
}

export function getFirebaseClient() {
    if (!isFirebaseConfigured) return Promise.resolve(null);
    if (!clientPromise) {
        clientPromise = createClient().catch((error) => {
            clientPromise = null;
            throw error;
        });
    }
    return clientPromise;
}
