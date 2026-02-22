import { cn } from "@/lib/utils"

interface ConversationStreamProps {
  children: React.ReactNode
  className?: string
}

export function ConversationStream({ children, className }: ConversationStreamProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 p-4 overflow-y-auto font-mono",
        "bg-terminal-bg text-terminal-text",
        className
      )}
      role="log"
      aria-label="Conversation stream"
    >
      {children}
    </div>
  )
}
