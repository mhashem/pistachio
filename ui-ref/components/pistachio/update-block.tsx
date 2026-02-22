import { cn } from "@/lib/utils"
import { ToolCallBlock } from "./tool-call-block"
import { TreeConnector } from "./tree-connector"
import { DiffViewer, type DiffLine } from "./diff-viewer"

interface UpdateBlockProps {
  filePath: string
  addedLines?: number
  removedLines?: number
  diffLines?: DiffLine[]
  className?: string
}

export function UpdateBlock({
  filePath,
  addedLines = 0,
  removedLines = 0,
  diffLines = [],
  className,
}: UpdateBlockProps) {
  return (
    <ToolCallBlock toolName="Update" args={filePath} variant="success" className={className}>
      <TreeConnector>
        <span className="text-terminal-text">
          Added <span className="text-terminal-bold font-bold">{addedLines}</span> line
          {addedLines !== 1 ? "s" : ""}, removed{" "}
          <span className="text-terminal-bold font-bold">{removedLines}</span> line
          {removedLines !== 1 ? "s" : ""}
        </span>
      </TreeConnector>
      {diffLines.length > 0 && (
        <div className="mt-1">
          <DiffViewer lines={diffLines} />
        </div>
      )}
    </ToolCallBlock>
  )
}
