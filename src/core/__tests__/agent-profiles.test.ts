import { describe, expect, it } from 'vitest';
import {
  BUILD_PROFILE,
  PLAN_PROFILE,
  EXPLORE_PROFILE,
  GENERAL_PROFILE,
  BUILT_IN_PROFILES,
  isToolAllowed,
  filterToolsForProfile,
  type AgentProfile,
} from '../agent-profiles.js';

describe('Built-in profiles', () => {
  it('should define 4 built-in profiles', () => {
    expect(Object.keys(BUILT_IN_PROFILES)).toEqual(['build', 'plan', 'explore', 'general']);
  });

  it('build profile should have default-open access', () => {
    expect(BUILD_PROFILE.defaultToolAccess).toBe('allow');
    expect(BUILD_PROFILE.canSpawnSubagents).toBe(true);
    expect(BUILD_PROFILE.maxSteps).toBe(25);
  });

  it('plan profile should have default-deny access', () => {
    expect(PLAN_PROFILE.defaultToolAccess).toBe('deny');
    expect(PLAN_PROFILE.canSpawnSubagents).toBe(true);
    expect(PLAN_PROFILE.persona).toContain('Planner');
    expect(PLAN_PROFILE.systemPromptExtension).toContain('PLAN MODE');
  });

  it('explore profile should have default-deny access and no subagents', () => {
    expect(EXPLORE_PROFILE.defaultToolAccess).toBe('deny');
    expect(EXPLORE_PROFILE.canSpawnSubagents).toBe(false);
    expect(EXPLORE_PROFILE.maxSteps).toBe(10);
  });

  it('general profile should have default-open access but no subagents', () => {
    expect(GENERAL_PROFILE.defaultToolAccess).toBe('allow');
    expect(GENERAL_PROFILE.canSpawnSubagents).toBe(false);
    expect(GENERAL_PROFILE.maxSteps).toBe(10);
  });
});

describe('isToolAllowed', () => {
  describe('build profile', () => {
    it('should allow all tools (default-open, no rules)', () => {
      expect(isToolAllowed(BUILD_PROFILE, 'read_file')).toBe(true);
      expect(isToolAllowed(BUILD_PROFILE, 'write_file')).toBe(true);
      expect(isToolAllowed(BUILD_PROFILE, 'run_shell_command')).toBe(true);
      expect(isToolAllowed(BUILD_PROFILE, 'edit_file')).toBe(true);
      expect(isToolAllowed(BUILD_PROFILE, 'delete_file')).toBe(true);
      expect(isToolAllowed(BUILD_PROFILE, 'task_agent')).toBe(true);
    });
  });

  describe('plan profile', () => {
    it('should allow read-only tools', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'read_file')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'read_file_window')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'list_directory')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'search_files')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'find_files')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'get_file_info')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'diff_files')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'web_fetch')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'web_search')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'git_status')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'git_log')).toBe(true);
    });

    it('should allow tracking tools', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'todo_write')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'memory_write')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'todo_read')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'memory_read')).toBe(true);
    });

    it('should allow sub-agent spawning', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'task_agent')).toBe(true);
    });

    it('should allow write_file for plan file writing (S48)', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'write_file')).toBe(true);
    });

    it('should allow plan workflow tools (S48)', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'plan_enter')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'plan_exit')).toBe(true);
      expect(isToolAllowed(PLAN_PROFILE, 'plan_advance')).toBe(true);
    });

    it('should deny edit/delete/shell tools', () => {
      expect(isToolAllowed(PLAN_PROFILE, 'edit_file')).toBe(false);
      expect(isToolAllowed(PLAN_PROFILE, 'delete_file')).toBe(false);
      expect(isToolAllowed(PLAN_PROFILE, 'move_file')).toBe(false);
      expect(isToolAllowed(PLAN_PROFILE, 'run_shell_command')).toBe(false);
      expect(isToolAllowed(PLAN_PROFILE, 'git_commit')).toBe(false);
    });
  });

  describe('explore profile', () => {
    it('should allow read-only tools', () => {
      expect(isToolAllowed(EXPLORE_PROFILE, 'read_file')).toBe(true);
      expect(isToolAllowed(EXPLORE_PROFILE, 'search_files')).toBe(true);
      expect(isToolAllowed(EXPLORE_PROFILE, 'list_directory')).toBe(true);
      expect(isToolAllowed(EXPLORE_PROFILE, 'web_fetch')).toBe(true);
    });

    it('should deny all write/execute tools', () => {
      expect(isToolAllowed(EXPLORE_PROFILE, 'write_file')).toBe(false);
      expect(isToolAllowed(EXPLORE_PROFILE, 'edit_file')).toBe(false);
      expect(isToolAllowed(EXPLORE_PROFILE, 'run_shell_command')).toBe(false);
      expect(isToolAllowed(EXPLORE_PROFILE, 'task_agent')).toBe(false);
      expect(isToolAllowed(EXPLORE_PROFILE, 'delete_file')).toBe(false);
      expect(isToolAllowed(EXPLORE_PROFILE, 'todo_write')).toBe(false);
    });
  });

  describe('general profile', () => {
    it('should allow most tools', () => {
      expect(isToolAllowed(GENERAL_PROFILE, 'read_file')).toBe(true);
      expect(isToolAllowed(GENERAL_PROFILE, 'write_file')).toBe(true);
      expect(isToolAllowed(GENERAL_PROFILE, 'run_shell_command')).toBe(true);
      expect(isToolAllowed(GENERAL_PROFILE, 'edit_file')).toBe(true);
    });

    it('should deny task_agent (prevents recursion)', () => {
      expect(isToolAllowed(GENERAL_PROFILE, 'task_agent')).toBe(false);
    });
  });

  describe('glob patterns', () => {
    it('should match wildcard patterns', () => {
      const profile: AgentProfile = {
        name: 'test',
        description: 'test',
        toolRules: [{ pattern: 'search_*', access: 'allow' }],
        defaultToolAccess: 'deny',
        canSpawnSubagents: false,
      };
      expect(isToolAllowed(profile, 'search_files')).toBe(true);
      expect(isToolAllowed(profile, 'search_code')).toBe(true);
      expect(isToolAllowed(profile, 'find_files')).toBe(false);
    });

    it('should match star-all pattern', () => {
      const profile: AgentProfile = {
        name: 'test',
        description: 'test',
        toolRules: [{ pattern: '*', access: 'allow' }],
        defaultToolAccess: 'deny',
        canSpawnSubagents: false,
      };
      expect(isToolAllowed(profile, 'anything')).toBe(true);
    });

    it('should respect first-match-wins ordering', () => {
      const profile: AgentProfile = {
        name: 'test',
        description: 'test',
        toolRules: [
          { pattern: 'run_shell_command', access: 'deny' },
          { pattern: '*', access: 'allow' },
        ],
        defaultToolAccess: 'deny',
        canSpawnSubagents: false,
      };
      expect(isToolAllowed(profile, 'run_shell_command')).toBe(false);
      expect(isToolAllowed(profile, 'read_file')).toBe(true);
    });
  });
});

