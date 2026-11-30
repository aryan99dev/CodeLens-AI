import { cn } from "@/lib/utils";

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-4 min-w-[16px] items-center justify-center rounded border border-edge bg-elevated px-1 font-mono text-[9px] leading-none text-faint",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
