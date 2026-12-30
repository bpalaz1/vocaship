"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Mail } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export default function TermsOfServicePage() {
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
            href="/privacy"
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition underline-offset-2 hover:underline"
          >
            {isTr ? "Gizlilik Politikası →" : "Privacy Policy →"}
          </Link>
        </div>

        <header className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-100 dark:bg-indigo-500/15 border border-indigo-300 dark:border-indigo-500/35 text-indigo-800 dark:text-indigo-300 text-xs font-bold">
            <FileText className="w-3.5 h-3.5" />
            <span>{isTr ? "Kullanım Koşulları" : "Terms of Service"}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
            {isTr ? "VocaShip Kullanım Koşulları" : "VocaShip Terms of Service"}
          </h1>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isTr ? "Son Güncelleme: Aralık 2026" : "Last Updated: December 2026"}
          </p>
        </header>

        {isTr ? (
          <div className="space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                1. Hizmet Tanımı
              </h2>
              <p>
                VocaShip; çok dilli kelime öğrenimi (SM-2), okuma odası, yazma ve konuşma pratikleri, etkileşimli oyunlar, canlı sınıflar ve küresel dil kulüpleri sunan çevrim içi bir eğitim platformudur.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Hesap Sorumluluğu
              </h2>
              <p>
                Kullanıcılar kayıt sırasında doğru ve güncel bilgi vermekle, hesap şifrelerinin güvenliğini korumakla ve hesapları üzerinden gerçekleştirilen işlemlerden sorumlu olmakla yükümlüdür. Hesaplar başkalarıyla paylaşılamaz; platform aynı anda sınırlı sayıda aktif cihaz oturumuna izin verebilir.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Abonelik, Cüzdan ve İptal/İade
              </h2>
              <p>
                PRO abonelikleri, ücretli sınıf ve kulüp biletleri ilgili ödeme sağlayıcılarının (ör. Paddle ve yerel ödeme kuruluşları) koşulları kapsamında işlenir. Abonelikler istenildiği zaman iptal edilebilir; iptal sonrası mevcut dönem sonuna kadar erişim devam eder.
              </p>
              <p>
                Ön ödemeli cüzdan bakiyesi yalnızca platform içi ders/kulüp/abonelik ödemelerinde kullanılır ve kartla yüklenen bakiyeler nakit olarak çekilemez. Eğitmen (%88 hakediş) ve onaylı referans kazançları yalnızca belirlenen alt limit ve doğrulama kuralları sağlandığında çekim talebine konu edilebilir.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. İçerik ve Yapay Zekâ Kullanımı
              </h2>
              <p>
                Platformda yapay zekâ tarafından üretilen çeviriler, hikâyeler, konuşma/yazma geri bildirimleri ve öneriler yalnızca <strong>eğitim ve pratik amaçlıdır</strong>. Bu içeriklerin %100 kesin doğruluk, eksiksizlik veya resmî sınav puanı garantisi bulunmamaktadır.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                5. Bağımsız Platform Bildirimi
              </h2>
              <p>
                VocaShip bağımsız bir eğitim platformudur. Platformda referans verilen sınav veya kurum adları (ör. IELTS, TOEFL, YDS vb.) ilgili hak sahiplerine aittir ve VocaShip’in bu kuruluşlarla herhangi bir resmî bağlantısı, ortaklığı veya onayı yoktur.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                6. İletişim
              </h2>
              <p>
                Kullanım koşulları, abonelik veya destek talepleriniz için bizimle iletişime geçebilirsiniz:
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
                1. Service Description
              </h2>
              <p>
                VocaShip is an online educational platform offering multilingual vocabulary learning (SM-2), reading rooms, writing and speaking practice studios, interactive games, live classrooms, and global language clubs.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                2. Account Responsibility
              </h2>
              <p>
                Users agree to provide accurate and up-to-date information during registration, maintain the confidentiality of their credentials, and accept responsibility for activity under their account. Accounts may not be shared, and concurrent active device sessions may be limited for security.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                3. Subscriptions, Wallet &amp; Cancellation/Refunds
              </h2>
              <p>
                PRO subscriptions and paid classroom or club tickets are processed under the terms of our payment providers (such as Paddle and supported regional processors). Subscriptions may be canceled at any time, and access continues until the end of the current billing period.
              </p>
              <p>
                Prepaid wallet balances are intended strictly for in-platform bookings and subscriptions and cannot be withdrawn as cash. Only verified instructor earnings (88% share) and approved referral commissions may be requested for payout once minimum threshold requirements are met.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                4. Content &amp; AI Usage
              </h2>
              <p>
                AI-generated translations, stories, writing/speaking feedback, and suggestions are provided strictly for <strong>educational and practice purposes</strong> and carry no guarantee of absolute accuracy, completeness, or official exam scores.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                5. Independent Platform Notice
              </h2>
              <p>
                VocaShip is an independent educational platform. Any referenced exam names or trademarks (e.g., IELTS, TOEFL, YDS) belong to their respective owners; VocaShip has no official affiliation, endorsement, or sponsorship with those organizations.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                6. Contact
              </h2>
              <p>
                For questions regarding these terms, billing, or support, please reach out to us at:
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
