// 作用域能力出口：路径、模式、判定、配置加载与契约类型
export * from "./types"
export { globToRegExp, matchGlob } from "./glob"
export { compilePattern, matchPathPattern, matchPattern, REGEX_PREFIX, type CompiledPattern, type PatternKind } from "./pattern"
export {
  expandHome,
  findGitRoot,
  findChildRepos,
  findProjectRoot,
  normalizeRemote,
  readGitRemote,
  resolveComparablePath,
  resolveProject,
  selectWritableProject,
  setProjectOverride,
  workspaceRepoLines,
  type ProjectInfo,
  type ProjectSource,
  type WorkspaceRepo,
} from "./paths"
export { decideScope } from "./decide"
export {
  compilePolicies,
  decidePolicy,
  isLegacyPolicyId,
  legacyToPolicies,
  readPolicyStats,
  resetPolicyStats,
  type CompileOptions,
  type CompiledPolicy,
  type CompiledPolicySet,
  type PolicyDecision,
  type ScopePolicyInput,
  type SkillProfileDefinition,
} from "./policy"
export { loadActivation, resolveScope, resetScopeCache, type ScopeReport } from "./load"
export { packageSkillDir, resolveGuard, runGuard, type GuardResult } from "./guard"
