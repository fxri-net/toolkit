// 规则落点链接：POSIX 软链；Windows 先试软链，失败转硬链，仍失败降级副本并告警
import { existsSync, lstatSync, linkSync, mkdirSync, readlinkSync, statSync, symlinkSync } from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { getHomeDir } from "../config"
import { pathKey, stripTailSep } from "../skills/source/paths"
import { readTextFile } from "../read-text"
import { trashAwareRemove } from "../trash/store"
import { writeFileAtomic } from "../write-atomic"

export type RuleArtifactKind = "absent" | "link-ok" | "hardlink-ok" | "link-elsewhere" | "dangling" | "file" | "dir"

// 判型：软链看指向；硬链看 dev + ino + nlink；普通文件与目录单列
export function classifyRuleArtifact(target: string, source: string): RuleArtifactKind {
  let entry
  try {
    entry = lstatSync(target)
  } catch {
    return "absent"
  }
  if (entry.isSymbolicLink()) {
    let targetOfLink = ""
    try {
      targetOfLink = readlinkSync(target)
    } catch {
      return "dangling"
    }
    const abs = stripTailSep(isAbsolute(targetOfLink) ? targetOfLink : resolve(dirname(target), targetOfLink))
    if (!existsSync(abs)) return "dangling"
    return pathKey(abs) === pathKey(source) ? "link-ok" : "link-elsewhere"
  }
  if (entry.isDirectory()) return "dir"
  try {
    const sourceStat = statSync(source)
    const targetStat = statSync(target)
    if (sourceStat.dev === targetStat.dev && sourceStat.ino === targetStat.ino && targetStat.nlink >= 2) return "hardlink-ok"
  } catch {
    // 源文件不可读时按普通文件处理
  }
  return "file"
}

export interface RuleLinkResult {
  mode: "link" | "copy"
  linkKind: "symlink" | "hardlink" | "copy"
  reason?: string
}

// 建链接：失败逐级降级；副本内容与真源逐字一致，避免链接受限时静默缺规则
export function createRuleLink(source: string, target: string): RuleLinkResult {
  mkdirSync(dirname(target), { recursive: true })
  try {
    symlinkSync(source, target, "file")
    return { mode: "link", linkKind: "symlink" }
  } catch (symlinkError) {
    try {
      linkSync(source, target)
      return { mode: "link", linkKind: "hardlink" }
    } catch (hardlinkError) {
      writeFileAtomic(target, readTextFile(source))
      return {
        mode: "copy",
        linkKind: "copy",
        reason: `软链失败（${(symlinkError as Error).message}）；硬链失败（${(hardlinkError as Error).message}），已降级副本`,
      }
    }
  }
}

// 移除落点：链接/副本均走回收站，真源不受影响
export function removeRuleArtifact(target: string): void {
  trashAwareRemove(target, getHomeDir())
}

export function readRuleArtifact(target: string): string | null {
  return existsSync(target) ? readTextFile(target) : null
}

export function ruleBackupRoot(): string {
  return join(getHomeDir(), ".toolkit", "backup", "rules")
}
