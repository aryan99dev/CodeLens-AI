import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] leading-none",
  {
    variants: {
      variant: {
        default: "border-edge bg-elevated text-muted",
        accent: "border-accent/25 bg-accent/10 text-accent",
        emerald: "border-emerald/25 bg-emerald/10 text-emerald",
        amber: "border-amber/25 bg-amber/10 text-amber",
        muted: "border-transparent bg-white/[0.04] text-faint",
        outline: "border-edge bg-transparent text-muted",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
