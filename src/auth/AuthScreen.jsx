import { useEffect, useState } from "react";
import { Languages, Loader2, Lock, Mail, Moon, Sun, UserRound } from "lucide-react";

import { useI18n } from "../i18n";
import { useAuth } from "./AuthProvider";
import nerhadouMark from "../assets/nerhadou-mark.js";
import "./auth.css";

function errorText(code, ar) {
    const messages = {
        "auth/invalid-email": ["الإيميل ده مش مكتوب صح.", "That email address is not valid."],
        "auth/missing-password": ["اكتب كلمة السر.", "Enter your password."],
        "auth/weak-password": ["كلمة السر لازم 6 حروف أو أرقام على الأقل.", "Password must be at least 6 characters."],
        "auth/email-already-in-use": ["الإيميل ده معمول عليه حساب بالفعل، سجّل دخول.", "This email already has an account. Sign in instead."],
        "auth/user-not-found": ["مفيش حساب بالإيميل ده.", "No account uses that email."],
        "auth/wrong-password": ["كلمة السر غلط.", "Wrong password."],
        "auth/invalid-credential": ["الإيميل أو كلمة السر غلط.", "Email or password is wrong."],
        "auth/invalid-login-credentials": ["الإيميل أو كلمة السر غلط.", "Email or password is wrong."],
        "auth/too-many-requests": ["محاولات كتير، استنى شوية وجرب تاني.", "Too many attempts. Wait a moment and try again."],
        "auth/network-request-failed": ["مفيش اتصال بالنت. جرب تاني لما يرجع.", "No connection. Try again when you are back online."],
        "auth/operation-not-allowed": ["طريقة الدخول دي مش مفعّلة في إعدادات المشروع.", "This sign-in method is not enabled for the project."],
        "auth/unauthorized-domain": ["الدومين ده مش مضاف في إعدادات المشروع.", "This domain is not authorized for the project."],
        "auth/popup-closed-by-user": ["اتقفلت نافذة جوجل قبل ما الدخول يخلص.", "The Google window closed before sign-in finished."],
        "auth/account-exists-with-different-credential": ["الإيميل ده متسجل بطريقة تانية، جرب تدخل بكلمة السر.", "This email is registered another way. Try signing in with the password."],
        "auth/no-backend": ["إعدادات الخدمة مش مكتملة.", "The account service is not configured yet."],
    };
    const entry = messages[code];
    if (entry) return ar ? entry[0] : entry[1];
    return ar ? `حصلت مشكلة (${code || "unknown"}).` : `Something went wrong (${code || "unknown"}).`;
}

function AuthScreen() {
    const { language, toggleLanguage, t } = useI18n();
    const ar = language === "ar";
    const { signInEmail, signUpEmail, signInGoogle, continueAsGuest } = useAuth();

    const [mode, setMode] = useState("signin");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const [theme, setTheme] = useState(() => {
        try {
            const saved = localStorage.getItem("visit-planner-theme");
            if (saved) return JSON.parse(saved);
        } catch {
            /* fall through to the system choice */
        }
        return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    });

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
    }, [theme]);

    const toggleTheme = () => {
        const next = theme === "dark" ? "light" : "dark";
        setTheme(next);
        try {
            localStorage.setItem("visit-planner-theme", JSON.stringify(next));
        } catch {
            /* the choice still applies to this session */
        }
    };

    const submit = async (event) => {
        event.preventDefault();
        if (busy) return;
        setError("");
        setBusy(true);
        try {
            if (mode === "signup") {
                await signUpEmail(email.trim(), password, name);
            } else {
                await signInEmail(email.trim(), password);
            }
        } catch (err) {
            setError(errorText(err?.code || "", ar));
        } finally {
            setBusy(false);
        }
    };

    const google = async () => {
        if (busy) return;
        setError("");
        setBusy(true);
        try {
            await signInGoogle();
        } catch (err) {
            setError(errorText(err?.code || "", ar));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-top-actions">
                <button type="button" className="auth-ghost-button" onClick={toggleLanguage}>
                    <Languages size={17} />
                    <span>{ar ? "EN" : "عربي"}</span>
                </button>
                <button type="button" className="auth-ghost-button" onClick={toggleTheme}>
                    {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                </button>
            </div>

            <div className="auth-card">
                <div className="auth-brand">
                    <img src={nerhadouMark} alt="" className="auth-logo" />
                    <div>
                        <h1>{t("authTitle")}</h1>
                        <p>{t("authSubtitle")}</p>
                    </div>
                </div>

                <div className="auth-tabs" role="tablist">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "signin"}
                        className={mode === "signin" ? "active" : ""}
                        onClick={() => { setMode("signin"); setError(""); }}
                    >
                        {t("authSignInTab")}
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === "signup"}
                        className={mode === "signup" ? "active" : ""}
                        onClick={() => { setMode("signup"); setError(""); }}
                    >
                        {t("authSignUpTab")}
                    </button>
                </div>

                <form className="auth-form" onSubmit={submit}>
                    {mode === "signup" && (
                        <label className="auth-field">
                            <span>{t("authName")}</span>
                            <div className="auth-input">
                                <UserRound size={17} />
                                <input
                                    type="text"
                                    value={name}
                                    onChange={(event) => setName(event.target.value)}
                                    placeholder={t("authNamePlaceholder")}
                                    autoComplete="name"
                                />
                            </div>
                        </label>
                    )}

                    <label className="auth-field">
                        <span>{t("authEmail")}</span>
                        <div className="auth-input">
                            <Mail size={17} />
                            <input
                                type="email"
                                value={email}
                                onChange={(event) => setEmail(event.target.value)}
                                placeholder="name@example.com"
                                autoComplete="email"
                                required
                                dir="ltr"
                            />
                        </div>
                    </label>

                    <label className="auth-field">
                        <span>{t("authPassword")}</span>
                        <div className="auth-input">
                            <Lock size={17} />
                            <input
                                type="password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                placeholder="••••••••"
                                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                                minLength={6}
                                required
                                dir="ltr"
                            />
                        </div>
                    </label>

                    {error && <p className="auth-error">{error}</p>}

                    <button type="submit" className="auth-primary" disabled={busy}>
                        {busy ? <Loader2 size={18} className="auth-spin" /> : null}
                        {mode === "signup" ? t("authSignUpCta") : t("authSignInCta")}
                    </button>
                </form>

                <div className="auth-divider"><span>{t("authOr")}</span></div>

                <button type="button" className="auth-google" onClick={google} disabled={busy}>
                    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
                        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.4 5.4 2.5 13.2l7.8 6.1C12.2 13.3 17.6 9.5 24 9.5z" />
                        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-2.8-.4-4.1H24v8.4h12.5c-.3 2.1-1.6 5.2-4.7 7.3l7.6 5.9c4.5-4.1 6.7-10.2 6.7-17.5z" />
                        <path fill="#FBBC05" d="M10.3 28.7A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.5 10.8l7.8-6.1z" />
                        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.8-5.9l-7.6-5.9c-2 1.4-4.7 2.4-8.2 2.4-6.4 0-11.8-3.8-13.7-9.1l-7.8 6.1C6.4 42.6 14.6 48 24 48z" />
                    </svg>
                    <span>{t("authGoogle")}</span>
                </button>

                <button type="button" className="auth-link" onClick={continueAsGuest}>
                    {t("authGuest")}
                </button>
                <p className="auth-note">{t("authGuestNote")}</p>
            </div>

            <p className="auth-disclaimer">{t("disclaimer")}</p>
        </div>
    );
}

export default AuthScreen;
