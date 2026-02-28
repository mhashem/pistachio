# Usage Guide

## Installation

```bash
# Clone the repository
git clone https://github.com/mahmoudhachem/pistachio.git
cd pistachio

# Install dependencies
npm install

# Build the project
npm run build

# Link the CLI globally (optional)
npm link
```

## Configuration

Pistachio will guide you through onboarding on your first run, but you can configure it manually:

### Setting your Provider
```bash
pistachio config set provider gemini  # options: gemini, openai, claude, ollama
```

### Setting API Keys
```bash
pistachio config set apiKey your-key-here
# OR use environment variables
export GEMINI_OAUTH2_TOKEN_URL=...
export GEMINI_OAUTH2_CLIENT_ID=...
export GEMINI_OAUTH2_CLIENT_SECRET=...
```

### Advanced Config
```bash
pistachio config set maxSteps 50        # Max tool steps per turn
pistachio config set sandbox.enabled true # Enable sandboxing
```

## Running Pistachio

### Interactive Mode
The primary way to use Pistachio.
```bash
pistachio chat
```

### Headless Mode (Single Prompt)
Useful for CI/CD or scripts.
```bash
pistachio chat --print "Summarize the project structure"
# Or via pipe
echo "Fix the typo in src/main.ts" | pistachio chat
```

### Isolated Worktree
Run Pistachio in a temporary git worktree to keep your main branch clean.
```bash
pistachio chat --worktree my-fix-branch
```

## Keyboard Shortcuts
- **Shift + Enter**: Add a newline (multi-line input).
- **Ctrl + C**: Stop the current agent process.
- **Up/Down Arrows**: Navigate command history.
- **Tab**: Trigger the slash command menu.
- **Ctrl + L**: Clear the screen.
