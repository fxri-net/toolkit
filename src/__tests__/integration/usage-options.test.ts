// usage 选项元数据单测：四组选项的值、标签与说明完整，类型与枚举从同一真源派生
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  USAGE_CHANNEL_OPTIONS,
  USAGE_ROTATION_OPTIONS,
  USAGE_SKILL_MODE_OPTIONS,
  USAGE_SOURCE_OPTIONS,
  optionChoicesText,
  optionDescription,
  optionLabel,
  optionLabels,
  optionText,
  optionValues,
} from "../../usage/options"
import { USAGE_CHANNELS, USAGE_ROTATIONS, USAGE_SKILL_MODES, USAGE_SKILL_SOURCES } from "../../usage/types"

const groups = [
  ["技能来源", USAGE_SOURCE_OPTIONS],
  ["采集通道", USAGE_CHANNEL_OPTIONS],
  ["技能模式", USAGE_SKILL_MODE_OPTIONS],
  ["事件轮转", USAGE_ROTATION_OPTIONS],
] as const

describe("usage 选项元数据", () => {
  it("四组选项的值唯一、标签与说明非空且不复用机器值", () => {
    for (const [name, options] of groups) {
      const values = options.map((item) => item.value)
      expect(new Set(values).size, `${name} 值重复`).toBe(values.length)
      for (const item of options) {
        expect(item.label, `${name} ${item.value} 缺标签`).not.toBe("")
        expect(item.description, `${name} ${item.value} 缺说明`).not.toBe("")
        expect(item.label, `${name} ${item.value} 标签不应等于机器值`).not.toBe(item.value)
      }
    }
  })

  it("技能来源标签统一为内置 / 第三方 / 未托管 / 未知", () => {
    expect(optionLabels(USAGE_SOURCE_OPTIONS)).toEqual({
      "toolkit-first-party": "内置",
      "toolkit-third-party": "第三方",
      unmanaged: "未托管",
      unknown: "未知",
    })
  })

  it("类型枚举从选项元数据派生，与 types 导出保持一致", () => {
    expect(USAGE_SKILL_SOURCES).toEqual(optionValues(USAGE_SOURCE_OPTIONS))
    expect(USAGE_CHANNELS).toEqual(optionValues(USAGE_CHANNEL_OPTIONS))
    expect(USAGE_SKILL_MODES).toEqual(optionValues(USAGE_SKILL_MODE_OPTIONS))
    expect(USAGE_ROTATIONS).toEqual(optionValues(USAGE_ROTATION_OPTIONS))
  })

  it("标签与说明查表：未知取值原样返回标签、说明为空", () => {
    expect(optionLabel(USAGE_SOURCE_OPTIONS, "toolkit-first-party")).toBe("内置")
    expect(optionLabel(USAGE_SOURCE_OPTIONS, "bogus")).toBe("bogus")
    expect(optionLabel(USAGE_CHANNEL_OPTIONS, "hook")).toBe("Agent Hook")
    expect(optionDescription(USAGE_CHANNEL_OPTIONS, "hook")).toContain("自动触发")
    expect(optionDescription(USAGE_CHANNEL_OPTIONS, "bogus")).toBe("")
    expect(optionText(USAGE_CHANNEL_OPTIONS, "rule")).toBe("全局规则上报（rule）")
    expect(optionText(USAGE_CHANNEL_OPTIONS, "bogus")).toBe("bogus")
  })

  it("可选值提示统一为「中文（原值）」写法", () => {
    expect(optionChoicesText(USAGE_SOURCE_OPTIONS)).toBe(
      "内置（toolkit-first-party） / 第三方（toolkit-third-party） / 未托管（unmanaged） / 未知（unknown）",
    )
    expect(optionChoicesText(USAGE_CHANNEL_OPTIONS)).toBe("全局规则上报（rule） / Agent Hook（hook）")
    expect(optionChoicesText(USAGE_SKILL_MODE_OPTIONS)).toBe("不采集（none） / 全部采集（all） / 仅名单（include） / 排除名单（exclude）")
    expect(optionChoicesText(USAGE_ROTATION_OPTIONS)).toBe("按月（monthly） / 按大小（size） / 不轮转（none）")
  })
})

const usageRoot = fileURLToPath(new URL("../../usage", import.meta.url))

// 递归收集 usage 域非测试源码
function usageSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...usageSourceFiles(full))
    else if (entry.name.endsWith(".ts")) out.push(full)
  }
  return out
}

// 去掉整行注释：守卫只看代码里的文案，注释中的术语不算硬编码
function codeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim()
      return !trimmed.startsWith("//") && !trimmed.startsWith("*") && !trimmed.startsWith("/*")
    })
}

describe("usage 选项标签守卫", () => {
  it("options.ts 之外不硬编码选项标签与旧称谓", () => {
    // 只列不易与普通用语混淆的标签；「内置 / 第三方」属常用词，由代码评审兜底
    const labels = ["一方", "全局规则上报", "Agent Hook", "未托管", "全部采集", "仅名单", "排除名单", "不轮转", "按月", "按大小"]
    const offenders: string[] = []
    for (const file of usageSourceFiles(usageRoot)) {
      const rel = file.slice(usageRoot.length + 1).replace(/\\/g, "/")
      if (rel === "options.ts") continue
      for (const line of codeLines(readFileSync(file, "utf8"))) {
        for (const label of labels) {
          if (line.includes(label)) offenders.push(`${rel}: ${label}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
