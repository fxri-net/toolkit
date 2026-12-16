// tasks 域
export * from "./task/types"
export { parseFrontmatter, stripFrontmatter } from "./task/parse"
export { listTaskFiles, dateFromFileName } from "./task/scan"
export { listTasks, printTasks, printTaskBoard } from "./task/list"
export { listActiveTasks, listArchivedTasks, queryTasks, orderRows, buildSummary } from "./task/query"
export { exportTasks, toCSV, toJSON } from "./task/export"
export { importTasks } from "./task/import"
export { parseArchiveTasks, archiveTasks } from "./task/archive"
export { normalizeCompleted } from "./task/archive-block"
export { validateTaskFile, validateTasks } from "./task/validate"
export type { CheckIssue, CheckResult, IssueLevel } from "./task/validate"
export { checkArchive, fixArchive } from "./task/normalize"
export type { NormalizeIssue, NormalizeResult } from "./task/normalize"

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

// 子进程执行域
export { runChild } from "./child-process"
export type { ChildHeartbeat, ChildOutputMode, ChildRunOptions, ChildRunResult, OutputSink } from "./child-process"

// 开关与配置域
export { parseBool, resolveEnabled } from "./switch"
export { loadToolkitConfig, getConfigSection, resetToolkitConfigCache, resolveTaskDir } from "./config"
export { configStatus } from "./config-status"

// usage 域 · 会话反查：供只读审计脚本复用，不在此层做判定
export { detectAgent, lookupSessionTranscript, parseSessionTranscript } from "./usage/sessions"
export { findLeakCandidates } from "./usage/sessions/leak"
export type { LeakCandidate, TriggerEntry } from "./usage/sessions/leak"
export type { SessionCall, SessionLookup, SessionMessage, SessionTranscript } from "./usage/sessions/types"
