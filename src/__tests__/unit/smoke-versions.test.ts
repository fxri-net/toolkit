// 本地矩阵版本发现：用 mock 的管理器输出验证解析与回退顺序，不依赖本机安装
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  formatPlan,
  formatVersionEnd,
  formatVersionStart,
  matrixMajorsFor,
  parseArgs,
  parseEngineFloor,
  selectTargets,
} from "../../../scripts/smoke-versions.mjs"
import { discoverNodeVersions, NO_MANAGER_MESSAGE, parseNodeVersions } from "../../../scripts/version-discovery.mjs"

// 只让指定命令成功并记录调用顺序，其余命令模拟未安装
function mockManagers(outputs: Record<string, string>) {
  const calls: string[] = []
  const run = (command: string) => {
    calls.push(command)
    return command in outputs ? { ok: true, output: outputs[command] ?? "" } : { ok: false, output: "" }
  }
  return { calls, run }
}

// 目录回退用例的默认读取：读不到即视为该管理器没有安装目录
function missingDirs() {
  return () => {
    throw new Error("ENOENT")
  }
}

describe("版本生命周期文本", () => {
  it("开始行与通过结束行包含版本与耗时", () => {
    expect(formatVersionStart("20.20.2")).toBe("▶ Node 20.20.2 开始")
    expect(formatVersionEnd("20.20.2", { ok: true }, 1.234)).toBe("✔ Node 20.20.2 通过（1.2s）")
  })

  it("失败结束行包含错误摘要", () => {
    expect(formatVersionEnd("18.17.0", { ok: false, error: "安装失败" }, 3)).toBe("✖ Node 18.17.0 失败（3.0s）：安装失败")
  })
})

describe("parseNodeVersions", () => {
  it("兼容 v 前缀、裸版本号、空行与重复项", () => {
    const text = "\n  v18.17.0\r\n\n18.20.8\n  v18.17.0 \n  * 22.23.5 default\n"
    expect(parseNodeVersions(text)).toEqual(["18.17.0", "18.20.8", "22.23.5"])
  })
})

describe("discoverNodeVersions", () => {
  it("解析 fnm list 输出并按版本升序排列", () => {
    const { run } = mockManagers({ fnm: "* v22.23.5 default\n* v18.17.0\n* v20.11.0\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "20.11.0", "22.23.5"], source: "fnm list" })
  })

  it("fnm 不可用时按顺序回退 nvm list 并解析裸版本号", () => {
    const { calls, run } = mockManagers({ nvm: "  * 18.20.8 (Currently using 64-bit executable)\n    22.23.5\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "win32" })
    expect(result).toEqual({ versions: ["18.20.8", "22.23.5"], source: "nvm list" })
    expect(calls).toEqual(["fnm", "nvm"])
  })

  it("解析 volta list node 的 node@ 前缀", () => {
    const { calls, run } = mockManagers({ volta: "⚡️ Node runtimes:\n   node@18.17.0\n   node@24.22.3 (default)\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "24.22.3"], source: "volta list node" })
    expect(calls).toEqual(["fnm", "nvm", "volta"])
  })

  it("解析 asdf list nodejs 的裸版本号", () => {
    const { calls, run } = mockManagers({ asdf: "  18.17.0\n  26.13.1\n" })
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "26.13.1"], source: "asdf list nodejs" })
    expect(calls).toEqual(["fnm", "nvm", "volta", "asdf"])
  })

  it("管理器命令都不可用时回退常见安装目录", () => {
    const { run } = mockManagers({})
    const readDir = (dir: string) => {
      if (dir === join("/home/tester", ".fnm", "node-versions")) return ["v18.17.0", "v22.23.5"]
      throw new Error("ENOENT")
    }
    const result = discoverNodeVersions({ run, readDir, env: {}, home: "/home/tester", platform: "linux" })
    expect(result).toEqual({ versions: ["18.17.0", "22.23.5"], source: "fnm 版本目录" })
  })

  it("命令与目录都不可用时明确提示未发现管理器", () => {
    const { calls, run } = mockManagers({})
    const result = discoverNodeVersions({ run, readDir: missingDirs(), env: {}, home: "/none", platform: "linux" })
    expect(result).toEqual({ versions: [], source: "" })
    expect(calls).toEqual(["fnm", "nvm", "volta", "asdf"])
    expect(NO_MANAGER_MESSAGE).toBe("未发现可用 Node 版本管理器")
  })
})

describe("parseArgs", () => {
  it("默认轻量模式且不预览", () => {
    expect(parseArgs([])).toEqual({ mode: "light", list: false, errors: [] })
  })

  it("支持空格与等号两种 --mode 写法，并识别 --list", () => {
    expect(parseArgs(["--mode", "full"])).toEqual({ mode: "full", list: false, errors: [] })
    expect(parseArgs(["--mode=full", "--list"])).toEqual({ mode: "full", list: true, errors: [] })
  })

  it("模式非法或参数未知时收集错误而不静默回落", () => {
    expect(parseArgs(["--mode", "tiny"]).errors).toEqual(["--mode 仅支持 light / full，收到：tiny"])
    expect(parseArgs(["--mode"]).errors).toEqual(["--mode 仅支持 light / full，收到：空"])
    expect(parseArgs(["--bogus"]).errors).toEqual(["未知参数：--bogus"])
  })
})

describe("parseEngineFloor", () => {
  it("取 engines 精确下限，缺补丁号时补 .0", () => {
    expect(parseEngineFloor(">=18.17.0")).toBe("18.17.0")
    expect(parseEngineFloor(">=18.17")).toBe("18.17.0")
    expect(parseEngineFloor("")).toBe("")
  })
})

describe("matrixMajorsFor", () => {
  it("矩阵大版本随 engines 下限裁剪", () => {
    expect(matrixMajorsFor("18.17.0")).toEqual([18, 19, 21, 22, 23, 24, 25, 26])
    expect(matrixMajorsFor("20.0.0")).toEqual([21, 22, 23, 24, 25, 26])
    expect(matrixMajorsFor("")).toEqual([18, 19, 21, 22, 23, 24, 25, 26])
  })
})

describe("selectTargets", () => {
  const majors = matrixMajorsFor("18.17.0")

  it("轻量模式只取当前运行版本与 engines 下限", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["14.21.3", "18.17.0", "18.20.8", "20.20.2"],
      floor: "18.17.0",
      current: "20.20.2",
      majors,
    })
    expect(plan.targets).toEqual(["20.20.2", "18.17.0"])
    expect(plan.missingVersions).toEqual([])
    expect(plan.outside).toEqual([])
  })

  it("轻量模式下限未安装时只跑当前版本并提示", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["20.20.2"],
      floor: "18.17.0",
      current: "20.20.2",
      majors,
    })
    expect(plan.targets).toEqual(["20.20.2"])
    expect(plan.missingVersions).toEqual(["18.17.0"])
  })

  it("轻量模式排除低于下限的当前版本", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["14.21.3", "18.17.0"],
      floor: "18.17.0",
      current: "14.21.3",
      majors,
    })
    expect(plan.targets).toEqual(["18.17.0"])
    expect(plan.notes).toEqual(["低于 engines 下限，不测：Node 14.21.3"])
  })

  it("轻量模式当前版本不在管理器中时跳过并提示", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["18.17.0"],
      floor: "18.17.0",
      current: "20.20.2",
      majors,
    })
    expect(plan.targets).toEqual(["18.17.0"])
    expect(plan.notes).toEqual(["当前版本未在版本管理器中发现，跳过：Node 20.20.2"])
  })

  it("全量模式取矩阵内全部已装版本，14 / 16 / 20 只提示不测", () => {
    const installed = [
      "14.21.3",
      "16.20.2",
      "18.17.0",
      "18.20.8",
      "19.9.0",
      "20.20.2",
      "21.7.3",
      "22.23.5",
      "23.11.1",
      "24.22.3",
      "25.9.0",
      "26.13.1",
    ]
    const plan = selectTargets({ mode: "full", installed, floor: "18.17.0", current: "20.20.2", majors })
    expect(plan.targets).toEqual([
      "18.17.0",
      "18.20.8",
      "19.9.0",
      "21.7.3",
      "22.23.5",
      "23.11.1",
      "24.22.3",
      "25.9.0",
      "26.13.1",
    ])
    expect(plan.outside).toEqual(["14.21.3", "16.20.2", "20.20.2"])
    expect(plan.missingMajors).toEqual([])
  })

  it("全量模式列出矩阵内未安装的大版本", () => {
    const plan = selectTargets({ mode: "full", installed: ["18.17.0"], floor: "18.17.0", current: "20.20.2", majors })
    expect(plan.targets).toEqual(["18.17.0"])
    expect(plan.missingMajors).toEqual(["19", "21", "22", "23", "24", "25", "26"])
  })
})

