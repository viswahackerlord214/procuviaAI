import { cn } from "@/lib/utils";

/** Procuvia mark: three connected nodes forming a supply network inside a rounded hexagon. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-7 w-7", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0b1324" />
      <path d="M10 21.5 16 10.5l6 11" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d="M10 21.5h12" stroke="#34d399" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="10.5" r="2.6" fill="#ffffff" />
      <circle cx="10" cy="21.5" r="2.6" fill="#10b981" />
      <circle cx="22" cy="21.5" r="2.6" fill="#10b981" />
    </svg>
  );
}

export function Logo({ className, collapsed, tone = "dark" }: { className?: string; collapsed?: boolean; tone?: "dark" | "light" }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      {!collapsed && (
        <span className={cn("text-[15px] font-semibold tracking-[0.18em]", tone === "dark" ? "text-navy" : "text-white")}>
          PROCUVIA
        </span>
      )}
    </div>
  );
}
