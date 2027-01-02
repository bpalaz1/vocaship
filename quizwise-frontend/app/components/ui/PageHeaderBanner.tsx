"use client";

import React from "react";

export interface PageHeaderBannerProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export default function PageHeaderBanner({
  icon,
  title,
  subtitle,
  badge,
  actions,
  className = "",
}: PageHeaderBannerProps) {
  return (
    <div
      data-theme-preserve="dark"
      className={`w-full bg-[#0B1222] dark:bg-slate-900 border border-slate-800/80 rounded-2xl px-4 py-2 sm:px-5 sm:py-2.5 text-white shadow-md flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between ${className}`}
    >
      <div className="min-w-0 flex flex-col gap-0.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap lg:flex-nowrap">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap flex items-center gap-2 shrink-0">
            {icon && (
              <span className="leading-none shrink-0 inline-flex items-center text-base sm:text-lg [&>svg]:w-[18px] [&>svg]:h-[18px]">
                {icon}
              </span>
            )}
            <span>{title}</span>
          </h1>
          {badge && <div className="shrink-0 flex items-center gap-1.5">{badge}</div>}
        </div>
        {subtitle && (
          <div className="text-xs sm:text-sm font-medium text-slate-300 leading-snug">
            {subtitle}
          </div>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap shrink-0 min-w-0">
          {actions}
        </div>
      )}
    </div>
  );
}
