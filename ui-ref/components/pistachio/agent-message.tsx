import { cn } from "@/lib/utils"
import { StatusDot, type StatusDotVariant } from "./status-dot"

interface AgentMessageProps {
  children: React.ReactNode
  variant?: StatusDotVariant
  className?: string
}

export function AgentMessage({
  children,
  variant = "success",
  className,
}: AgentMessageProps) {
  return (
    <div className={cn("flex items-start gap-2.5 font-mono text-sm", className)}>
      <StatusDot variant={variant} className="mt-1.5" />
      <div className="min-w-0 flex-1 text-terminal-text leading-relaxed">
        {children}
      </div>
    </div>
  )
}
