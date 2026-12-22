// 验收戳：记录一次通过验收的交付文件内容哈希，供 task commit 校验「验收之后不再改文件」。
// 戳放在仓库已忽略的 .toolkit/cache/verify/ 下，不改工作区、不入库；任务区文件不计入哈希，归档写入不会让戳失效。
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { artifactDir, artifactMeta, entityNameFromKey } from "../runtime-artifacts"
import { findProjectRoot } from "../scope/paths"
import { cacheKeyFor } from "./cache-key"

export interface VerifyStamp {
  key: string
  hash: string
  verifiedAt: string
  files: string[]
}

// 戳文件路径：`<YYYYMMDD>-<任务键哈希>.json`，与计划 / 汇报缓存同款命名
function stampFile(cwd: string, key: string): string {
  return join(artifactDir(findProjectRoot(cwd), "verify"), entityNameFromKey(cacheKeyFor(key), "json"))
}

// 交付文件集合：排除任务区内的文件（归档、任务档不属于交付物，归档后才提交）
export function deliverableFiles(paths: string[], taskDir: string, cwd: string): string[] {
  const tasksRel = relative(cwd, taskDir).split(sep).join("/")
  return paths.filter((path) => !(tasksRel && (path === tasksRel || path.startsWith(`${tasksRel}/`))))
}

// 交付文件内容哈希：按路径排序后逐文件并入，缺文件也参与（避免删除后哈希不变）
export function hashFiles(files: string[], cwd: string): string {
  const hash = createHash("sha256")
  for (const file of [...files].sort()) {
    hash.update(file)
    hash.update("\0")
    try {
      hash.update(readFileSync(join(cwd, file)))
    } catch {
      hash.update("<missing>")
    }
    hash.update("\0")
  }
  return hash.digest("hex")
}

// 验收通过后写戳：哈希在全部检查通过后计算，保证记录的是最终内容
export function stampVerified(cwd: string, key: string, paths: string[], taskDir: string): VerifyStamp {
  const files = deliverableFiles(paths, taskDir, cwd)
  const meta = artifactMeta("verify", "task verify")
  const stamp: VerifyStamp & typeof meta = { ...meta, key, hash: hashFiles(files, cwd), verifiedAt: meta.createdAt, files }
  const file = stampFile(cwd, key)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, `${JSON.stringify(stamp, null, 2)}\n`, "utf8")
  return stamp
}

// 戳结构最小校验：缺字段或类型不符按无效戳处理，避免残缺对象进入后续哈希比对
function isValidVerifyStamp(value: unknown): value is VerifyStamp {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.key === "string" &&
    typeof candidate.hash === "string" &&
    typeof candidate.verifiedAt === "string" &&
    Array.isArray(candidate.files) &&
    candidate.files.every((file) => typeof file === "string")
  )
}

// 读取戳：不存在或解析失败返回 null（按未验收处理）；格式非法时告警提示（降级不静默）
export function readVerifyStamp(cwd: string, key: string): VerifyStamp | null {
  const file = stampFile(cwd, key)
  if (!existsSync(file)) return null
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
    if (isValidVerifyStamp(parsed)) return parsed
  } catch {
    // 解析失败与格式不符同样按无效戳处理
  }
  console.warn(`⚠️ 验收戳格式非法，已按未验收处理：${file}`)
  return null
}

// 删除戳：提交成功或验收失败时清理，避免旧戳被复用
export function clearVerifyStamp(cwd: string, key: string): void {
  rmSync(stampFile(cwd, key), { force: true })
}
