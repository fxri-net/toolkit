// CI 双平台独立性校验：GitHub Actions 与 GitLab CI 必须各自完整执行 pnpm verify，且不得互相依赖结果或产物
import { readFileSync } from "node:fs"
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

// 纯内容校验：供 CLI 与测试共用；返回问题列表（空数组表示独立且完整）
export function checkCiIndependenceContent({ github, gitlab }) {
  const problems = []
  const githubCheck = jobBlock(github, "check")
  if (!githubCheck || !/run:\s*pnpm verify\s*$/m.test(githubCheck)) {
    problems.push("GitHub Actions 的 check job 未完整执行 pnpm verify")
  }
  if (githubCheck && /run:\s*pnpm verify\s+--(tests-only|tests-focused|skip-)/m.test(githubCheck)) {
    problems.push("GitHub Actions 的 check job 不得裁剪为子集")
  }
  const gitlabTest = jobBlock(gitlab, "test")
  if (!gitlabTest || !/^\s*-\s*pnpm verify\s*$/m.test(gitlabTest)) {
    problems.push("GitLab CI 的 test job 未完整执行 pnpm verify")
  }
  if (gitlabTest && /-\s*pnpm verify\s+--(tests-only|tests-focused|skip-)/m.test(gitlabTest)) {
    problems.push("GitLab CI 的 test job 不得裁剪为子集")
  }
  if (/gitlab/i.test(github)) problems.push("GitHub Actions 工作流不得引用 GitLab 结果或产物")
  if (/actions\/(download|upload)-artifact|verify-receipts|toolkit-tgz/i.test(gitlab)) {
    problems.push("GitLab CI 工作流不得引用 GitHub Actions 产物")
  }
  return problems
}

// CLI 入口：读取仓库两份 CI 配置并判定
if (process.argv[1] && /check-ci-independence\.mjs$/.test(process.argv[1])) {
  const root = process.cwd()
  const github = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8")
  const gitlab = readFileSync(join(root, ".gitlab-ci.yml"), "utf8")
  const problems = checkCiIndependenceContent({ github, gitlab })
  if (problems.length > 0) {
    console.error("✖ CI 双平台独立性校验失败：")
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exit(1)
  }
  console.log("✔ CI 双平台独立性校验通过（GitHub check 与 GitLab test 各自完整执行 pnpm verify）")
}
