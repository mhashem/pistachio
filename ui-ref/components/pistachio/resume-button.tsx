"use client"

import { cn } from "@/lib/utils"
import { StatusDot } from "./status-dot"

interface ResumeButtonProps {
  onClick?: () => void
  className?: string
}

export function ResumeButton({ onClick, className }: ResumeButtonProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 px-3 py-1 font-mono text-sm",
        "bg-badge-resume-bg text-badge-resume-text border border-badge-resume-border rounded",
        "hover:border-terminal-text/30 transition-colors cursor-pointer",
        className
      )}
    >
      <StatusDot variant="warning" size="sm" />
      <span>resume</span>
    </button>
  )
}
