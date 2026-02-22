import { cn } from "@/lib/utils"

export type StatusDotVariant = "success" | "error" | "warning" | "info"

interface StatusDotProps {
  variant?: StatusDotVariant
  size?: "sm" | "md"
  className?: string
  pulse?: boolean
}

const variantClasses: Record<StatusDotVariant, string> = {
  success: "bg-terminal-success",
  error: "bg-terminal-error",
  warning: "bg-terminal-warning",
  info: "bg-terminal-info",
}

export function StatusDot({
  variant = "success",
  size = "md",
  className,
  pulse = false,
}: StatusDotProps) {
  return (
    <span
      className={cn(
        "inline-block shrink-0 rounded-full",
        size === "sm" ? "h-2 w-2" : "h-2.5 w-2.5",
        variantClasses[variant],
        pulse && "animate-pulse",
        className
      )}
      role="status"
      aria-label={variant}
    />
  )
}
