import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "./components/Navbar";
import FloatingXP from "./components/FloatingXP";
import ActiveClassBanner from "./components/classroom/ActiveClassBanner";
import MainContentWrapper from "./components/MainContentWrapper";
import PaddleCheckoutListener from "./components/payments/PaddleCheckoutListener";
import TelemetryGeoPing from "./components/TelemetryGeoPing";
import ServiceWorkerRegistrar from "./components/ServiceWorkerRegistrar";
import SessionRemindersProvider from "./components/shared/SessionRemindersProvider";
import ReferralCaptureProvider from "./components/shared/ReferralCaptureProvider";
import AppOpenWordModal from "./components/study/AppOpenWordModal";
import { LanguageProvider } from "./context/LanguageContext";
import { ExperienceProvider } from "./context/ExperienceContext";
import { PersonaProvider } from "./context/PersonaContext";
import { UserStoriesProvider } from "./context/UserStoriesContext";
import { AuthProvider } from "./context/AuthContext";
import { ProfileProvider } from "./context/ProfileContext";
import { ThemeProvider } from "./context/ThemeContext";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#020617",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "VocaShip | Çok Dilli Akıllı Kelime ve Okuma Platformu",
  description: "Bilimsel SM-2 aralıklı tekrar algoritması, çok dilli interaktif okuma odası ve sınıf içi etkileşimli kelime arenası.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "VocaShip",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.svg",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    title: "VocaShip | Çok Dilli Akıllı Kelime ve Okuma Platformu",
    description: "Bilimsel SM-2 aralıklı tekrar algoritması, çok dilli interaktif okuma odası ve sınıf içi etkileşimli kelime arenası.",
    siteName: "VocaShip",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="tr"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased overflow-x-hidden`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var savedTheme = localStorage.getItem('vocaship_app_theme') || localStorage.getItem('vocaship_reader_theme') || 'dark';
                  if (savedTheme !== 'light' && savedTheme !== 'dark' && savedTheme !== 'ocean') savedTheme = 'dark';
                  document.documentElement.setAttribute('data-theme', savedTheme);
                  document.documentElement.classList.toggle('dark', savedTheme === 'dark' || savedTheme === 'ocean');
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-[#dce3ec] text-slate-900 dark:bg-[#0B0F19] dark:text-slate-100 selection:bg-indigo-500 selection:text-white overflow-x-hidden w-full max-w-[100vw] transition-colors duration-150">
        <ThemeProvider>
          <AuthProvider>
            <ProfileProvider>
              <LanguageProvider>
                <ExperienceProvider>
                  <PersonaProvider>
                    <UserStoriesProvider>
                      {/* Global Paddle.js ?_ptxn= Overlay Checkout Dinleyicisi */}
                      <PaddleCheckoutListener />

                      {/* Oturum Başına 1 Kez Hafif Coğrafi Konum & Ziyaret Telemetrisi */}
                      <TelemetryGeoPing />

                      {/* PWA Service Worker Kaydı */}
                      <ServiceWorkerRegistrar />

                      {/* Global Floating XP Bildirimi */}
                      <FloatingXP />

                      {/* Global ?ref=KOD Referans Yakalayıcı */}
                      <ReferralCaptureProvider />

                      {/* Global Oturum Hatırlatıcıları (15 dk öncesi & başlangıç anı) */}
                      <SessionRemindersProvider />

                      {/* Uygulama Açılışında Aktif Hatırlama SM-2 Kelime Kartı */}
                      <AppOpenWordModal />

                      {/* Global Ortak Navbar */}
                      <Navbar />

                      {/* Sayfa İçeriği Kapsayıcısı */}
                      <MainContentWrapper>
                        {/* Aktif Ders Devam Ediyor Geri Dönüş Şeridi */}
                        <ActiveClassBanner />
                        {children}
                      </MainContentWrapper>
                    </UserStoriesProvider>
                  </PersonaProvider>
                </ExperienceProvider>
              </LanguageProvider>
            </ProfileProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
