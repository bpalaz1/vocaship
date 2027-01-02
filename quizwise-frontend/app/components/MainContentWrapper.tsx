"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import MobileBottomTabbar from "./layout/MobileBottomTabbar";

export default function MainContentWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isLiveClubRoomOpen, setIsLiveClubRoomOpen] = useState(false);

  useEffect(() => {
    const syncLiveClub = () => {
      if (typeof document === "undefined") return;
      setIsLiveClubRoomOpen(document.documentElement.dataset.liveClubRoom === "1");
    };
    syncLiveClub();
    window.addEventListener("vocaship_live_club_room_change", syncLiveClub);
    return () => {
      window.removeEventListener("vocaship_live_club_room_change", syncLiveClub);
    };
  }, [pathname]);

  const isBoard = pathname?.startsWith("/classroom/board");
  const hideTabbar =
    isBoard || isLiveClubRoomOpen || pathname?.startsWith("/landing") || pathname?.startsWith("/join");

  return (
    <>
      <div
        className={`flex-1 flex flex-col overflow-x-hidden w-full max-w-[100vw] ${
          isBoard
            ? "pt-0 h-screen overflow-hidden"
            : isLiveClubRoomOpen
            ? "pt-0 min-h-screen"
            : `pt-[calc(4rem+env(safe-area-inset-top))] min-h-[calc(100vh-64px)] ${hideTabbar ? "" : "pb-24 md:pb-0"}`
        }`}
      >
        {children}
      </div>
      {!hideTabbar && <MobileBottomTabbar />}
    </>
  );
}

