import { cn } from "@/lib/utils"

interface TreeConnectorProps {
  children: React.ReactNode
  className?: string
}

export function TreeConnector({ children, className }: TreeConnectorProps) {
  return (
    <div className={cn("flex gap-2 font-mono text-sm", className)}>
      <span className="text-terminal-dim shrink-0" aria-hidden="true">
        {"  \u2514"}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
