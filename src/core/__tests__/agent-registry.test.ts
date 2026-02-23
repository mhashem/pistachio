import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AgentRegistry } from '../agent-registry.js';
import { BUILD_PROFILE, EXPLORE_PROFILE, type AgentProfile } from '../agent-profiles.js';

vi.mock('../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

describe('AgentRegistry', () => {
  let registry: AgentRegistry;

  beforeEach(() => {
    registry = new AgentRegistry();
  });

  it('should register all 4 built-in profiles', () => {
    const names = registry.list();
    expect(names).toContain('build');
    expect(names).toContain('plan');
    expect(names).toContain('explore');
    expect(names).toContain('general');
    expect(names).toHaveLength(4);
  });

  it('get() should return a profile by name', () => {
    const build = registry.get('build');
    expect(build).toBeDefined();
    expect(build!.name).toBe('build');
    expect(build!.defaultToolAccess).toBe('allow');
  });

  it('get() should return undefined for unknown name', () => {
    expect(registry.get('nonexistent')).toBeUndefined();
  });

  it('getOrThrow() should throw for unknown name', () => {
    expect(() => registry.getOrThrow('nonexistent')).toThrow('Unknown agent profile');
  });

  it('getOrThrow() should return profile for known name', () => {
    const profile = registry.getOrThrow('explore');
    expect(profile.name).toBe('explore');
  });

  it('register() should add a custom profile', () => {
    const custom: AgentProfile = {
      name: 'reviewer',
      description: 'Code review agent',
      toolRules: [{ pattern: 'read_*', access: 'allow' }],
      defaultToolAccess: 'deny',
      canSpawnSubagents: false,
    };
    registry.register(custom);

    const retrieved = registry.get('reviewer');
    expect(retrieved).toBeDefined();
    expect(retrieved!.description).toBe('Code review agent');
    expect(registry.list()).toHaveLength(5);
  });

  it('register() should overwrite existing profile', () => {
    const custom: AgentProfile = {
      name: 'build',
      description: 'Custom build agent',
      toolRules: [],
      defaultToolAccess: 'allow',
      canSpawnSubagents: true,
    };
    registry.register(custom);

    const retrieved = registry.get('build');
    expect(retrieved!.description).toBe('Custom build agent');
    expect(registry.list()).toHaveLength(4); // still 4, not 5
  });

  it('listProfiles() should return all profile objects', () => {
    const profiles = registry.listProfiles();
    expect(profiles).toHaveLength(4);
    expect(profiles.map((p) => p.name).sort()).toEqual(['build', 'explore', 'general', 'plan']);
  });

  it('loadCustomProfiles() should silently skip non-existent directory', () => {
    // Should not throw
    registry.loadCustomProfiles('/nonexistent/path');
    expect(registry.list()).toHaveLength(4);
  });
});
