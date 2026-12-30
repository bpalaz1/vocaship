"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Shield, Mail } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export default function PrivacyPolicyPage() {
  const { language } = useLanguage();
  const isTr = language === "tr";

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

          <Link
            href="/terms"
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition underline-offset-2 hover:underline"
          >
            {isTr ? "Kullanım Koşulları →" : "Terms of Service →"}
          </Link>
        </div>

        <header className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
            <Shield className="w-3.5 h-3.5" />
            <span>{isTr ? "Gizlilik Politikası" : "Privacy Policy"}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
            {isTr ? "VocaShip Gizlilik Politikası" : "VocaShip Privacy Policy"}
          </h1>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isTr ? "Son Güncelleme: Aralık 2026" : "Last Updated: December 2026"}
          </p>
        </header>

        {isTr ? (
          <div className="space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1. Toplanan Veriler
              </h2>
              <p>
                VocaShip, hizmeti güvenli ve kişiselleştirilmiş şekilde sunabilmek için yalnızca gerekli verileri işler:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Hesap Bilgileri:</strong> Ad soyad, kullanıcı adı, e-posta adresi, seçilen profil görseli ve dil/ülke tercihleri.
                </li>
                <li>
                  <strong>Öğrenme İlerlemesi:</strong> Kelime desteleri, kartlar, SM-2 tekrar zamanlamaları, okuma/yazma/konuşma pratik geçmişi ve oyun/kulüp katılım kayıtları.
                </li>
                <li>
                  <strong>Ödeme ve Abonelik Durumu:</strong> PRO abonelik durumu, fatura para birimi, cüzdan işlem kayıtları ve işlem referans numaraları. Kart bilgileriniz VocaShip sunucularında saklanmaz; lisanslı ödeme sağlayıcıları tarafından işlenir.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Veri Kullanımı ve Güvenliği
              </h2>
              <p>
                Toplanan veriler yalnızca platform işlevlerini çalıştırmak, öğrenme deneyiminizi kişiselleştirmek, güvenliği sağlamak ve destek taleplerinize yanıt vermek amacıyla kullanılır. Kişisel verileriniz <strong>üçüncü taraflara satılmaz</strong> veya reklam amaçlı kiralanmaz.
              </p>
              <p>
                Tüm iletişim şifreli bağlantılar (HTTPS/TLS) üzerinden yürütülür; şifreler güvenli özetleme (hash) yöntemleriyle korunur ve hesap verileri kullanıcı bazlı erişim izolasyonu ile sınırlandırılır.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Çerezler ve Yerel Depolama
              </h2>
              <p>
                VocaShip; oturumunuzu açık tutmak, arayüz dilinizi, açık/koyu tema seçiminizi ve performans önbelleklerini saklamak için tarayıcı çerezleri ile yerel depolama (<code>localStorage</code> / <code>sessionStorage</code>) alanlarını kullanır.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. Kullanıcı Hakları ve Hesap Silme
              </h2>
              <p>
                Kişisel verilerinize erişme, düzeltme, dışa aktarma veya hesabınızın tamamen silinmesini talep etme hakkına sahipsiniz. Gizlilik, KVKK/GDPR veya hesap silme talepleriniz için bizimle iletişime geçebilirsiniz:
              </p>
              <a
                href="mailto:info@vocaship.com"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono font-bold text-sm hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition"
              >
                <Mail className="w-4 h-4" />
                <span>info@vocaship.com</span>
              </a>
            </section>
          </div>
        ) : (
          <div className="space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1. Data We Collect
              </h2>
              <p>
                VocaShip processes only the information necessary to deliver a secure and personalized learning experience:
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Account Information:</strong> Full name, username, email address, profile avatar, and language/region preferences.
                </li>
                <li>
                  <strong>Learning Progress:</strong> Vocabulary decks, flashcards, SM-2 review schedules, reading/writing/speaking practice history, and game/club participation records.
                </li>
                <li>
                  <strong>Payment &amp; Subscription Status:</strong> PRO plan status, billing currency, wallet transaction ledger, and transaction reference IDs. Payment card details are never stored on VocaShip servers and are handled strictly by authorized payment processors.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Data Usage &amp; Security
              </h2>
              <p>
                Your data is used solely to provide core platform features, personalize your learning journey, protect account security, and respond to support requests. We <strong>do not sell</strong> or rent your personal data to third parties.
              </p>
              <p>
                All network traffic is encrypted via HTTPS/TLS, passwords are stored using secure hashing algorithms, and account records are protected with user-level access isolation.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Cookies &amp; Local Storage
              </h2>
              <p>
                VocaShip uses cookies and browser storage (<code>localStorage</code> / <code>sessionStorage</code>) to keep you signed in, remember your interface language and light/dark theme preferences, and improve page loading performance.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. Your Rights &amp; Account Deletion
              </h2>
              <p>
                You may request access to, correction of, export of, or complete deletion of your personal data and account at any time. For privacy, GDPR, or account deletion inquiries, please contact us at:
              </p>
              <a
                href="mailto:info@vocaship.com"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-mono font-bold text-sm hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition"
              >
                <Mail className="w-4 h-4" />
                <span>info@vocaship.com</span>
              </a>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
