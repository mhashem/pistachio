import { cn } from "@/lib/utils"
import { AgentMessage } from "./agent-message"
import { CollapsibleRegion } from "./collapsible-region"

interface ReadBlockProps {
  fileCount: number
  expandedContent?: React.ReactNode
  className?: string
}

export function ReadBlock({
  fileCount,
  expandedContent,
  className,
}: ReadBlockProps) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <AgentMessage>
        Read <span className="text-terminal-bold font-bold">{fileCount}</span>{" "}
        file{fileCount !== 1 ? "s" : ""}
      </AgentMessage>
      <div className="ml-5">
        <CollapsibleRegion lineCount={fileCount * 30}>
          {expandedContent || (
            <span className="text-terminal-dim">(file contents)</span>
          )}
        </CollapsibleRegion>
      </div>
    </div>
  )
}
