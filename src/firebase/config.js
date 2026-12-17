// Firebase web app config.
//
// These are public client identifiers (they ship inside the built JS bundle),
// not secrets. Fill them from:
//   Firebase console -> Project settings -> General -> Your apps -> Web app
//
// While they are empty the planner behaves exactly as before: everything stays
// in this browser and no sign-in screen is shown.
export const firebaseConfig = {
    apiKey: "AIzaSyC-Po5AA50_cUY-_XqfU-h3mGWHoouZdzQ",
    authDomain: "nerhadou-planner.firebaseapp.com",
    projectId: "nerhadou-planner",
    storageBucket: "nerhadou-planner.firebasestorage.app",
    messagingSenderId: "329386040673",
    appId: "1:329386040673:web:269714972cc8cfa37cb920",
};

export const isFirebaseConfigured = Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);
