export interface ProjectContext {
  name?: string;
  description?: string;
  architecture?: string;
  techStack?: string[];
  conventions?: string[];
  fileTree?: string;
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
