import { useEffect } from "react";

import { useAuth } from "./AuthProvider";
import AuthScreen from "./AuthScreen";
import MigrationScreen from "./MigrationScreen";
import { useI18n } from "../i18n";
import App from "../App";
import nerhadouMark from "../assets/nerhadou-mark.js";
import "./auth.css";

function applyStoredTheme() {
    let theme = "light";
    try {
        const saved = localStorage.getItem("visit-planner-theme");
        if (saved) theme = JSON.parse(saved);
        else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) theme = "dark";
    } catch {
        /* keep the light default */
    }
    document.documentElement.dataset.theme = theme;
}

function Splash() {
    const { language } = useI18n();
    return (
        <div className="auth-page">
            <div className="auth-splash">
                <img src={nerhadouMark} alt="" className="auth-logo" />
                <p>{language === "ar" ? "بنجهز حسابك..." : "Loading your account..."}</p>
            </div>
        </div>
    );
}

function AppGate() {
    const { status, dataVersion } = useAuth();

    useEffect(() => {
        if (status !== "signed-in" && status !== "guest" && status !== "no-backend") {
            applyStoredTheme();
        }
    }, [status]);

    if (status === "no-backend") return <App />;
    if (status === "signed-out") return <AuthScreen />;
    if (status === "needs-migration") return <MigrationScreen />;
    if (status === "signed-in" || status === "guest") return <App key={dataVersion} />;
    return <Splash />;
}

export default AppGate;
