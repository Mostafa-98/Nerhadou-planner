import { useState } from "react";
import { CloudUpload, Loader2, Trash2 } from "lucide-react";

import { useI18n } from "../i18n";
import { useAuth } from "./AuthProvider";
import nerhadouMark from "../assets/nerhadou-mark.js";
import "./auth.css";

function MigrationScreen() {
    const { language } = useI18n();
    const ar = language === "ar";
    const { migration, migrateLocalData, skipMigration, signOutUser, user } = useAuth();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const move = async () => {
        setBusy(true);
        setError("");
        try {
            await migrateLocalData();
        } catch (err) {
            setError(ar ? "النقل ما كملش، جرب تاني." : "The copy did not finish. Try again.");
            console.warn(err);
        } finally {
            setBusy(false);
        }
    };

    const skip = () => {
        const ok = window.confirm(
            ar
                ? "هيتمسح اللي على الجهاز وتبدأ من جديد على الحساب. متأكد؟"
                : "This clears the data on this device and starts the account empty. Sure?"
        );
        if (ok) skipMigration();
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                <div className="auth-brand">
                    <img src={nerhadouMark} alt="" className="auth-logo" />
                    <div>
                        <h1>{ar ? "في بيانات على الجهاز ده" : "There is data on this device"}</h1>
                        <p>
                            {ar
                                ? `لقينا ${migration?.keys ?? 0} عنصر محفوظ في المتصفح من استخدام قبل كده. تحب ننقلهم لحسابك؟`
                                : `Found ${migration?.keys ?? 0} saved items in this browser from earlier use. Move them into your account?`}
                        </p>
                    </div>
                </div>

                <p className="auth-note" style={{ marginTop: 0 }}>
                    {user?.email ? (ar ? `الحساب: ${user.email}` : `Account: ${user.email}`) : null}
                </p>

                {error && <p className="auth-error">{error}</p>}

                <button type="button" className="auth-primary" onClick={move} disabled={busy}>
                    {busy ? <Loader2 size={18} className="auth-spin" /> : <CloudUpload size={18} />}
                    {ar ? "انقلها لحسابي" : "Copy them into my account"}
                </button>

                <button type="button" className="auth-secondary" onClick={skip} disabled={busy}>
                    <Trash2 size={17} />
                    {ar ? "ابدأ من غيرها" : "Start without them"}
                </button>

                <button type="button" className="auth-link" onClick={signOutUser} disabled={busy}>
                    {ar ? "تسجيل الخروج" : "Sign out"}
                </button>
            </div>
        </div>
    );
}

export default MigrationScreen;
