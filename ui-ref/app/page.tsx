import { ComponentShowcase } from "@/components/component-showcase"
import { CliFullCycleDemo } from "@/components/cli-full-cycle-demo"

export default function Home() {
  return (
    <main className="min-h-screen bg-terminal-bg p-6">
      <div className="max-w-7xl mx-auto">
        <header className="mb-8">
          <h1 className="font-mono text-2xl text-terminal-bold font-bold">
            Pistachio CLI UI Components
          </h1>
          <p className="font-mono text-sm text-terminal-dim mt-1">
            Reusable terminal UI components for AI Code Agents -- built with TypeScript, React/Ink, AI SDK
          </p>
        </header>

        <ComponentShowcase />

        {/* Full-Cycle CLI Demo */}
        <section className="mt-12">
          <div className="mb-6">
            <h2 className="font-mono text-xl text-terminal-bold font-bold">
              Full Agent Lifecycle Demo
            </h2>
            <p className="font-mono text-sm text-terminal-dim mt-1">
              A complete cycle: prompt, think, plan, read, tool calls, HITL approval, update, and completion.
              Auto-advances through each phase. Click any phase dot to jump. Pause/Restart with controls.
            </p>
          </div>
          <CliFullCycleDemo />
        </section>

        {/* Legend */}
        <section className="mt-8 mb-12 flex flex-col gap-2 font-mono text-xs text-terminal-dim">
          <p className="text-terminal-text font-bold text-sm">Agent Lifecycle Phases</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1">
            <span><span className="text-terminal-info">idle</span> -- waiting for user input</span>
            <span><span className="text-terminal-info">prompt</span> -- user submits a task</span>
            <span><span className="text-terminal-info">thinking</span> -- agent analyzes the request</span>
            <span><span className="text-terminal-info">planning</span> -- agent breaks work into tasks</span>
            <span><span className="text-terminal-info">read-files</span> -- agent reads project context</span>
            <span><span className="text-terminal-info">bash-build</span> -- runs build tools</span>
            <span><span className="text-terminal-info">bash-test</span> -- runs test suite</span>
            <span><span className="text-terminal-warning">hitl-confirm</span> -- human-in-the-loop approval</span>
            <span><span className="text-terminal-info">update</span> -- writes file changes</span>
            <span><span className="text-terminal-info">update-plan</span> -- updates project plan</span>
            <span><span className="text-terminal-info">summary</span> -- agent recaps work done</span>
            <span><span className="text-terminal-success">complete</span> -- all tasks finished</span>
          </div>
        </section>
      </div>
    </main>
  )
}
