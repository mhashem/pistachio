"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"
import { KeyboardHint } from "./keyboard-hint"

interface ConfirmationOption {
  label: string
  shortcut?: string
}

interface ConfirmationDialogProps {
  question: string
  fileName?: string
  options: ConfirmationOption[]
  onSelect?: (index: number) => void
  className?: string
}

export function ConfirmationDialog({
  question,
  fileName,
  options,
  onSelect,
  className,
}: ConfirmationDialogProps) {
  const [selected, setSelected] = useState(0)

  return (
    <div className={cn("font-mono text-sm border-l-2 border-diff-border pl-3", className)}>
      <p className="text-terminal-text mb-2">
        {question}{" "}
        {fileName && (
          <span className="text-terminal-bold font-bold">{fileName}</span>
        )}
        ?
      </p>
      <div className="flex flex-col gap-0.5">
        {options.map((opt, i) => (
          <button
            key={i}
            onClick={() => {
              setSelected(i)
              onSelect?.(i)
            }}
            className={cn(
              "flex items-center gap-2 text-left cursor-pointer px-1 py-0.5 rounded transition-colors",
              i === selected
                ? "text-terminal-bold"
                : "text-terminal-dim hover:text-terminal-text"
            )}
          >
            <span className="w-4 text-terminal-success">
              {i === selected ? "\u203A" : " "}
            </span>
            <span>
              {i + 1}. {opt.label}
              {opt.shortcut && (
                <span className="text-terminal-dim"> ({opt.shortcut})</span>
              )}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-3">
        <KeyboardHint>Esc to cancel</KeyboardHint>
        <KeyboardHint>{"·"}</KeyboardHint>
        <KeyboardHint>Tab to amend</KeyboardHint>
      </div>
    </div>
  )
}
