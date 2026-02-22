"use client"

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

function Cell({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border">
        <h3 className="font-mono text-sm text-terminal-bold font-bold">{title}</h3>
        <p className="font-mono text-xs text-terminal-dim mt-0.5">{description}</p>
      </div>
      <div className="p-4 bg-terminal-bg flex-1">{children}</div>
    </div>
  )
}

export function ComponentShowcase() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* 1. StatusDot */}
      <Cell title="StatusDot" description="Color-coded status indicator for messages and tool calls">
        <div className="flex items-center gap-6 font-mono text-sm text-terminal-text">
          <div className="flex items-center gap-2">
            <StatusDot variant="success" /> success
          </div>
          <div className="flex items-center gap-2">
            <StatusDot variant="error" /> error
          </div>
          <div className="flex items-center gap-2">
            <StatusDot variant="warning" /> warning
          </div>
          <div className="flex items-center gap-2">
            <StatusDot variant="info" /> info
          </div>
          <div className="flex items-center gap-2">
            <StatusDot variant="success" pulse /> pulse
          </div>
        </div>
      </Cell>

      {/* 2. BadgeChip */}
      <Cell title="BadgeChip" description="Inline badge for labels like RUN, resume, version tags">
        <div className="flex items-center gap-3 flex-wrap">
          <BadgeChip variant="run">RUN</BadgeChip>
          <BadgeChip variant="resume">resume</BadgeChip>
          <BadgeChip variant="default">v4.0.18</BadgeChip>
        </div>
      </Cell>

      {/* 3. TreeConnector */}
      <Cell title="TreeConnector" description="Box-drawing corner prefix for indented tool output">
        <div className="flex flex-col gap-1">
          <TreeConnector>
            <span className="text-terminal-text font-mono text-sm">
              {">"} pistachio@0.5.1 build
            </span>
          </TreeConnector>
          <TreeConnector>
            <span className="text-terminal-text font-mono text-sm">
              {">"} tsc && chmod +x dist/cli.js
            </span>
          </TreeConnector>
          <TreeConnector>
            <span className="text-terminal-dim font-mono text-sm">(timeout 1m)</span>
          </TreeConnector>
        </div>
      </Cell>

      {/* 4. KeyboardHint + Kbd */}
      <Cell title="KeyboardHint / Kbd" description="Dimmed shortcut hints and keyboard key indicators">
        <div className="flex flex-col gap-3">
          <div className="flex gap-3 items-center">
            <KeyboardHint>Esc to cancel</KeyboardHint>
            <KeyboardHint>{"·"}</KeyboardHint>
            <KeyboardHint>Tab to amend</KeyboardHint>
          </div>
          <div className="flex gap-2 items-center">
            <Kbd>ctrl+o</Kbd>
            <Kbd>ctrl+t</Kbd>
            <Kbd>shift+tab</Kbd>
            <Kbd>Esc</Kbd>
          </div>
        </div>
      </Cell>

      {/* 5. CollapsibleRegion */}
      <Cell title="CollapsibleRegion" description="Expandable region with line count and hotkey hint">
        <div className="flex flex-col gap-2">
          <CollapsibleRegion lineCount={7}>
            <div className="text-terminal-dim font-mono text-sm">
              <p>Line 1: expanded content visible here</p>
              <p>Line 2: more test output data</p>
              <p>Line 3: additional results</p>
            </div>
          </CollapsibleRegion>
          <CollapsibleRegion lineCount={17} defaultExpanded>
            <div className="text-terminal-dim font-mono text-sm">
              <p>This region starts expanded</p>
            </div>
          </CollapsibleRegion>
        </div>
      </Cell>

      {/* 6. AgentMessage */}
      <Cell title="AgentMessage" description="Plain-text agent message with status dot prefix">
        <div className="flex flex-col gap-2">
          <AgentMessage>
            Confirmed flaky -- passes fine when run alone. Now build TypeScript to verify clean compile:
          </AgentMessage>
          <AgentMessage>
            <span className="font-bold text-terminal-bold">222 tests, all green.</span> Sprint 14 done.
          </AgentMessage>
          <AgentMessage variant="error">
            Build failed with 3 errors.
          </AgentMessage>
        </div>
      </Cell>

      {/* 7. ToolCallBlock */}
      <Cell title="ToolCallBlock" description="Generic wrapper for tool invocations with header + body">
        <div className="flex flex-col gap-3">
          <ToolCallBlock toolName="Bash" args="npm run build 2>&1 | tail -20">
            <TreeConnector>
              <span className="text-terminal-text font-mono text-sm">
                {">"} pistachio@0.5.1 build
              </span>
            </TreeConnector>
          </ToolCallBlock>
          <ToolCallBlock toolName="Update" args=".agent/PLAN.md" variant="success" />
          <ToolCallBlock toolName="Bash" args="node_modules/.bin/tsc 2>&1" variant="error">
            <TreeConnector>
              <span className="text-terminal-text font-mono text-sm">
                Interrupted · What should Claude do instead?
              </span>
            </TreeConnector>
          </ToolCallBlock>
        </div>
      </Cell>

      {/* 8. BashBlock */}
      <Cell title="BashBlock" description="Bash tool execution with output lines, badges, and timeouts">
        <BashBlock
          command="npx vitest run src/__tests__/e2e.test.ts 2>&1 | tail -20"
          badge={{ label: "RUN", version: "v4.0.18", path: "/home/ai/sandbox/pistachio" }}
          timeout="2m"
          collapsedLines={7}
        />
      </Cell>

      {/* 9. TestResultLine */}
      <Cell title="TestResultLine" description="Test file result with checkmark, count, and duration color">
        <div className="flex flex-col gap-1">
          <TestResultLine
            filePath="src/snapshots/__tests__/snapshot-manager.test.ts"
            testCount={16}
            duration="100ms"
          />
          <TestResultLine
            filePath="src/core/__tests__/line-editor.test.ts"
            testCount={31}
            duration="116ms"
          />
          <TestResultLine
            filePath="src/core/__tests__/agent.test.ts"
            testCount={10}
            duration="17717ms"
          />
          <TestResultLine
            filePath="src/core/__tests__/failing.test.ts"
            testCount={5}
            duration="320ms"
            passed={false}
          />
        </div>
      </Cell>

      {/* 10. DiffViewer */}
      <Cell title="DiffViewer" description="Unified diff with line numbers, red/green backgrounds, green border">
        <DiffViewer
          lines={[
            { type: "context", lineNumber: 3, content: "Updated at the end of every sprint to reflect reality, not aspirations." },
            { type: "context", lineNumber: 4, content: "" },
            { type: "removed", lineNumber: 5, content: "**Current version:** `0.5.1` · **Patch increments each sprint**" },
            { type: "added", lineNumber: 5, content: "**Current version:** `0.6.0` · **Patch increments each sprint**" },
            { type: "context", lineNumber: 6, content: "" },
            { type: "context", lineNumber: 7, content: "---" },
          ]}
        />
      </Cell>

      {/* 11. UpdateBlock */}
      <Cell title="UpdateBlock" description="File update tool with change summary and inline diff">
        <UpdateBlock
          filePath=".agent/PLAN.md"
          addedLines={1}
          removedLines={1}
          diffLines={[
            { type: "context", lineNumber: 4, content: "" },
            { type: "removed", lineNumber: 5, content: "**Current version:** `0.5.1`" },
            { type: "added", lineNumber: 5, content: "**Current version:** `0.6.0`" },
            { type: "context", lineNumber: 6, content: "" },
          ]}
        />
      </Cell>

      {/* 12. ResumeButton */}
      <Cell title="ResumeButton" description="Inline badge to resume interrupted or paused actions">
        <div className="flex items-center gap-3">
          <ResumeButton />
          <ResumeButton />
        </div>
      </Cell>

      {/* 13. ConfirmationDialog */}
      <Cell title="ConfirmationDialog" description="Permission prompt with numbered options and keyboard nav">
        <ConfirmationDialog
          question="Do you want to make this edit to"
          fileName="BUGS.md"
          options={[
            { label: "Yes" },
            { label: "Yes, allow all edits during this session", shortcut: "shift+tab" },
            { label: "No" },
          ]}
        />
      </Cell>

      {/* 14. TaskTracker */}
      <Cell title="TaskTracker" description="Inline task list with status icons and progress summary">
        <TaskTracker
          tasks={[
            { label: "Update docs: BUGS.md, FEATURES.md, PLAN.md, CHANGE_LOG.md", status: "in-progress" },
            { label: "Fix Delete key calling deleteForward instead of backspace", status: "done" },
            { label: "Sprint 13: Advanced Memory & Compaction", status: "done" },
            { label: "Sprint 14: MCP Client Integration", status: "done" },
          ]}
        />
      </Cell>

      {/* 15. FilePreview */}
      <Cell title="FilePreview" description="Numbered lines with syntax highlighting and green border">
        <FilePreview
          lines={[
            { lineNumber: 61, content: "" },
            { lineNumber: 62, content: "## BUG-015 · `legacyToModelMessages` uses `args` instead of `input`", highlight: "warning" },
            { lineNumber: 63, content: "" },
            { lineNumber: 64, content: "**Date:** 2026-02-21", highlight: "bold" },
          ]}
        />
      </Cell>

      {/* 16. StatusBar */}
      <Cell title="StatusBar" description="Persistent bottom bar with contextual info and shortcut hints">
        <div className="flex flex-col gap-2">
          <StatusBar
            action="Edit file"
            filePath=".agent/BUGS.md"
            lineNumber={5}
          />
          <StatusBar
            shortcuts="accept edits on (shift+tab to cycle) · ctrl+t to hide tasks"
          />
        </div>
      </Cell>

      {/* 17. InputPrompt */}
      <Cell title="InputPrompt" description="User text input with chevron and blinking block cursor">
        <div className="flex flex-col gap-2">
          <InputPrompt />
          <InputPrompt value="npm run test" />
        </div>
      </Cell>

      {/* 18. ReadBlock */}
      <Cell title="ReadBlock" description="File read tool with collapsible content">
        <ReadBlock fileCount={1} />
      </Cell>

      {/* 19. ConversationStream */}
      <Cell title="ConversationStream" description="Scrollable container for all conversation elements">
        <ConversationStream className="max-h-48 rounded">
          <AgentMessage>
            Resuming Sprint 14. I had just finished writing the MCP code.
          </AgentMessage>
          <BashBlock
            command="npm run build 2>&1 | tail -20"
            outputLines={[
              { text: "> pistachio@0.5.1 build", color: "default" },
              { text: "> tsc && chmod +x dist/cli.js", color: "default" },
            ]}
            timeout="1m"
          />
          <AgentMessage>
            <span className="font-bold text-terminal-bold">Clean compile.</span> Now run the full test suite.
          </AgentMessage>
        </ConversationStream>
      </Cell>

      {/* 20. Full Composition */}
      <Cell title="Full Composition" description="Complete terminal layout combining all components together">
        <div className="flex flex-col rounded border border-border overflow-hidden">
          <ConversationStream className="max-h-64">
            <AgentMessage>
              <span className="font-bold text-terminal-bold">Task 4: Update docs</span>
            </AgentMessage>
            <ReadBlock fileCount={1} />
            <ToolCallBlock toolName="Update" args=".agent/BUGS.md" variant="success" />
            <TaskTracker
              tasks={[
                { label: "Update docs: BUGS.md, FEATURES.md, PLAN.md, CHANGE_LOG.md", status: "in-progress" },
                { label: "Fix Delete key calling deleteForward instead of backspace", status: "done" },
                { label: "Sprint 13: Advanced Memory & Compaction", status: "done" },
                { label: "Sprint 14: MCP Client Integration", status: "done" },
              ]}
            />
          </ConversationStream>
          <StatusBar
            action="Edit file"
            filePath=".agent/BUGS.md"
            lineNumber={5}
          />
          <InputPrompt />
        </div>
      </Cell>
    </div>
  )
}
