"use client"

import { useState, useEffect, useRef } from "react"
import {
  StatusDot,
  BadgeChip,
  TreeConnector,
  KeyboardHint,
  Kbd,
  CollapsibleRegion,
  AgentMessage,
  ToolCallBlock,
  BashBlock,
  TestResultLine,
  DiffViewer,
  UpdateBlock,
  ResumeButton,
  ConfirmationDialog,
  TaskTracker,
  FilePreview,
  StatusBar,
  InputPrompt,
  ReadBlock,
  ConversationStream,
} from "@/components/pistachio"

/*
 * Each step in the agent lifecycle is a discrete phase.
 * The demo auto-advances through them on a timer.
 */

type Phase =
  | "idle"
  | "prompt"
  | "thinking"
  | "planning"
  | "read-files"
  | "tool-bash-build"
  | "tool-bash-test"
  | "hitl-confirm"
  | "tool-update"
  | "tool-update-plan"
  | "summary"
  | "complete"

interface PhaseConfig {
  label: string
  delay: number // ms before auto-advancing to next
}

const PHASE_ORDER: Phase[] = [
  "idle",
  "prompt",
  "thinking",
  "planning",
  "read-files",
  "tool-bash-build",
  "tool-bash-test",
  "hitl-confirm",
  "tool-update",
  "tool-update-plan",
  "summary",
  "complete",
]

const PHASE_CONFIG: Record<Phase, PhaseConfig> = {
  idle: { label: "Waiting for input", delay: 1500 },
  prompt: { label: "User prompt submitted", delay: 2000 },
  thinking: { label: "Agent thinking", delay: 2500 },
  planning: { label: "Agent planning tasks", delay: 2500 },
  "read-files": { label: "Reading project files", delay: 2000 },
  "tool-bash-build": { label: "Running build", delay: 3000 },
  "tool-bash-test": { label: "Running tests", delay: 3500 },
  "hitl-confirm": { label: "Waiting for approval", delay: 4000 },
  "tool-update": { label: "Updating BUGS.md", delay: 2500 },
  "tool-update-plan": { label: "Updating PLAN.md", delay: 2500 },
  summary: { label: "Agent summarizing", delay: 2500 },
  complete: { label: "Task complete", delay: 5000 },
}

