import { cn } from "@/lib/utils"
import { ToolCallBlock } from "./tool-call-block"
import { TreeConnector } from "./tree-connector"
import { BadgeChip } from "./badge-chip"
import { CollapsibleRegion } from "./collapsible-region"
import type { StatusDotVariant } from "./status-dot"

interface BashOutputLine {
  text: string
  color?: "success" | "error" | "warning" | "dim" | "default"
}

interface BashBlockProps {
  command: string
  variant?: StatusDotVariant
  outputLines?: BashOutputLine[]
  timeout?: string
  badge?: { label: string; version?: string; path?: string }
  collapsedLines?: number
  interrupted?: string
  className?: string
}

const colorClasses = {
  success: "text-terminal-success",
  error: "text-terminal-error",
  warning: "text-terminal-warning",
  dim: "text-terminal-dim",
  default: "text-terminal-text",
}

export function BashBlock({
  command,
  variant = "success",
  outputLines = [],
  timeout,
  badge,
  collapsedLines,
  interrupted,
  className,
}: BashBlockProps) {
  return (
    <ToolCallBlock toolName="Bash" args={command} variant={variant} className={className}>
      <div className="flex flex-col gap-0.5 font-mono text-sm">
        {badge && (
          <TreeConnector>
            <div className="flex items-center gap-2">
              <BadgeChip variant="run">{badge.label}</BadgeChip>
              {badge.version && (
                <span className="text-terminal-text">{badge.version}</span>
              )}
              {badge.path && (
                <span className="text-terminal-dim">{badge.path}</span>
              )}
            </div>
          </TreeConnector>
        )}
        {outputLines.map((line, i) => (
          <TreeConnector key={i}>
            <span className={cn(colorClasses[line.color || "default"])}>
              {line.text}
            </span>
          </TreeConnector>
        ))}
        {interrupted && (
          <TreeConnector>
            <span className="text-terminal-text">
              Interrupted · {interrupted}
            </span>
          </TreeConnector>
        )}
        {collapsedLines && (
          <div className="ml-5">
            <CollapsibleRegion lineCount={collapsedLines}>
              <span className="text-terminal-dim">
                (expanded content would appear here)
              </span>
            </CollapsibleRegion>
          </div>
        )}
        {timeout && (
          <TreeConnector>
            <span className="text-terminal-dim">
              (timeout {timeout})
            </span>
          </TreeConnector>
        )}
      </div>
    </ToolCallBlock>
  )
}
