import { cn } from "@/lib/utils"

interface FilePreviewLine {
  lineNumber: number
  content: string
  highlight?: "bold" | "dim" | "error" | "warning"
}

interface FilePreviewProps {
  lines: FilePreviewLine[]
  className?: string
}

const highlightClasses = {
  bold: "text-terminal-bold font-bold",
  dim: "text-terminal-dim",
  error: "text-terminal-error",
  warning: "text-terminal-warning",
}

export function FilePreview({ lines, className }: FilePreviewProps) {
  return (
    <div
      className={cn(
        "border-l-2 border-diff-border font-mono text-sm overflow-x-auto",
        className
      )}
      role="region"
      aria-label="File preview"
    >
      {lines.map((line, i) => (
        <div key={i} className="flex">
          <span className="w-8 shrink-0 text-right pr-2 select-none text-terminal-dim">
            {line.lineNumber}
          </span>
          <span
            className={cn(
              "flex-1 px-2",
              line.highlight ? highlightClasses[line.highlight] : "text-terminal-text"
            )}
          >
            {line.content}
          </span>
        </div>
      ))}
    </div>
  )
}
