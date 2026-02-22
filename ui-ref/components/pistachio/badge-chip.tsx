import { cn } from "@/lib/utils"

export type BadgeChipVariant = "run" | "resume" | "default"

interface BadgeChipProps {
  variant?: BadgeChipVariant
  children: React.ReactNode
  className?: string
}

const variantStyles: Record<BadgeChipVariant, string> = {
  run: "bg-badge-run-bg text-badge-run-text font-bold",
  resume: "bg-badge-resume-bg text-badge-resume-text border border-badge-resume-border",
  default: "bg-secondary text-secondary-foreground",
}

export function BadgeChip({
  variant = "default",
  children,
  className,
}: BadgeChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 text-xs font-mono rounded",
        variantStyles[variant],
        className
      )}
    >
      {children}
    </span>
  )
}