describe('filterToolsForProfile', () => {
  const tools = [
    { name: 'read_file' },
    { name: 'write_file' },
    { name: 'run_shell_command' },
    { name: 'search_files' },
    { name: 'task_agent' },
  ];

  it('build profile should keep all tools', () => {
    const filtered = filterToolsForProfile(BUILD_PROFILE, tools);
    expect(filtered).toHaveLength(5);
  });

  it('explore profile should only keep read/search tools', () => {
    const filtered = filterToolsForProfile(EXPLORE_PROFILE, tools);
    const names = filtered.map((t) => t.name);
    expect(names).toContain('read_file');
    expect(names).toContain('search_files');
    expect(names).not.toContain('write_file');
    expect(names).not.toContain('run_shell_command');
    expect(names).not.toContain('task_agent');
  });

  it('general profile should keep all except task_agent', () => {
    const filtered = filterToolsForProfile(GENERAL_PROFILE, tools);
    const names = filtered.map((t) => t.name);
    expect(names).toContain('read_file');
    expect(names).toContain('write_file');
    expect(names).toContain('run_shell_command');
    expect(names).not.toContain('task_agent');
  });

  it('plan profile should keep read + tracking tools', () => {
    const allTools = [
      { name: 'read_file' },
      { name: 'write_file' },
      { name: 'search_files' },
      { name: 'todo_write' },
      { name: 'memory_write' },
      { name: 'edit_file' },
      { name: 'task_agent' },
    ];
    const filtered = filterToolsForProfile(PLAN_PROFILE, allTools);
    const names = filtered.map((t) => t.name);
    expect(names).toContain('read_file');
    expect(names).toContain('search_files');
    expect(names).toContain('todo_write');
    expect(names).toContain('memory_write');
    expect(names).toContain('task_agent');
    expect(names).toContain('write_file'); // S48: plan profile allows write_file for plan files
    expect(names).not.toContain('edit_file');
  });
});
