export interface ProjectContext {
  name?: string;
  description?: string;
  architecture?: string;
  techStack?: string[];
  conventions?: string[];
  fileTree?: string;
  repoMap?: string;
  persona?: string;
  instructions?: string;
  gitContext?: string;
  /** Contents of .agent/memory.md — persistent project notes loaded at startup. */
  memory?: string;
}

export interface Skill {
  name: string;
  description: string;
  instructions: string;
  examples?: string[];
}

export interface AgentConfig {
  provider: string;
  model: string;
  apiKey?: string;
  workspaceRoot: string;
}
