// Firebase web app config.
//
// These are public client identifiers (they ship inside the built JS bundle),
// not secrets. Fill them from:
//   Firebase console -> Project settings -> General -> Your apps -> Web app
//
// While they are empty the planner behaves exactly as before: everything stays
// in this browser and no sign-in screen is shown.
export const firebaseConfig = {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: "",
};

export const isFirebaseConfigured = Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);