export function CliFullCycleDemo() {
  const [phase, setPhase] = useState<Phase>("idle")
  const [paused, setPaused] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const phaseIndex = PHASE_ORDER.indexOf(phase)

  useEffect(() => {
    if (paused) return
    const timer = setTimeout(() => {
      const next = phaseIndex + 1
      if (next < PHASE_ORDER.length) {
        setPhase(PHASE_ORDER[next])
      } else {
        // Loop
        setPhase("idle")
      }
    }, PHASE_CONFIG[phase].delay)
    return () => clearTimeout(timer)
  }, [phase, paused, phaseIndex])

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [phase])

  const showPhase = (target: Phase) => phaseIndex >= PHASE_ORDER.indexOf(target)

  return (
    <div className="flex flex-col rounded-lg border border-border overflow-hidden bg-terminal-bg">
      {/* Header chrome */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-terminal-error" />
            <span className="w-3 h-3 rounded-full bg-terminal-warning" />
            <span className="w-3 h-3 rounded-full bg-terminal-success" />
          </div>
          <span className="font-mono text-xs text-terminal-dim">
            pistachio v0.6.0 -- ~/projects/my-api
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPaused(!paused)}
            className="font-mono text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground hover:bg-accent transition-colors cursor-pointer border border-border"
          >
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            onClick={() => setPhase("idle")}
            className="font-mono text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground hover:bg-accent transition-colors cursor-pointer border border-border"
          >
            Restart
          </button>
          <div className="flex items-center gap-1.5 ml-2">
            <StatusDot
              variant={phase === "complete" ? "success" : phase === "hitl-confirm" ? "warning" : "info"}
              pulse={phase !== "idle" && phase !== "complete"}
              size="sm"
            />
            <span className="font-mono text-[11px] text-terminal-dim">
              {PHASE_CONFIG[phase].label}
            </span>
          </div>
        </div>
      </div>

      {/* Phase indicator strip */}
      <div className="flex items-center gap-0 px-4 py-1.5 border-b border-border bg-card/50 overflow-x-auto">
        {PHASE_ORDER.map((p, i) => {
          const isActive = p === phase
          const isDone = phaseIndex > i
          return (
            <button
              key={p}
              onClick={() => setPhase(p)}
              className="flex items-center cursor-pointer shrink-0"
            >
              <div className="flex items-center gap-1 px-1.5 py-0.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isActive
                      ? "bg-terminal-info"
                      : isDone
                        ? "bg-terminal-success"
                        : "bg-terminal-dim/40"
                  }`}
                />
                <span
                  className={`font-mono text-[10px] whitespace-nowrap ${
                    isActive
                      ? "text-terminal-info"
                      : isDone
                        ? "text-terminal-success"
                        : "text-terminal-dim"
                  }`}
                >
                  {p.replace(/-/g, " ").replace(/^tool /, "")}
                </span>
              </div>
              {i < PHASE_ORDER.length - 1 && (
                <span className={`font-mono text-[10px] mx-0.5 ${isDone ? "text-terminal-success" : "text-terminal-dim/30"}`}>
                  {"\u203A"}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Conversation */}
      <ConversationStream className="min-h-[480px] max-h-[640px]">

        {/* --- IDLE: empty with cursor --- */}
        {phase === "idle" && (
          <div className="text-terminal-dim font-mono text-sm flex items-center gap-2">
            <StatusDot variant="info" pulse />
            Waiting for user input...
          </div>
        )}

        {/* --- PROMPT: user types their request --- */}
        {showPhase("prompt") && phase !== "idle" && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 font-mono text-sm text-terminal-dim">
              <span className="text-terminal-info">{">"}</span>
              <span className="text-terminal-bold">
                Fix the auth middleware bug and update the docs. Run tests to verify.
              </span>
            </div>
          </div>
        )}

        {/* --- THINKING: agent reasoning --- */}
        {showPhase("thinking") && phase !== "idle" && (
          <div className="flex flex-col gap-1 mt-1">
            <AgentMessage variant="info">
              <span className="text-terminal-info">
                Analyzing the request... I need to:
              </span>
            </AgentMessage>
            <div className="ml-5 font-mono text-sm text-terminal-dim leading-relaxed">
              <p>1. Find the auth middleware file and identify the bug</p>
              <p>2. Fix the issue and verify with a build</p>
              <p>3. Run the test suite to confirm nothing is broken</p>
              <p>4. Update documentation (BUGS.md, PLAN.md)</p>
            </div>
          </div>
        )}

        {/* --- PLANNING: task breakdown --- */}
        {showPhase("planning") && phase !== "idle" && (
          <div className="mt-1">
            <AgentMessage>
              <span className="font-bold text-terminal-bold">
                Planning 4 tasks for this sprint:
              </span>
            </AgentMessage>
            <div className="mt-2">
              <TaskTracker
                tasks={[
                  {
                    label: "Read project files and locate auth middleware",
                    status: showPhase("read-files") ? "done" : phaseIndex >= PHASE_ORDER.indexOf("planning") ? "in-progress" : "open",
                  },
                  {
                    label: "Fix auth bug, build, and run tests",
                    status: showPhase("tool-bash-test")
                      ? "done"
                      : showPhase("tool-bash-build")
                        ? "in-progress"
                        : "open",
                  },
                  {
                    label: "Update BUGS.md with fix details",
                    status: showPhase("tool-update-plan")
                      ? "done"
                      : showPhase("hitl-confirm")
                        ? "in-progress"
                        : "open",
                  },
                  {
                    label: "Update PLAN.md -- mark sprint complete",
                    status: showPhase("summary")
                      ? "done"
                      : showPhase("tool-update-plan")
                        ? "in-progress"
                        : "open",
                  },
                ]}
              />
            </div>
          </div>
        )}

        {/* --- READ FILES --- */}
        {showPhase("read-files") && phase !== "idle" && (
          <div className="mt-1">
            <AgentMessage>
              Let me read the relevant source files first.
            </AgentMessage>
            <div className="mt-1">
              <ReadBlock fileCount={3} />
            </div>
            <div className="mt-1">
              <ToolCallBlock toolName="Read" args="src/middleware/auth.ts" variant="success">
                <TreeConnector>
                  <span className="text-terminal-dim">142 lines</span>
                </TreeConnector>
              </ToolCallBlock>
            </div>
            <div className="mt-1">
              <AgentMessage>
                Found it. Line 87 uses <code className="text-terminal-warning bg-secondary px-1 rounded">args</code> instead of <code className="text-terminal-success bg-secondary px-1 rounded">input</code> for the token validation call.
              </AgentMessage>
            </div>
          </div>
        )}

        {/* --- TOOL: Bash build --- */}
        {showPhase("tool-bash-build") && phase !== "idle" && (
          <div className="mt-1">
            <AgentMessage>
              Applying fix and verifying with a clean compile:
            </AgentMessage>
            <div className="mt-1">
              <UpdateBlock
                filePath="src/middleware/auth.ts"
                addedLines={1}
                removedLines={1}
                diffLines={[
                  { type: "context", lineNumber: 86, content: "  const result = await validateToken({" },
                  { type: "removed", lineNumber: 87, content: "    args: req.headers.authorization," },
                  { type: "added", lineNumber: 87, content: "    input: req.headers.authorization," },
                  { type: "context", lineNumber: 88, content: "    secret: process.env.JWT_SECRET," },
                ]}
              />
            </div>
            <div className="mt-2">
              <BashBlock
                command="npm run build 2>&1 | tail -20"
                variant="success"
                outputLines={[
                  { text: "> my-api@2.1.0 build", color: "default" },
                  { text: "> tsc && chmod +x dist/server.js", color: "default" },
                ]}
                timeout="1m"
              />
            </div>
            <AgentMessage>
              <span className="font-bold text-terminal-bold">Clean compile.</span>{" "}
              Now run the full test suite:
            </AgentMessage>
          </div>
        )}

        {/* --- TOOL: Bash test --- */}
        {showPhase("tool-bash-test") && phase !== "idle" && (
          <div className="mt-1">
            <BashBlock
              command={'npm test 2>&1 | grep -E "(\\u2713|\\u2717|FAIL|PASS|Tests|failed|passed)" | tail -20'}
              variant="success"
              timeout="2m"
            />
            <div className="ml-5 mt-1 flex flex-col gap-1">
              <TestResultLine filePath="src/middleware/__tests__/auth.test.ts" testCount={24} duration="340ms" />
              <TestResultLine filePath="src/routes/__tests__/api.test.ts" testCount={18} duration="210ms" />
              <TestResultLine filePath="src/core/__tests__/validator.test.ts" testCount={31} duration="116ms" />
              <CollapsibleRegion lineCount={12}>
                <div className="flex flex-col gap-1 text-terminal-dim font-mono text-sm">
                  <TestResultLine filePath="src/utils/__tests__/helpers.test.ts" testCount={8} duration="45ms" />
                  <TestResultLine filePath="src/db/__tests__/queries.test.ts" testCount={14} duration="890ms" />
                </div>
              </CollapsibleRegion>
            </div>
            <div className="mt-2">
              <AgentMessage>
                <span className="font-bold text-terminal-bold">95 tests, all green.</span>{" "}
                Auth middleware fix verified. Now update the docs.
              </AgentMessage>
            </div>
          </div>
        )}

        {/* --- HITL: Confirmation dialog --- */}
        {showPhase("hitl-confirm") && phase !== "idle" && (
          <div className="mt-2">
            <AgentMessage variant="info">
              I need to update BUGS.md with the fix details.
            </AgentMessage>
            <div className="mt-2">
              <ToolCallBlock toolName="Update" args=".agent/BUGS.md" variant="warning" />
            </div>
            <div className="mt-2">
              <FilePreview
                lines={[
                  { lineNumber: 44, content: "" },
                  { lineNumber: 45, content: "## BUG-023 \u00B7 Auth middleware uses `args` instead of `input`", highlight: "warning" },
                  { lineNumber: 46, content: "" },
                  { lineNumber: 47, content: "**Status:** Fixed", highlight: "bold" },
                  { lineNumber: 48, content: "**Date:** 2026-02-21", highlight: "bold" },
                  { lineNumber: 49, content: "**File:** src/middleware/auth.ts:87" },
                  { lineNumber: 50, content: "**Description:** Token validation was passing `args` instead of `input`," },
                  { lineNumber: 51, content: "  breaking multi-turn auth flows on the Responses API." },
                ]}
              />
            </div>
            <div className="mt-3">
              <ConfirmationDialog
                question="Do you want to make this edit to"
                fileName="BUGS.md"
                options={[
                  { label: "Yes" },
                  { label: "Yes, allow all edits during this session", shortcut: "shift+tab" },
                  { label: "No" },
                ]}
              />
            </div>
          </div>
        )}

        {/* --- TOOL: Update BUGS.md --- */}
        {showPhase("tool-update") && phase !== "idle" && (
          <div className="mt-2">
            <UpdateBlock
              filePath=".agent/BUGS.md"
              addedLines={8}
              removedLines={0}
              diffLines={[
                { type: "context", lineNumber: 43, content: "---" },
                { type: "context", lineNumber: 44, content: "" },
                { type: "added", lineNumber: 45, content: "## BUG-023 \u00B7 Auth middleware uses `args` instead of `input`" },
                { type: "added", lineNumber: 46, content: "" },
                { type: "added", lineNumber: 47, content: "**Status:** Fixed" },
                { type: "added", lineNumber: 48, content: "**Date:** 2026-02-21" },
              ]}
            />
          </div>
        )}

        {/* --- TOOL: Update PLAN.md --- */}
        {showPhase("tool-update-plan") && phase !== "idle" && (
          <div className="mt-1">
            <AgentMessage>
              Now update PLAN.md -- mark the sprint as complete:
            </AgentMessage>
            <div className="mt-1">
              <UpdateBlock
                filePath=".agent/PLAN.md"
                addedLines={1}
                removedLines={1}
                diffLines={[
                  { type: "context", lineNumber: 3, content: "Updated at the end of every sprint to reflect reality, not aspirations." },
                  { type: "context", lineNumber: 4, content: "" },
                  { type: "removed", lineNumber: 5, content: "**Current version:** `2.1.0` \u00B7 **Patch increments each sprint**" },
                  { type: "added", lineNumber: 5, content: "**Current version:** `2.1.1` \u00B7 **Patch increments each sprint**" },
                  { type: "context", lineNumber: 6, content: "" },
                  { type: "context", lineNumber: 7, content: "---" },
                ]}
              />
            </div>
          </div>
        )}

        {/* --- SUMMARY --- */}
        {showPhase("summary") && phase !== "idle" && (
          <div className="mt-2">
            <AgentMessage>
              <span className="font-bold text-terminal-bold">Sprint complete.</span>{" "}
              Here is what I did:
            </AgentMessage>
            <div className="ml-5 mt-1 font-mono text-sm text-terminal-text leading-relaxed">
              <p>1. Found and fixed BUG-023 in <code className="text-terminal-warning bg-secondary px-1 rounded">src/middleware/auth.ts:87</code></p>
              <p>2. Clean build verified -- no TypeScript errors</p>
              <p>3. All 95 tests pass</p>
              <p>4. Updated BUGS.md with fix details</p>
              <p>5. Bumped version in PLAN.md to 2.1.1</p>
            </div>
          </div>
        )}

        {/* --- COMPLETE --- */}
        {showPhase("complete") && phase !== "idle" && (
          <div className="mt-2">
            <div className="mt-2">
              <TaskTracker
                tasks={[
                  { label: "Read project files and locate auth middleware", status: "done" },
                  { label: "Fix auth bug, build, and run tests", status: "done" },
                  { label: "Update BUGS.md with fix details", status: "done" },
                  { label: "Update PLAN.md -- mark sprint complete", status: "done" },
                ]}
              />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </ConversationStream>

      {/* Status bar */}
      {showPhase("tool-update") && phase !== "idle" && phase !== "complete" && phase !== "summary" ? (
        <StatusBar action="Edit file" filePath=".agent/BUGS.md" lineNumber={45} />
      ) : showPhase("tool-update-plan") && phase !== "complete" && phase !== "summary" ? (
        <StatusBar action="Edit file" filePath=".agent/PLAN.md" lineNumber={5} />
      ) : phase === "hitl-confirm" ? (
        <StatusBar shortcuts="accept edits on (shift+tab to cycle) \u00B7 ctrl+t to hide tasks" />
      ) : phase === "complete" || phase === "summary" ? (
        <StatusBar shortcuts="all tasks done \u00B7 ctrl+t to hide tasks" />
      ) : null}

      {/* Input prompt */}
      <div className="border-t border-border">
        {phase === "idle" ? (
          <InputPrompt placeholder="Type a task for the agent..." />
        ) : phase === "prompt" ? (
          <InputPrompt value="Fix the auth middleware bug and update the docs. Run tests to verify." />
        ) : phase === "complete" ? (
          <InputPrompt placeholder="Agent ready for next task..." />
        ) : (
          <div className="px-3 py-2 flex items-center gap-2">
            <StatusDot
              variant={phase === "hitl-confirm" ? "warning" : "success"}
              pulse
              size="sm"
            />
            <span className="font-mono text-xs text-terminal-dim">
              {phase === "hitl-confirm" ? "Waiting for approval..." : "Agent working..."}
            </span>
            <div className="flex-1" />
            <div className="flex items-center gap-2">
              <Kbd>Esc</Kbd>
              <KeyboardHint>to interrupt</KeyboardHint>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
