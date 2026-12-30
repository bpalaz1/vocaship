"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Trash2, Mail, ShieldAlert, CheckCircle2 } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export default function DeleteAccountPage() {
  const { language } = useLanguage();
  const isTr = language === "tr";
  const [emailInput, setEmailInput] = useState("");

  const cleanEmail = emailInput.trim();
  const subject = isTr
    ? "Hesap Silme Talebi / Account Deletion Request"
    : "Account Deletion Request / Hesap Silme Talebi";
  const body = isTr
    ? `Merhaba VocaShip Ekibi,\n\nAşağıdaki kayıtlı hesabıma ait tüm kişisel verilerimin ve hesabımın silinmesini talep ediyorum.\n\nKayıtlı E-posta: ${cleanEmail || "[e-posta adresiniz]"}\n\nTeşekkürler.`
    : `Hello VocaShip Team,\n\nPlease permanently delete my VocaShip account and associated personal data.\n\nRegistered Email: ${cleanEmail || "[your registered email]"}\n\nThank you.`;
  const mailtoHref = `mailto:info@vocaship.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <main className="min-h-screen bg-slate-50 dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-3xl mx-auto px-6 py-12 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isTr ? "Ana Sayfaya Dön" : "Back to Home"}</span>
          </Link>

          <div className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-400">
            <Link href="/privacy" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-2 transition">
              {isTr ? "Gizlilik Politikası" : "Privacy Policy"}
            </Link>
            <span>•</span>
            <Link href="/terms" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-2 transition">
              {isTr ? "Kullanım Koşulları" : "Terms of Service"}
            </Link>
          </div>
        </div>

        <header className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/35 text-rose-800 dark:text-rose-300 text-xs font-bold">
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isTr ? "Hesap ve Veri Silme" : "Delete Account & Data"}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
            {isTr ? "Hesap ve Veri Silme" : "Delete Account & Data"}
          </h1>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isTr ? "Son Güncelleme: Aralık 2026" : "Last Updated: December 2026"}
          </p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>{isTr ? "1. Hangi Veriler Silinir?" : "1. What Data Is Deleted"}</span>
            </h2>
            <p>
              {isTr
                ? "Hesap silme talebiniz doğrulandıktan sonra aşağıdaki veriler sistemlerimizden kalıcı olarak kaldırılır:"
                : "Once your deletion request is verified, the following data is permanently removed from our systems:"}
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>{isTr ? "Hesap Bilgileri:" : "Account Information:"}</strong>{" "}
                {isTr
                  ? "Ad soyad, e-posta adresi, kullanıcı adı ve profil görseli."
                  : "Full name, email address, username, and profile avatar."}
              </li>
              <li>
                <strong>{isTr ? "Öğrenme Verileri:" : "Learning Data:"}</strong>{" "}
                {isTr
                  ? "Oluşturulan kelime desteleri, kartlar ve SM-2 tekrar geçmişi."
                  : "Created vocabulary decks, flashcards, and SM-2 review history."}
              </li>
              <li>
                <strong>{isTr ? "Etkinlik & Pratik Geçmişi:" : "Practice & Activity History:"}</strong>{" "}
                {isTr
                  ? "Okuma, yazma ve konuşma pratik kayıtları."
                  : "Reading, writing, and speaking practice logs."}
              </li>
              <li>
                <strong>{isTr ? "Profil Tercihleri:" : "Profile Preferences:"}</strong>{" "}
                {isTr
                  ? "Seçili arayüz dili, tema, ses ve bildirim ayarları."
                  : "Interface language, theme, voice, and notification preferences."}
              </li>
            </ul>
          </section>

          <section className="space-y-2 p-4 rounded-2xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/25">
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{isTr ? "2. Yasal Olarak Saklanan Veriler" : "2. Data Retained for Legal Reasons"}</span>
            </h2>
            <p className="text-xs sm:text-sm text-amber-950 dark:text-amber-100/90 leading-relaxed">
              {isTr
                ? "Ödeme, fatura, iade ve vergi kayıtları; finansal denetim ve ilgili mevzuattaki yasal saklama süreleri kapsamında anonimleştirilerek veya kanunun öngördüğü süre boyunca saklanabilir."
                : "Payment, invoice, refund, and tax records may be retained in anonymized form or for the duration required by applicable financial, tax, and regulatory retention laws."}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {isTr ? "3. Hesabınızı Nasıl Silebilirsiniz?" : "3. How to Delete Your Account"}
            </h2>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isTr ? "Seçenek 1: E-posta ile Talep" : "Option 1: Request via Email"}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {isTr ? (
                  <>
                    Kayıtlı e-posta adresinizden{" "}
                    <a href="mailto:info@vocaship.com" className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline">
                      info@vocaship.com
                    </a>{" "}
                    adresine <strong>&ldquo;Hesap Silme Talebi / Account Deletion Request&rdquo;</strong> konusuyla mesaj gönderin. Talebiniz genellikle <strong>en geç 7 iş günü</strong> içinde tamamlanır.
                  </>
                ) : (
                  <>
                    Send an email from your registered address to{" "}
                    <a href="mailto:info@vocaship.com" className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline">
                      info@vocaship.com
                    </a>{" "}
                    with the subject <strong>&ldquo;Account Deletion Request / Hesap Silme Talebi&rdquo;</strong>. Requests are typically completed within <strong>7 business days</strong>.
                  </>
                )}
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isTr ? "Seçenek 2: Hızlı Talep Başlat" : "Option 2: Quick Deletion Request"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {isTr
                  ? "Kayıtlı e-posta adresinizi aşağıya yazıp hazır konulu silme e-postasını tek tıkla açabilirsiniz."
                  : "Enter your registered email below to open a pre-filled account deletion email in one click."}
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder={isTr ? "ornek@eposta.com" : "you@example.com"}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                />
                <a
                  href={mailtoHref}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-rose-600/20 transition whitespace-nowrap"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>{isTr ? "Silme Talebi Gönder" : "Send Deletion Request"}</span>
                </a>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
