// tasks 域
export * from "./tasks/types"
export { parseFrontmatter, stripFrontmatter } from "./tasks/parse"
export { listTaskFiles, dateFromFileName } from "./tasks/scan"
export { listTasks, printTasks, printTaskBoard } from "./tasks/list"
export { listActiveTasks, listArchivedTasks, queryTasks, orderRows, buildSummary } from "./tasks/query"
export { exportTasks, toCSV, toJSON } from "./tasks/export"
export { importTasks } from "./tasks/import"
export { parseArchiveTasks, archiveTasks } from "./tasks/archive"
export { normalizeCompleted } from "./tasks/archive-block"
export { validateTaskFile, validateTasks } from "./tasks/validate"
export type { CheckIssue, CheckResult, IssueLevel } from "./tasks/validate"
export { checkArchive, fixArchive } from "./tasks/normalize"
export type { NormalizeIssue, NormalizeResult } from "./tasks/normalize"

// changelog 域
export * from "./changelog/languages"
export { collectChangelogs } from "./changelog/collect"
export type { CollectOptions } from "./changelog/collect"
export { localDate, formatChangelog, formatChangelogs } from "./changelog/format"
export { buildDocPage, buildDocPages, checkDoc, syncDoc, resolveDocOptions, syncDocAfterVersion, ARCHIVE_MARKER } from "./changelog/doc"
export type {
  DocOptions,
  DocCliOptions,
  DocCheckResult,
  DocCheckProblem,
  DocSplit,
  DocPages,
  DocArchivePage,
  DocSyncResult,
} from "./changelog/doc"

// privacy 域
export { redactText } from "./privacy/redact"

// 开关与配置域
export { parseBool, resolveEnabled } from "./switch"
export { loadToolkitConfig, getConfigSection, resetToolkitConfigCache, resolveTasksDir } from "./config"
export { configStatus } from "./config-status"

// usage 域 · 会话反查：供只读审计脚本复用，不在此层做判定
export { detectAgent, lookupSessionTranscript, parseSessionTranscript } from "./usage/sessions"
export { findLeakCandidates } from "./usage/sessions/leak"
export type { LeakCandidate, TriggerEntry } from "./usage/sessions/leak"
export type { SessionCall, SessionLookup, SessionMessage, SessionTranscript } from "./usage/sessions/types"
