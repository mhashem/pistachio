import fs from 'fs';

let content = fs.readFileSync('src/core/agent.ts', 'utf-8');

// Block 1
content = content.replace(
/    \/\/ Doom loop: inject escalation context if needed \(including fuzzy detection\)\n    const doomContext = this\.doomLoopDetector\.getContextInjection\(\);\n    if \(doomContext\) {\n      this\.messages\.push\(\{ role: 'user', content: doomContext \}\);\n      logger\.info\(\n        `\[Turn \$\{turn\}\] Doom loop escalation \(level \$\{this\.doomLoopDetector\.getLevel\(\)\}, fuzzyScore: \$\{this\.doomLoopDetector\.getFuzzyScore\(\)\.toFixed\(1\)\}\)`,\n      \);\n      this\.onFeedback\?\.\(\{\n        type: 'doom-loop-escalation',\n        level: this\.doomLoopDetector\.getLevel\(\),\n        fuzzyScore: this\.doomLoopDetector\.getFuzzyScore\(\),\n        timestamp: Date\.now\(\),\n      \}\);\n    }\n/g,
  ''
);

// Block 2
content = content.replace(
/    this\.doomLoopDetector\.recordTurn\(result\.interrupted\);\n\n    \/\/ C1: Hard UI pause when doom loop reaches L3\n    if \(this\.doomLoopDetector\.getLevel\(\) === 3\) {\n      this\.onDoomLoopPause\?\.\(\);\n    }\n/g,
  ''
);

// Block 3
content = content.replace(
/    \/\/ G2: Inject exploration spiral reminder if triggered\n    const explorationReminder = this\.doomLoopDetector\.getExplorationReminder\(\);\n    if \(explorationReminder\) {\n      this\.messages\.push\(\{ role: 'user', content: explorationReminder \}\);\n      logger\.info\(`\[Turn \$\{turn\}\] Exploration spiral reminder injected`\);\n    }\n/g,
  ''
);

// Block 4
content = content.replace(
/          const nudge = this\.doomLoopDetector\.getTodoCompletionReminder\(pending\.length, summary\);\n          if \(nudge\) {\n            this\.messages\.push\(\{ role: 'user', content: nudge \}\);\n            logger\.info\(\n              `\[Turn \$\{turn\}\] G14: Todo completion reminder injected \(\$\{pending\.length\} pending\)`,\n            \);\n          }/g,
  `          const nudge = \`[SYSTEM REMINDER] You have \${pending.length} incomplete todo item(s): \${summary}. Finish all outstanding work before reporting done.\`;\n          this.messages.push({ role: 'user', content: nudge });`
);

// Block 5 (streamDoomContext)
content = content.replace(
/    \/\/ Doom loop: inject escalation context if needed\n    const streamDoomContext = this\.doomLoopDetector\.getContextInjection\(\);\n    if \(streamDoomContext\) {\n      this\.messages\.push\(\{ role: 'user', content: streamDoomContext \}\);\n      logger\.info\(\n        `\[Turn \$\{turn\}\] Doom loop escalation \(level \$\{this\.doomLoopDetector\.getLevel\(\)\}\)`,\n      \);\n      this\.onFeedback\?\.\(\{\n        type: 'doom-loop-escalation',\n        level: this\.doomLoopDetector\.getLevel\(\),\n        fuzzyScore: this\.doomLoopDetector\.getFuzzyScore\(\),\n        timestamp: Date\.now\(\),\n      \}\);\n    }\n/g,
  ''
);

// Block 6 (stream Meta interrupted)
content = content.replace(
/      this\.doomLoopDetector\.recordTurn\(streamMeta\.interrupted\);\n\n      \/\/ T2-4: Record tool calls for fuzzy loop detection\n      this\.recordToolCallsFromResponse\(streamMeta\.responseMessages\);\n\n      \/\/ C1: Hard UI pause when doom loop reaches L3\n      if \(this\.doomLoopDetector\.getLevel\(\) === 3\) {\n        this\.onDoomLoopPause\?\.\(\);\n      }\n/g,
  ''
);

// Block 7 (recordToolTypesFromResponse & recordToolCallsFromResponse)
content = content.replace(
/  private recordToolTypesFromResponse\(responseMessages: ModelMessage\[\]\): void \{\n    for \(const msg of responseMessages\) \{\n      if \(msg\.role !== 'assistant' \|\| !Array\.isArray\(msg\.content\)\) continue;\n      for \(const part of msg\.content as any\[\]\) \{\n        if \(part\.type === 'tool-call'\) \{\n          this\.doomLoopDetector\.recordToolType\(part\.toolName\);\n        \}\n      \}\n    \}\n  \}\n\n  \/\/ ─── T2-4: Fuzzy Loop Detection ───────────────────────────────────────\n\n  \/\*\*\n   \* Extract tool calls from response messages and feed to doom loop detector\.\n   \*\/\n  private recordToolCallsFromResponse\(responseMessages: ModelMessage\[\]\): void \{\n    for \(const msg of responseMessages\) \{\n      if \(msg\.role !== 'assistant' \|\| !Array\.isArray\(msg\.content\)\) continue;\n      for \(const part of msg\.content as any\[\]\) \{\n        if \(part\.type === 'tool-call'\) \{\n          const args = part\.args \?\? part\.input \?\? \{\};\n          this\.doomLoopDetector\.recordToolCall\(part\.toolName, typeof args === 'object' \? args : \{\}\);\n        \}\n      \}\n    \}\n\n    \/\/ If fuzzy loop detected, escalate to L2 immediately\n    if \(this\.doomLoopDetector\.isFuzzyLoopDetected\(\)\) \{\n      logger\.warn\('Fuzzy loop detected — escalating doom loop to L2'\);\n      \/\/ Force consecutive count to trigger L2 strategy change\n      while \(this\.doomLoopDetector\.getLevel\(\) < 2\) \{\n        this\.doomLoopDetector\.recordTurn\(true\);\n      \}\n    \}\n  \}\n/g,
  ''
);

// Remove the call to recordToolTypesFromResponse
content = content.replace(
/    \/\/ G2: Record tool types for exploration spiral detection\n    this\.recordToolTypesFromResponse\(result\.responseMessages\);\n/g,
  ''
);

fs.writeFileSync('src/core/agent.ts', content);
console.log('done modifying agent.ts');
