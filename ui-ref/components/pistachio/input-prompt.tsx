"use client"

import { cn } from "@/lib/utils"

interface InputPromptProps {
  value?: string
  placeholder?: string
  className?: string
}

export function InputPrompt({
  value = "",
  placeholder,
  className,
}: InputPromptProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-3 py-2 font-mono text-sm",
        "bg-terminal-bg",
        className
      )}
    >
      <span className="text-terminal-dim shrink-0">{">"}</span>
      <div className="flex-1 flex items-center">
        {value ? (
          <span className="text-terminal-text">{value}</span>
        ) : placeholder ? (
          <span className="text-terminal-dim">{placeholder}</span>
        ) : null}
        <span className="inline-block w-2 h-4 bg-terminal-text animate-pulse ml-0.5" />
      </div>
    </div>
  )
}
