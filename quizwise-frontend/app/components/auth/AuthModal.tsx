"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  User,
  Lock,
  Mail,
  BadgeCheck,
  AlertCircle,
  Loader2,
  Sparkles,
  CheckCircle2,
  ArrowLeft,
  KeyRound,
  Gift,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useAppTheme } from "../../context/ThemeContext";
import { useLanguage } from "../../context/LanguageContext";

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "login" | "register";
}

type ModalStep = "form" | "verify" | "forgot_email" | "forgot_reset";

export default function AuthModal({
  isOpen,
  onClose,
  initialTab = "login",
}: AuthModalProps) {
  const router = useRouter();
  const { isDark } = useAppTheme();
  const { t } = useLanguage();
  const {
    login,
    register,
    verifyEmail,
    forgotPassword,
    resetPassword,
    openWelcomeModal,
    gateReason,
    setGateReason,
    sessionRevokedNotice,
    clearSessionRevokedNotice,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<"login" | "register">(initialTab);
  const [step, setStep] = useState<ModalStep>("form");

  const [fullName, setFullName] = useState<string>("");
  const [username, setUsername] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [referralCode, setReferralCode] = useState<string>("");

  const [pendingEmail, setPendingEmail] = useState<string>("");
  const [verificationCode, setVerificationCode] = useState<string>("");
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);

  const [resetEmail, setResetEmail] = useState<string>("");
  const [resetCode, setResetCode] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");

  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setStep("form");
      setErrorMsg(null);
      setInfoMsg(null);
      setVerificationCode("");
      setDevCodeHint(null);
      setResetCode("");
      setNewPassword("");
      try {
        const storedRef = (localStorage.getItem("vocaship_ref_code") || "").trim().toUpperCase();
        setReferralCode(storedRef);
      } catch {
        setReferralCode("");
      }
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    setErrorMsg(null);
    if (step === "form") {
      // keep infoMsg only if returning from reset success
    } else {
      setInfoMsg(null);
    }
  }, [activeTab]);

  if (!isOpen) return null;

  const resetAllFields = () => {
    setFullName("");
    setUsername("");
    setEmail("");
    setPassword("");
    setReferralCode("");
    setPendingEmail("");
    setVerificationCode("");
    setDevCodeHint(null);
    setResetEmail("");
    setResetCode("");
    setNewPassword("");
    setInfoMsg(null);
    setErrorMsg(null);
    setStep("form");
  };

  const handleOpenForgotPassword = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setResetCode("");
    setNewPassword("");
    const prefill = username.trim().includes("@")
      ? username.trim().toLowerCase()
      : email.trim().toLowerCase();
    setResetEmail(prefill);
    setStep("forgot_email");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (activeTab === "register") {
      if (!fullName.trim()) {
        setErrorMsg(t("auth_err_fullname", "Lütfen ad ve soyadınızı girin."));
        return;
      }
      if (!username.trim() || username.trim().length < 2) {
        setErrorMsg(t("auth_err_username_len", "Kullanıcı adı en az 2 karakter olmalıdır."));
        return;
      }
      if (username.includes("@")) {
        setErrorMsg(t("auth_err_username_at", "Kullanıcı adı (rumuz) '@' veya e-posta adresi içeremez."));
        return;
      }
      if (!email.trim() || !email.includes("@")) {
        setErrorMsg(t("auth_err_email_invalid", "Lütfen geçerli bir e-posta adresi girin."));
        return;
      }
      if (!password || password.length < 3) {
        setErrorMsg(t("auth_err_password_len", "Şifre en az 3 karakter olmalıdır."));
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await register(fullName, username, password, email, referralCode);
        if (res.requiresEmailVerification) {
          setPendingEmail(res.email);
          setDevCodeHint(res.devVerificationCode || null);
          setInfoMsg(
            res.message ||
              t("auth_info_verify_sent", "Doğrulama kodu e-posta adresinize gönderildi. Lütfen 6 haneli kodu girin.")
          );
          setStep("verify");
        } else {
          resetAllFields();
          onClose();
          router.push("/");
        }
      } catch (err: any) {
        setErrorMsg(err?.message || t("auth_err_register_failed", "Kayıt işlemi başarısız oldu."));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Giriş Yap sekmesi
    if (!username.trim()) {
      setErrorMsg(t("auth_err_identifier_req", "Lütfen e-posta adresinizi veya kullanıcı adınızı girin."));
      return;
    }
    if (!password || password.length < 3) {
      setErrorMsg(t("auth_err_password_len", "Şifre en az 3 karakter olmalıdır."));
      return;
    }

    setIsSubmitting(true);
    try {
      await login(username, password);
      resetAllFields();
      onClose();
      router.push("/");
    } catch (err: any) {
      setErrorMsg(err?.message || t("auth_err_login_invalid", "E-posta/kullanıcı adı veya şifre hatalı."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanCode = verificationCode.trim();
    if (cleanCode.length < 6) {
      setErrorMsg(t("auth_err_verify_len", "Lütfen 6 haneli doğrulama kodunu eksiksiz girin."));
      return;
    }

    setIsSubmitting(true);
    try {
      await verifyEmail(pendingEmail, cleanCode);
      resetAllFields();
      onClose();
      router.push("/");
    } catch (err: any) {
      setErrorMsg(err?.message || t("auth_err_verify_invalid", "Doğrulama kodu geçersiz."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const clean = resetEmail.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      setErrorMsg(t("auth_err_email_invalid", "Lütfen geçerli bir e-posta adresi girin."));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await forgotPassword(clean);
      setResetEmail(clean);
      setDevCodeHint(res.devCode || null);
      setInfoMsg(res.message);
      setStep("forgot_reset");
    } catch (err: any) {
      setErrorMsg(err?.message || t("auth_err_reset_send_failed", "Sıfırlama kodu gönderilemedi."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanCode = resetCode.trim();
    if (cleanCode.length < 6) {
      setErrorMsg(t("auth_err_reset_code_len", "Lütfen e-postanıza gelen 6 haneli sıfırlama kodunu girin."));
      return;
    }
    if (!newPassword || newPassword.length < 3) {
      setErrorMsg(t("auth_err_new_password_len", "Yeni şifre en az 3 karakter olmalıdır."));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await resetPassword(resetEmail, cleanCode, newPassword);
      setInfoMsg(
        res.message ||
          t("auth_info_password_updated", "Şifreniz başarıyla güncellendi. Yeni şifrenizle giriş yapabilirsiniz.")
      );
      setUsername(resetEmail);
      setPassword("");
      setResetCode("");
      setNewPassword("");
      setActiveTab("login");
      setStep("form");
    } catch (err: any) {
      setErrorMsg(err?.message || t("auth_err_reset_failed", "Şifre sıfırlama işlemi başarısız oldu."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const headerTitle =
    step === "verify"
      ? `📩 ${t("auth_title_verify", "E-postanı Doğrula")}`
      : step === "forgot_email" || step === "forgot_reset"
      ? `🔐 ${t("auth_title_reset", "Şifre Sıfırlama")}`
      : activeTab === "login"
      ? t("welcome_btn_login", "Giriş Yap")
      : t("auth_tab_register", "Kayıt Ol");

  const headerSubtitle =
    step === "verify"
      ? t("auth_sub_verify", "6 haneli onay kodunu girerek yolculuğa başla")
      : step === "forgot_email"
      ? t("auth_sub_forgot_email", "Kayıtlı e-posta adresine sıfırlama kodu gönder")
      : step === "forgot_reset"
      ? t("auth_sub_forgot_reset", "6 haneli kodu ve yeni şifreni belirle")
      : "VocaShip — Sail to Fluency.";

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden text-slate-100"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Üst Dekoratif Parıltı */}
        <div className="absolute -top-20 -right-20 w-52 h-52 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-52 h-52 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        {/* Başlık ve Kapat Butonu */}
        <div
          className={`relative z-10 flex items-center justify-between px-6 pt-6 pb-4 border-b ${
            isDark ? "border-slate-800/80" : "border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-indigo-600 to-sky-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30">
              {step === "verify" || step === "forgot_email" ? (
                <Mail className="w-4 h-4" />
              ) : step === "forgot_reset" ? (
                <KeyRound className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2
                className={`text-base tracking-tight ${
                  isDark ? "text-white font-black" : "text-slate-900 font-bold"
                }`}
              >
                {headerTitle}
              </h2>
              <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {headerSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl transition cursor-pointer ${
              isDark
                ? "bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900"
            }`}
            aria-label={t("close", "Kapat")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === "verify" ? (
          <form
            onSubmit={handleVerifySubmit}
            className="relative z-10 p-6 space-y-4"
            data-testid="auth-verify-form"
          >
            {errorMsg && (
              <div
                data-testid="auth-error-toast"
                className="p-3.5 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-400/30 space-y-1.5">
              <p className="text-xs font-semibold text-sky-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {infoMsg || t("auth_info_code_sent", "Onay kodu e-posta adresinize gönderildi.")}
                </span>
              </p>
              <p className="text-[11px] text-slate-300 font-mono break-all">
                {pendingEmail}
              </p>
              {devCodeHint && (
                <p className="text-[11px] text-amber-300 font-bold pt-1">
                  {t("auth_test_code_lbl", "Test Onay Kodu:")}{" "}
                  <span className="font-mono tracking-widest">
                    {devCodeHint}
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                <span>{t("auth_lbl_verify_code", "6 Haneli Doğrulama Kodu")}</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                data-testid="auth-input-verify-code"
                value={verificationCode}
                onChange={(e) =>
                  setVerificationCode(e.target.value.replace(/\D/g, ""))
                }
                placeholder="000000"
                required
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-sky-400 focus:ring-1 focus:ring-sky-400 text-center text-xl font-black font-mono tracking-[0.45em] text-white placeholder-slate-600 outline-none transition"
              />
            </div>

            <button
              type="submit"
              data-testid="auth-verify-submit-btn"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-emerald-500/25 transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("auth_btn_verifying", "Doğrulanıyor...")}</span>
                </>
              ) : (
                <span>✅ {t("auth_btn_verify_start", "E-postayı Doğrula ve Başla")}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep("form");
                setErrorMsg(null);
              }}
              className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("auth_back_to_register", "Kayıt bilgilerine geri dön")}</span>
            </button>
          </form>
        ) : step === "forgot_email" ? (
          <form
            onSubmit={handleSendResetCode}
            className="relative z-10 p-6 space-y-4"
            data-testid="auth-forgot-email-form"
          >
            {errorMsg && (
              <div
                data-testid="auth-error-toast"
                className="p-3.5 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <p className="text-xs text-slate-300 leading-relaxed">
              {t("auth_forgot_email_desc", "Hesabına bağlı e-posta adresini gir. Sana 15 dakika geçerli 6 haneli tek kullanımlık bir sıfırlama kodu göndereceğiz.")}
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-sky-400" />
                <span>{t("auth_lbl_email", "E-posta Adresi")}</span>
              </label>
              <input
                type="email"
                data-testid="auth-forgot-input-email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder={t("auth_ph_email", "ornek@eposta.com")}
                autoComplete="email"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-sky-400 focus:ring-1 focus:ring-sky-400 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
              />
            </div>

            <button
              type="submit"
              data-testid="auth-forgot-send-btn"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-500 hover:from-indigo-500 hover:to-emerald-400 text-white font-black text-xs sm:text-sm shadow-xl shadow-sky-500/25 transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("auth_btn_sending", "Gönderiliyor...")}</span>
                </>
              ) : (
                <span>📩 {t("auth_btn_send_reset", "Sıfırlama Kodu Gönder")}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep("form");
                setActiveTab("login");
                setErrorMsg(null);
              }}
              className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("auth_back_to_login", "Giriş Yap ekranına dön")}</span>
            </button>
          </form>
        ) : step === "forgot_reset" ? (
          <form
            onSubmit={handleConfirmResetPassword}
            className="relative z-10 p-6 space-y-4"
            data-testid="auth-forgot-reset-form"
          >
            {errorMsg && (
              <div
                data-testid="auth-error-toast"
                className="p-3.5 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-400/30 text-sky-200 text-xs font-semibold space-y-1">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{infoMsg}</span>
                </div>
                {devCodeHint && (
                  <p className="text-[11px] text-amber-300 font-bold pl-6">
                    {t("auth_test_reset_lbl", "Test Sıfırlama Kodu:")}{" "}
                    <span className="font-mono tracking-widest">
                      {devCodeHint}
                    </span>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>{t("auth_lbl_reset_code", "6 Haneli Sıfırlama Kodu")}</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                data-testid="auth-reset-input-code"
                value={resetCode}
                onChange={(e) =>
                  setResetCode(e.target.value.replace(/\D/g, ""))
                }
                placeholder="000000"
                required
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 text-center text-xl font-black font-mono tracking-[0.45em] text-white placeholder-slate-600 outline-none transition"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-indigo-400" />
                <span>{t("auth_lbl_new_password", "Yeni Şifre")}</span>
              </label>
              <input
                type="password"
                data-testid="auth-reset-input-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
              />
            </div>

            <button
              type="submit"
              data-testid="auth-reset-submit-btn"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-emerald-500 hover:from-amber-400 hover:to-emerald-400 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-amber-500/25 transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("auth_btn_updating", "Güncelleniyor...")}</span>
                </>
              ) : (
                <span>🔒 {t("auth_btn_update_password", "Şifreyi Güncelle")}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep("forgot_email");
                setErrorMsg(null);
              }}
              className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("auth_try_different_email", "Farklı e-posta adresi dene")}</span>
            </button>
          </form>
        ) : (
          <>
            {/* İki Sekmeli Seçici: Giriş Yap / Kayıt Ol */}
            <div className="relative z-10 px-6 pt-5">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  data-testid="auth-tab-login"
                  onClick={() => {
                    setInfoMsg(null);
                    setActiveTab("login");
                  }}
                  className={`py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    activeTab === "login"
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {t("welcome_btn_login", "Giriş Yap")}
                </button>
                <button
                  type="button"
                  data-testid="auth-tab-register"
                  onClick={() => {
                    setInfoMsg(null);
                    setActiveTab("register");
                  }}
                  className={`py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    activeTab === "register"
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {t("auth_tab_register", "Kayıt Ol")}
                </button>
              </div>
            </div>

            {/* Sade Form Alanı */}
            <form onSubmit={handleSubmit} className="relative z-10 p-6 space-y-4">
              {activeTab === "login" && sessionRevokedNotice && (
                <div
                  data-testid="auth-session-revoked-banner"
                  className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/50 text-amber-200 text-xs font-semibold flex items-start gap-2.5 shadow-lg animate-in fade-in duration-150"
                >
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-relaxed">
                    {t(
                      "session_revoked_message",
                      "Hesabınıza başka bir cihazdan giriş yapıldığı için bu oturum sonlandırıldı."
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearSessionRevokedNotice}
                    className="p-0.5 rounded-lg text-amber-300/80 hover:text-amber-100 cursor-pointer shrink-0"
                    aria-label={t("close", "Kapat")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {activeTab === "register" && gateReason && (
                <div
                  data-testid="auth-registration-gate-banner"
                  className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-sky-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold leading-relaxed"
                >
                  ✨ {gateReason}
                </div>
              )}

              {activeTab === "login" && (
                <div className="flex items-center justify-between -mt-1">
                  <button
                    type="button"
                    data-testid="auth-back-to-intro-btn"
                    onClick={openWelcomeModal}
                    className="text-[11px] font-semibold text-slate-400 hover:text-sky-300 transition cursor-pointer"
                  >
                    ← {t("auth_view_intro", "Tanıtımı Gör")}
                  </button>
                </div>
              )}

              {infoMsg && (
                <div
                  data-testid="auth-info-toast"
                  className="p-3.5 rounded-2xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center gap-2.5 shadow-lg animate-in fade-in duration-150"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div
                  data-testid="auth-error-toast"
                  className="p-3.5 rounded-2xl bg-rose-950/90 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center gap-2.5 shadow-lg animate-in fade-in duration-150"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* 1. Ad Soyad (Sadece Kayıt) */}
              {activeTab === "register" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <BadgeCheck className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("auth_lbl_fullname", "Ad Soyad")}</span>
                  </label>
                  <input
                    type="text"
                    data-testid="auth-input-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t("auth_ph_fullname", "Adınız ve Soyadınız")}
                    autoComplete="name"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
                  />
                </div>
              )}

              {/* 2. Kullanıcı Adı (Girişte E-posta veya Kullanıcı Adı) */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-indigo-400" />
                  <span>
                    {activeTab === "login"
                      ? t("auth_lbl_login_id", "E-posta veya Kullanıcı Adı")
                      : t("auth_lbl_username", "Kullanıcı Adı (Rumuz)")}
                  </span>
                </label>
                <input
                  type="text"
                  data-testid="auth-input-username"
                  value={username}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (activeTab === "register") {
                      setUsername(val.replace(/@/g, ""));
                    } else {
                      setUsername(val);
                    }
                  }}
                  placeholder={
                    activeTab === "login"
                      ? t("auth_ph_login_id", "ornek@eposta.com veya kullaniciadi")
                      : "username"
                  }
                  autoComplete={activeTab === "login" ? "username" : "off"}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
                />
              </div>

              {/* 3. E-posta Adresi (Sadece Kayıt) */}
              {activeTab === "register" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("auth_lbl_email", "E-posta Adresi")}</span>
                  </label>
                  <input
                    type="email"
                    data-testid="auth-input-email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t("auth_ph_email", "ornek@eposta.com")}
                    autoComplete="email"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
                  />
                </div>
              )}

              {/* 4. Şifre (+ Şifremi Unuttum?) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("auth_lbl_password", "Şifre")}</span>
                  </label>
                  {activeTab === "login" && (
                    <button
                      type="button"
                      data-testid="auth-forgot-password-btn"
                      onClick={handleOpenForgotPassword}
                      className="text-[11px] font-bold text-sky-400 hover:text-sky-300 hover:underline transition cursor-pointer"
                    >
                      {t("auth_forgot_password", "Şifremi Unuttum?")}
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  data-testid="auth-input-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={
                    activeTab === "login" ? "current-password" : "new-password"
                  }
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm text-white placeholder-slate-500 outline-none transition"
                />
              </div>

              {/* 5. Davet Kodu (İsteğe bağlı — Sadece Kayıt) */}
              {activeTab === "register" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t("auth_lbl_referral_code", "Davet Kodu (İsteğe bağlı)")}</span>
                  </label>
                  <input
                    type="text"
                    data-testid="auth-input-referral-code"
                    value={referralCode}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const match = raw.match(/[?&]ref=([A-Za-z0-9_-]+)/i);
                      const cleaned = (match ? match[1] : raw).replace(/\s+/g, "").toUpperCase();
                      setReferralCode(cleaned);
                    }}
                    placeholder={t("auth_ph_referral_code", "Örn: VCA-XXXX")}
                    autoComplete="off"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-xs sm:text-sm font-mono uppercase tracking-wider text-white placeholder-slate-500 outline-none transition"
                  />
                </div>
              )}

              {/* Gönder Butonu */}
              <div className="pt-2">
                <button
                  type="submit"
                  data-testid="auth-submit-btn"
                  disabled={isSubmitting}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-xs sm:text-sm shadow-xl shadow-indigo-600/30 transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("auth_btn_processing", "İşleniyor...")}</span>
                    </>
                  ) : activeTab === "login" ? (
                    <span>{t("welcome_btn_login", "Giriş Yap")}</span>
                  ) : (
                    <span>{t("auth_btn_create_account", "Hesabı Oluştur")}</span>
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
