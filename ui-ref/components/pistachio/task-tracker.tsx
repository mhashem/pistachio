import { cn } from "@/lib/utils"

export type TaskStatus = "done" | "in-progress" | "open"

export interface TrackedTask {
  label: string
  status: TaskStatus
}

interface TaskTrackerProps {
  tasks: TrackedTask[]
  className?: string
}

export function TaskTracker({ tasks, className }: TaskTrackerProps) {
  const done = tasks.filter((t) => t.status === "done").length
  const inProgress = tasks.filter((t) => t.status === "in-progress").length
  const open = tasks.filter((t) => t.status === "open").length

  return (
    <div className={cn("flex flex-col gap-1 font-mono text-sm", className)}>
      <span className="text-terminal-dim">
        {tasks.length} tasks ({done} done, {inProgress} in progress, {open} open)
      </span>
      {tasks.map((task, i) => (
        <div key={i} className="flex items-start gap-2">
          {task.status === "in-progress" && (
            <span className="text-terminal-error shrink-0">{"\u25A0"}</span>
          )}
          {task.status === "done" && (
            <span className="text-terminal-success shrink-0">{"\u2713"}</span>
          )}
          {task.status === "open" && (
            <span className="text-terminal-dim shrink-0">{"\u25CB"}</span>
          )}
          <span
            className={cn(
              task.status === "in-progress" && "text-terminal-bold font-bold",
              task.status === "done" && "text-terminal-dim line-through",
              task.status === "open" && "text-terminal-text"
            )}
          >
            {task.label}
          </span>
        </div>
      ))}
    </div>
  )
}
