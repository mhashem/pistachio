import { cn } from "@/lib/utils"

interface TestResultLineProps {
  filePath: string
  testCount: number
  duration: string
  skipped?: number
  passed?: boolean
  className?: string
}

export function TestResultLine({
  filePath,
  testCount,
  duration,
  skipped,
  passed = true,
  className,
}: TestResultLineProps) {
  const durationMs = parseInt(duration)
  const durationColor =
    durationMs > 10000
      ? "text-terminal-error"
      : durationMs > 5000
        ? "text-terminal-warning"
        : "text-terminal-success"

  return (
    <div className={cn("flex items-center gap-2 font-mono text-sm", className)}>
      <span className={passed ? "text-terminal-success" : "text-terminal-error"}>
        {passed ? "\u2713" : "\u2717"}
      </span>
      <span className="text-terminal-text">{filePath}</span>
      <span className="text-terminal-dim">
        ({testCount} tests{skipped ? ` | ${skipped} skipped` : ""})
      </span>
      <span className={durationColor}>{duration}</span>
    </div>
  )
}
