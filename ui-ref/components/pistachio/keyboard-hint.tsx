import { cn } from "@/lib/utils"

interface KeyboardHintProps {
  children: React.ReactNode
  className?: string
}

export function KeyboardHint({ children, className }: KeyboardHintProps) {
  return (
    <span className={cn("text-terminal-dim font-mono text-xs", className)}>
      {children}
    </span>
  )
}

interface KbdProps {
  children: React.ReactNode
  className?: string
}

export function Kbd({ children, className }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono rounded",
        "bg-secondary text-secondary-foreground border border-border",
        className
      )}
    >
      {children}
    </kbd>
  )
}
