import { cn } from "@/lib/utils"

export interface DiffLine {
  type: "context" | "added" | "removed"
  lineNumber: number
  content: string
}

interface DiffViewerProps {
  lines: DiffLine[]
  className?: string
}

export function DiffViewer({ lines, className }: DiffViewerProps) {
  return (
    <div
      className={cn("border-l-2 border-diff-border font-mono text-sm overflow-x-auto", className)}
      role="region"
      aria-label="Diff view"
    >
      {lines.map((line, i) => (
        <div
          key={i}
          className={cn(
            "flex",
            line.type === "removed" && "bg-diff-removed-bg",
            line.type === "added" && "bg-diff-added-bg"
          )}
        >
          <span className="w-8 shrink-0 text-right pr-2 select-none text-terminal-dim">
            {line.lineNumber}
          </span>
          <span className="w-4 shrink-0 select-none text-center">
            {line.type === "removed" && (
              <span className="text-diff-removed-text">-</span>
            )}
            {line.type === "added" && (
              <span className="text-diff-added-text">+</span>
            )}
          </span>
          <span
            className={cn(
              "flex-1 px-1",
              line.type === "removed" && "text-diff-removed-text",
              line.type === "added" && "text-diff-added-text",
              line.type === "context" && "text-terminal-text"
            )}
          >
            {line.content}
          </span>
        </div>
      ))}
    </div>
  )
}
