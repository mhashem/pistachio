import { cn } from "@/lib/utils"
import { StatusDot, type StatusDotVariant } from "./status-dot"

interface ToolCallBlockProps {
  toolName: string
  args?: string
  variant?: StatusDotVariant
  children?: React.ReactNode
  className?: string
}

export function ToolCallBlock({
  toolName,
  args,
  variant = "success",
  children,
  className,
}: ToolCallBlockProps) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <div className="flex items-start gap-2.5 font-mono text-sm">
        <StatusDot variant={variant} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <span className="text-terminal-bold font-bold">{toolName}</span>
          {args && (
            <span className="text-terminal-text">({args})</span>
          )}
        </div>
      </div>
      {children && (
        <div className="ml-5">{children}</div>
      )}
    </div>
  )
}
