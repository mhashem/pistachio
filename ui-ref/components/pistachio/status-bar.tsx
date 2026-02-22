import { cn } from "@/lib/utils"

interface StatusBarProps {
  action?: string
  filePath?: string
  lineNumber?: number
  shortcuts?: string
  className?: string
}

export function StatusBar({
  action,
  filePath,
  lineNumber,
  shortcuts,
  className,
}: StatusBarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 px-3 py-2 font-mono text-sm",
        "border-t border-border bg-card",
        className
      )}
    >
      {action && (
        <div className="flex flex-col">
          <span className="text-terminal-bold font-bold">{action}</span>
          {filePath && <span className="text-terminal-dim">{filePath}</span>}
          {lineNumber !== undefined && (
            <span className="text-terminal-text">{lineNumber}</span>
          )}
        </div>
      )}
      {shortcuts && (
        <div className="flex items-center gap-1 text-terminal-success">
          <span>{"►►"}</span>
          <span className="text-terminal-dim">{shortcuts}</span>
        </div>
      )}
    </div>
  )
}
