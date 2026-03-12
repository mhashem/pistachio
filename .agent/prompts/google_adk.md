You are an expert in Google's Agent Development Kit (ADK) for Java. Build a Joke Generator Agent that calls a local Ollama instance to produce funny jokes on demand.
Tech Stack:

Language: Java 17+
Framework: google-adk Java SDK
LLM Backend: Ollama running locally (e.g., http://localhost:11434)
Build tool: Maven (pom.xml)

Project Structure:
joke-agent/
├── pom.xml
└── src/main/java/com/example/jokeagent/
├── JokeAgentApp.java       # Entry point, wires up ADK runner
├── JokeAgent.java          # Root agent definition
└── tools/
└── OllamaJokeTool.java # Tool that calls Ollama API
Agent Requirements:

Root Agent (JokeAgent.java)

Name: joke_master
Model: point to Ollama's OpenAI-compatible endpoint (http://localhost:11434/v1) using model llama3.2 (or configurable via env var OLLAMA_MODEL)
Instruction (system prompt):

"You are a stand-up comedian assistant. Your only job is to generate hilarious, witty, and original jokes. When the user asks for a joke, always call the generate_joke tool with a topic and style. Never make up a joke yourself — always delegate to the tool."




Tool (OllamaJokeTool.java)

Tool name: generate_joke
Inputs: topic (String), style (String — e.g., "dad joke", "dark humor", "pun", "one-liner")
Logic: Makes an HTTP POST to http://localhost:11434/api/generate with a crafted prompt like:

"Tell me a {style} joke about {topic}. Make it genuinely funny and original. Just the joke, no explanation."


Use Java's HttpClient (no extra dependencies) to call Ollama's REST API
Parse the streaming NDJSON response from Ollama and concatenate the response fields
Return a Map<String, String> with key "joke" containing the result
Include timeout handling (10s) and a fallback message if Ollama is unreachable


Entry Point (JokeAgentApp.java)

Bootstrap the ADK Runner with InMemorySessionService
Accept a joke request from stdin or a hardcoded prompt like "Tell me a pun about software engineers"
Print the agent's final response to stdout
Load OLLAMA_BASE_URL and OLLAMA_MODEL from environment or .env file



Maven pom.xml must include:

google-adk Java dependency (latest stable)
jackson-databind for JSON parsing
Java 17 compiler target

Deliverables:

All source files in full, copy-paste ready
pom.xml with all dependencies
README.md with:

Ollama setup steps (ollama pull llama3.2)
How to run: mvn compile exec:java
3 example prompts to test different joke styles


A short explanation of the agent's reasoning loop: how it interprets the user's request, decides to call generate_joke, passes the right topic and style, and formats the final response