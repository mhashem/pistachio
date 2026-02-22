"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

interface CollapsibleRegionProps {
  lineCount: number
  hotkey?: string
  children: React.ReactNode
  className?: string
  defaultExpanded?: boolean
}

export function CollapsibleRegion({
  lineCount,
  hotkey = "ctrl+o",
  children,
  className,
  defaultExpanded = false,
}: CollapsibleRegionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className={cn(
          "flex items-center gap-1 font-mono text-sm text-terminal-dim",
          "hover:text-terminal-text transition-colors cursor-pointer",
          className
        )}
      >
        <span>{"..."}</span>
        <span className="text-terminal-text">
          +{lineCount} lines
        </span>
        <span>({hotkey} to expand)</span>
      </button>
    )
  }

  return (
    <div className={cn("font-mono text-sm", className)}>
      <button
        onClick={() => setExpanded(false)}
        className="text-terminal-dim hover:text-terminal-text text-xs mb-1 cursor-pointer transition-colors"
      >
        collapse
      </button>
      {children}
    </div>
  )
}
