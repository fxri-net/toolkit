// CI 双平台独立性校验：GitHub Actions 与 GitLab CI 必须各自在每次推送执行完整门禁，不得互相依赖结果或产物
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// 提取 job 文本块：支持 GitHub 的 2 空格缩进 job 与 GitLab 的顶层 job；按同级 job 名边界切分
function jobBlock(text, jobName) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => new RegExp(`^( *${jobName}):\\s*$`).test(line))
  if (start < 0) return null
  const indent = /^( *)/.exec(lines[start] ?? "")?.[1]?.length ?? 0
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const matched = new RegExp(`^ {${indent}}[A-Za-z0-9_-]+:\\s*$`).exec(lines[i] ?? "")
    if (matched) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join("\n")
}

// 列出 jobs 段的作业名：只认顶层 jobs 下 2 空格缩进的键，避免误扫 on 下的触发器名
function jobNamesOf(text) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line))
  if (start < 0) return []
  const names = []
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (/^\S/.test(line)) break
    const matched = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line)
    if (matched) names.push(matched[1])
  }
  return names
}

// GitLab 顶层作业名：跳过保留关键字与隐藏模板（点开头）
function gitlabJobNamesOf(text) {
  const reserved = new Set([
    "include",
    "variables",
    "workflow",
    "stages",
    "default",
    "image",
    "services",
    "before_script",
    "after_script",
    "cache",
  ])
  return text
    .split(/\r?\n/)
    .map((line) => /^([A-Za-z0-9][A-Za-z0-9_.-]*):\s*$/.exec(line)?.[1] ?? "")
    .filter((name) => name !== "" && !reserved.has(name))
}

