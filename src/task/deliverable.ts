// 任务交付物判定：任务区自身不计入交付物；开工阶段只要求登记，验收 / 归档 / 提交再要求可核验存在
import { existsSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { parseRegisteredPaths, isGitDeleted } from "./registered-paths"

// 外部交付物登记：任务档「影响范围」里的一行
const EXTERNAL_DELIVERABLE_RE = /^\s*[-*+]\s*外部交付物\s*[：:]/

export function hasExternalDeliverable(content: string): boolean {
  return content
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .some((line) => EXTERNAL_DELIVERABLE_RE.test(line))
}

// 是否为任务区自身路径：任务区读写不构成交付物，避免用任务档自证
function outsideTaskDir(path: string, taskDir: string, cwd: string): boolean {
  const abs = resolve(cwd, path)
  const dir = resolve(cwd, taskDir)
  return abs !== dir && !abs.startsWith(`${dir}${sep}`)
}

// 已登记的非任务区交付路径；开工阶段允许文件尚未创建
export function registeredDeliverablePaths(content: string, taskDir: string, cwd = process.cwd()): string[] {
  return parseRegisteredPaths(content).filter((path) => outsideTaskDir(path, taskDir, cwd))
}

// 开工阶段：至少登记一个非任务区路径或外部交付物
export function hasDeliverableRegistration(content: string, taskDir: string, cwd = process.cwd()): boolean {
  return hasExternalDeliverable(content) || registeredDeliverablePaths(content, taskDir, cwd).length > 0
}

// 验收 / 归档 / 提交阶段：外部交付物，或至少一个登记路径存在 / 被 git 确认为删除
export function hasVerifiableDeliverable(content: string, taskDir: string, cwd = process.cwd()): boolean {
  if (hasExternalDeliverable(content)) return true
  return registeredDeliverablePaths(content, taskDir, cwd).some((path) => existsSync(join(cwd, path)) || isGitDeleted(cwd, path))
}
