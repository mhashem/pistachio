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
  /** G12: Provider ID for provider-specific prompt sections. */
  providerId?: string;
}

export interface Skill {
  name: string;
  description: string;
  instructions: string;
  examples?: string[];
}