describe("formatPlan", () => {
  it("轻量模式首行说明当前版本与下限，末行列出将跑版本", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["18.17.0", "20.20.2"],
      floor: "18.17.0",
      current: "20.20.2",
      majors: matrixMajorsFor("18.17.0"),
    })
    const lines = formatPlan(plan, "fnm list")
    expect(lines[0]).toBe("本地多版本矩阵：light 模式；当前 Node 20.20.2 + engines 下限 18.17.0（版本来源：fnm list）")
    expect(lines.at(-1)).toBe("本次将跑：Node 20.20.2、18.17.0")
  })

  it("下限未安装时输出未安装提示", () => {
    const plan = selectTargets({
      mode: "light",
      installed: ["20.20.2"],
      floor: "18.17.0",
      current: "20.20.2",
      majors: matrixMajorsFor("18.17.0"),
    })
    const lines = formatPlan(plan, "fnm list")
    expect(lines).toContain("未安装，仅提示（不下载）：Node 18.17.0")
    expect(lines.at(-1)).toBe("本次将跑：Node 20.20.2")
  })

  it("全量模式输出矩阵范围、未安装提示与不在矩阵版本", () => {
    const plan = selectTargets({ mode: "full", installed: ["18.17.0", "20.20.2"], floor: "18.17.0", current: "20.20.2", majors: matrixMajorsFor("18.17.0") })
    const lines = formatPlan(plan, "fnm list")
    expect(lines[0]).toBe("本地多版本矩阵：full 模式；Node 18、19、21、22、23、24、25、26（版本来源：fnm list）")
    expect(lines).toContain("不在矩阵，不测：Node 20.20.2")
    expect(lines).toContain("未安装，仅提示（不下载）：Node 19")
    expect(lines.at(-1)).toBe("本次将跑：Node 18.17.0")
  })

  it("无目标版本时明确说明本次没有可跑版本", () => {
    const plan = selectTargets({ mode: "light", installed: [], floor: "18.17.0", current: "18.17.0", majors: [] })
    expect(formatPlan(plan, "fnm list").at(-1)).toBe("本次没有可跑版本")
  })
})