// 解析 needs：支持行内数组与块状列表两种写法，去引号与空白
function parseNeeds(block) {
  const inline = /^ *needs:\s*\[([^\]]*)\]\s*$/m.exec(block)
  if (inline) {
    return inline[1]
      .split(",")
      .map((item) => item.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean)
  }
  const lines = block.split(/\r?\n/)
  const start = lines.findIndex((line) => /^ *needs:\s*$/.test(line))
  if (start < 0) return []
  const indent = /^( *)/.exec(lines[start])?.[1]?.length ?? 0
  const names = []
  for (let i = start + 1; i < lines.length; i++) {
    const matched = /^( *)- +(.+?)\s*$/.exec(lines[i] ?? "")
    if (!matched || matched[1].length <= indent) break
    names.push(matched[2].replace(/^["']|["']$/g, ""))
  }
  return names
}

/**
 * 纯内容校验：供 CLI 与测试共用；workflows 为 .github/workflows 下全部工作流文本；返回问题列表（空数组表示合规）
 * @param {{ github: string, gitlab: string, workflows?: Array<{ name: string, content: string } | string> }} input 两份 CI 配置与工作流清单
 * @return {string[]} 问题列表
 */
export function checkCiIndependenceContent({ github, gitlab, workflows = [] }) {
  const problems = []
  const githubCheck = jobBlock(github, "check")
  if (!githubCheck || !/run:\s*pnpm verify\s*$/m.test(githubCheck)) {
    problems.push("GitHub Actions 的 check job 未完整执行 pnpm verify")
  }
  if (githubCheck && /run:\s*pnpm verify\s+--(tests-only|tests-focused|skip-)/m.test(githubCheck)) {
    problems.push("GitHub Actions 的 check job 不得裁剪为子集")
  }
  // check 只承担完整门禁，平台凭证必须由覆盖全部质量门作业的聚合作业写出
  if (githubCheck && /"platform":"github"/.test(githubCheck)) {
    problems.push("GitHub Actions 的 check job 不得单独写平台凭证，应由覆盖全部质量门作业的聚合作业汇总")
  }
  // 跨平台作业每次推送执行完整测试，不得退回子集或跳过；耗时与覆盖率指标只在完整口径平台测量
  for (const name of ["windows", "macos"]) {
    const block = jobBlock(github, name)
    if (!block || !/run:\s*pnpm verify\s+--tests-only\s*$/m.test(block)) {
      problems.push(`GitHub Actions 的 ${name} job 未执行完整测试（应使用 pnpm verify --tests-only）`)
    }
    if (block && /--tests-focused|--skip-/.test(block)) {
      problems.push(`GitHub Actions 的 ${name} job 不得裁剪为子集`)
    }
  }
  // 聚合凭证作业：needs 必须覆盖 check 与两个跨平台作业，且写出 github 平台凭证
  const jobNames = jobNamesOf(github)
  const gateJobs = jobNames.filter((name) => {
    const block = jobBlock(github, name)
    return Boolean(block && /"platform":"github"/.test(block))
  })
  if (gateJobs.length === 0) {
    problems.push("GitHub Actions 缺少聚合平台凭证的作业（覆盖全部质量门作业后写 github.json）")
  } else if (gateJobs.length > 1) {
    problems.push(`GitHub Actions 只允许一个聚合凭证作业，发现：${gateJobs.join("、")}`)
  } else {
    const block = jobBlock(github, gateJobs[0]) ?? ""
    const needs = parseNeeds(block)
    for (const required of jobNames.filter((name) => name !== gateJobs[0])) {
      if (!needs.includes(required)) {
        problems.push(`GitHub Actions 凭证作业 ${gateJobs[0]} 的 needs 未覆盖 ${required}`)
      }
    }
  }
  // GitHub 工作流不得用定时任务补跑测试：全量必须在每次推送完成，不得后置到夜间或发布后
  for (const workflow of workflows) {
    const name = typeof workflow === "string" ? workflow : workflow.name
    const content = typeof workflow === "string" ? "" : (workflow.content ?? "")
    if (/^\s*schedule:/m.test(content) && /pnpm\s+verify|vitest/.test(content)) {
      problems.push(`GitHub Actions 工作流 ${name} 不得用定时任务补跑测试（全量必须在每次推送执行）`)
    }
  }
  if (/gitlab/i.test(github)) problems.push("GitHub Actions 工作流不得引用 GitLab 结果或产物")
  if (/actions\/(download|upload)-artifact|verify-receipts|toolkit-tgz/i.test(gitlab)) {
    problems.push("GitLab CI 工作流不得引用 GitHub Actions 产物")
  }
  // 作业安全上限：每个 GitHub 作业须声明正整数 timeout-minutes，GitLab 作业须声明 timeout
  for (const name of jobNames) {
    const block = jobBlock(github, name) ?? ""
    if (!/^ {4}timeout-minutes:\s*[1-9]\d*\s*$/m.test(block)) {
      problems.push(`GitHub Actions 的 ${name} job 缺少 timeout-minutes 安全上限`)
    }
  }
  for (const name of gitlabJobNamesOf(gitlab)) {
    const block = jobBlock(gitlab, name) ?? ""
    if (!/^ {2}timeout:\s*\S+/m.test(block)) {
      problems.push(`GitLab CI 的 ${name} job 缺少 timeout 安全上限`)
    }
  }
  const gitlabTest = jobBlock(gitlab, "test")
  if (!gitlabTest || !/^\s*-\s*pnpm verify\s*$/m.test(gitlabTest)) {
    problems.push("GitLab CI 的 test job 未完整执行 pnpm verify")
  }
  if (gitlabTest && /-\s*pnpm verify\s+--(tests-only|tests-focused|skip-)/m.test(gitlabTest)) {
    problems.push("GitLab CI 的 test job 不得裁剪为子集")
  }
  return problems
}

// CLI 入口：读取仓库两份 CI 配置与全部 GitHub 工作流并判定
if (process.argv[1] && /check-ci-independence\.mjs$/.test(process.argv[1])) {
  const root = process.cwd()
  const github = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8")
  const gitlab = readFileSync(join(root, ".gitlab-ci.yml"), "utf8")
  const workflowsDir = join(root, ".github", "workflows")
  const workflows = readdirSync(workflowsDir)
    .filter((name) => /\.ya?ml$/i.test(name))
    .map((name) => ({ name, content: readFileSync(join(workflowsDir, name), "utf8") }))
  const problems = checkCiIndependenceContent({ github, gitlab, workflows })
  if (problems.length > 0) {
    console.error("✖ CI 双平台独立性校验失败：")
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exit(1)
  }
  console.log("✔ CI 双平台独立性校验通过（GitHub check 完整执行 pnpm verify、windows/macos 全量测试、聚合凭证覆盖质量门作业，GitLab test 完整执行 pnpm verify）")
}
