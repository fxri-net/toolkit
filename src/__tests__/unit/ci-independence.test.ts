// CI 双平台独立性校验器单测：只用固定样例验证检查逻辑，真实仓库配置由 scripts/check-ci-independence.mjs 步骤单次校验
import { describe, expect, it } from "vitest"
import { checkCiIndependenceContent } from "../../../scripts/check-ci-independence.mjs"

// 合规的 GitHub 样例：check 完整门禁、windows/macos 全量测试、聚合凭证覆盖全部质量门作业、各作业有安全超时
const okGithub = `jobs:
  check:
    timeout-minutes: 30
    steps:
      - run: pnpm verify
  windows:
    timeout-minutes: 30
    steps:
      - run: pnpm verify --tests-only
  macos:
    timeout-minutes: 30
    steps:
      - run: pnpm verify --tests-only
  ci-gate:
    timeout-minutes: 5
    needs: [check, windows, macos]
    steps:
      - run: printf '{"platform":"github","commit":"%s","result":"%s"}' "$COMMIT" "$RESULT" > .toolkit/cache/verify/ci/github.json
`
const okGitlab = `test:
  timeout: 30 minutes
  script:
    - pnpm verify
pages:
  timeout: 30 minutes
  script:
    - echo pages
`

describe("CI 双平台独立性校验", () => {
  it("两个平台各自完整执行 pnpm verify 时通过", () => {
    expect(checkCiIndependenceContent({ github: okGithub, gitlab: okGitlab })).toEqual([])
  })

  it("缺少完整全量或裁剪为子集时报错", () => {
    const problems = checkCiIndependenceContent({
      github: okGithub.replace("pnpm verify", "pnpm verify --tests-only"),
      gitlab: okGitlab.replace("test:\n  timeout: 30 minutes\n  script:\n    - pnpm verify\n", "test:\n  timeout: 30 minutes\n  script:\n    - echo skip\n"),
    })
    expect(problems.join("\n")).toContain("check job 未完整执行")
    expect(problems.join("\n")).toContain("test job 未完整执行")
    const subset = checkCiIndependenceContent({
      github: okGithub.replace("run: pnpm verify --tests-only", "run: pnpm verify --tests-focused"),
      gitlab: okGitlab,
    })
    expect(subset.join("\n")).toContain("windows job 未执行完整测试")
  })

  it("出现跨平台引用时报错", () => {
    const problems = checkCiIndependenceContent({
      github: `${okGithub}# gitlab result reference\n`,
      gitlab: `${okGitlab}  # actions/download-artifact\n`,
    })
    expect(problems).toContain("GitHub Actions 工作流不得引用 GitLab 结果或产物")
    expect(problems).toContain("GitLab CI 工作流不得引用 GitHub Actions 产物")
  })

  it("定时测试工作流、子集裁剪与凭证不走聚合作业时报错", () => {
    const scheduled = checkCiIndependenceContent({
      github: okGithub,
      gitlab: okGitlab,
      workflows: [
        {
          name: "nightly.yml",
          content: 'on:\n  schedule:\n    - cron: "30 18 * * *"\njobs:\n  full-tests:\n    steps:\n      - run: pnpm verify --tests-only\n',
        },
      ],
    })
    expect(scheduled.join("\n")).toContain("nightly.yml 不得用定时任务补跑测试")

    const checkReceipt = checkCiIndependenceContent({
      github: okGithub.replace(
        "      - run: pnpm verify\n",
        '      - run: pnpm verify\n      - run: printf \'{"platform":"github"}\' > .toolkit/cache/verify/ci/github.json\n',
      ),
      gitlab: okGitlab,
    })
    expect(checkReceipt.join("\n")).toContain("check job 不得单独写平台凭证")
    expect(checkReceipt.join("\n")).toContain("只允许一个聚合凭证作业")

    const missingNeeds = checkCiIndependenceContent({
      github: okGithub.replace("needs: [check, windows, macos]", "needs: [check]"),
      gitlab: okGitlab,
    })
    expect(missingNeeds.join("\n")).toContain("凭证作业 ci-gate 的 needs 未覆盖 windows")
  })

  it("作业缺少安全超时上限或超时非法时报错", () => {
    const missingGithub = checkCiIndependenceContent({
      github: okGithub.replace("    timeout-minutes: 30\n    steps:\n      - run: pnpm verify --tests-only", "    steps:\n      - run: pnpm verify --tests-only"),
      gitlab: okGitlab,
    })
    expect(missingGithub.join("\n")).toContain("windows job 缺少 timeout-minutes")

    const badGithub = checkCiIndependenceContent({
      github: okGithub.replace("timeout-minutes: 5", "timeout-minutes: 0"),
      gitlab: okGitlab,
    })
    expect(badGithub.join("\n")).toContain("ci-gate job 缺少 timeout-minutes")

    const missingGitlab = checkCiIndependenceContent({
      github: okGithub,
      gitlab: okGitlab.replace("pages:\n  timeout: 30 minutes\n", "pages:\n"),
    })
    expect(missingGitlab.join("\n")).toContain("GitLab CI 的 pages job 缺少 timeout")
  })
})
