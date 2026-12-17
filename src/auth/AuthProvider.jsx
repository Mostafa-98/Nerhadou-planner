/* eslint-disable react-refresh/only-export-components */
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from "react";

import { isFirebaseConfigured } from "../firebase/config";
import { getFirebaseClient } from "../firebase/client";
import {
    applyLocalData,
    clearLocalData,
    flushPendingSaves,
    hasLocalData,
    listLocalData,
    loadCloudData,
    setActiveUser,
    uploadLocalData,
} from "../utils/userData";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const configured = isFirebaseConfigured;
    const [status, setStatus] = useState(configured ? "loading" : "no-backend");
    const [user, setUser] = useState(null);
    const [dataVersion, setDataVersion] = useState(0);
    const [migration, setMigration] = useState(null);
    const [error, setError] = useState(null);

    // Bring this browser in line with the account's saved data.
    const hydrate = useCallback(async (uid) => {
        try {
            const cloud = await loadCloudData(uid);
            const cloudKeys = Object.keys(cloud);

            if (cloudKeys.length === 0) {
                // A brand-new account. If this browser already has planner data,
                // ask before moving it into the account.
                if (hasLocalData()) {
                    setMigration({ keys: Object.keys(listLocalData()).length });
                    setStatus("needs-migration");
                    return;
                }
                setStatus("signed-in");
                setDataVersion((value) => value + 1);
                return;
            }

            clearLocalData();
            applyLocalData(cloud);
            setStatus("signed-in");
            setDataVersion((value) => value + 1);
        } catch (err) {
            // Offline with nothing cached, or the rules refused: keep working
            // with whatever is already on this device.
            console.warn("Could not read the account data; using the device copy.", err);
            setError(err);
            setStatus("signed-in");
            setDataVersion((value) => value + 1);
        }
    }, []);

    useEffect(() => {
        if (!configured) return undefined;

        let active = true;
        let unsubscribe = () => {};

        (async () => {
            try {
                const client = await getFirebaseClient();
                if (!client || !active) return;

                unsubscribe = client.authModule.onAuthStateChanged(client.auth, (firebaseUser) => {
                    if (!active) return;

                    if (!firebaseUser) {
                        setActiveUser(null);
                        setUser(null);
                        setMigration(null);
                        setStatus("signed-out");
                        return;
                    }

                    setUser({
                        uid: firebaseUser.uid,
                        email: firebaseUser.email || "",
                        name: firebaseUser.displayName || "",
                    });
                    setActiveUser(firebaseUser.uid);
                    setStatus("loading");
                    hydrate(firebaseUser.uid);
                });
            } catch (err) {
                console.error("Firebase could not start.", err);
                setError(err);
                if (active) setStatus("signed-out");
            }
        })();

        return () => {
            active = false;
            unsubscribe();
        };
    }, [configured, hydrate]);

    const requireClient = useCallback(async () => {
        const client = await getFirebaseClient();
        if (!client) {
            const err = new Error("Firebase is not configured");
            err.code = "auth/no-backend";
            throw err;
        }
        return client;
    }, []);

    const signInEmail = useCallback(async (email, password) => {
        const client = await requireClient();
        await client.authModule.signInWithEmailAndPassword(client.auth, email, password);
    }, [requireClient]);

    const signUpEmail = useCallback(async (email, password, name) => {
        const client = await requireClient();
        const credential = await client.authModule.createUserWithEmailAndPassword(
            client.auth,
            email,
            password
        );
        const cleanName = String(name || "").trim();
        if (cleanName && credential?.user) {
            await client.authModule.updateProfile(credential.user, { displayName: cleanName });
            setUser((current) => (current ? { ...current, name: cleanName } : current));
        }
    }, [requireClient]);

    const signInGoogle = useCallback(async () => {
        const client = await requireClient();
        const provider = new client.authModule.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        try {
            await client.authModule.signInWithPopup(client.auth, provider);
        } catch (err) {
            const code = err?.code || "";
            if (
                code === "auth/popup-blocked" ||
                code === "auth/operation-not-supported-in-this-environment" ||
                code === "auth/cancelled-popup-request"
            ) {
                await client.authModule.signInWithRedirect(client.auth, provider);
                return;
            }
            throw err;
        }
    }, [requireClient]);

    const signOutUser = useCallback(async () => {
        try {
            await flushPendingSaves();
        } catch (err) {
            console.warn("Could not flush pending saves before signing out.", err);
        }
        const client = await getFirebaseClient();
        if (client) await client.authModule.signOut(client.auth);
        clearLocalData();
        setActiveUser(null);
        setUser(null);
        setMigration(null);
        setStatus("signed-out");
    }, []);

    const migrateLocalData = useCallback(async () => {
        if (!user?.uid) return;
        setStatus("loading");
        try {
            await uploadLocalData(user.uid);
        } catch (err) {
            console.warn("Could not upload the device data.", err);
            setError(err);
        }
        setMigration(null);
        setStatus("signed-in");
        setDataVersion((value) => value + 1);
    }, [user]);

    const skipMigration = useCallback(() => {
        clearLocalData();
        setMigration(null);
        setStatus("signed-in");
        setDataVersion((value) => value + 1);
    }, []);

    const continueAsGuest = useCallback(() => {
        setActiveUser(null);
        setUser(null);
        setStatus("guest");
        setDataVersion((value) => value + 1);
    }, []);

    const leaveGuest = useCallback(() => {
        setStatus("signed-out");
    }, []);

    const value = useMemo(() => ({
        configured,
        status,
        user,
        dataVersion,
        migration,
        error,
        signInEmail,
        signUpEmail,
        signInGoogle,
        signOutUser,
        migrateLocalData,
        skipMigration,
        continueAsGuest,
        leaveGuest,
    }), [
        configured,
        status,
        user,
        dataVersion,
        migration,
        error,
        signInEmail,
        signUpEmail,
        signInGoogle,
        signOutUser,
        migrateLocalData,
        skipMigration,
        continueAsGuest,
        leaveGuest,
    ]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used inside AuthProvider");
    return context;
}
