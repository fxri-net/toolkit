// @vitest-environment happy-dom
// RuleComposer 交互：默认选择、预设、排序、复制与 localStorage 恢复
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import RuleComposer from "../../../docs/components/RuleComposer.vue"

const STORAGE_KEY = "fxri-toolkit:rules:v1"
const originalClipboard = navigator.clipboard
const originalExecCommand = document.execCommand

// Node 25+ 自带实验性全局 localStorage，会遮蔽 happy-dom 的存储实现且缺少 clear 等方法；
// 组件只依赖 getItem / setItem / removeItem / clear，用内存实现保证跨 Node 大版本一致
const memoryStore = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    get length() {
      return memoryStore.size
    },
    clear: () => memoryStore.clear(),
    getItem: (key: string) => memoryStore.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryStore.set(key, String(value))
    },
    removeItem: (key: string) => {
      memoryStore.delete(key)
    },
    key: (index: number) => [...memoryStore.keys()][index] ?? null,
  },
})

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

afterEach(() => {
  // 恢复测试改写的原生对象，避免后续用例依赖执行顺序
  Object.defineProperty(navigator, "clipboard", { value: originalClipboard, configurable: true })
  Object.defineProperty(document, "execCommand", { value: originalExecCommand, configurable: true })
})

function checkedStates(wrapper: ReturnType<typeof mount>): boolean[] {
  return wrapper.findAll('input[type="checkbox"]').map((item) => (item.element as HTMLInputElement).checked)
}

describe("RuleComposer 交互", () => {
  it("默认选中推荐集（role / core / output / workflow / preferences / commit）", () => {
    const wrapper = mount(RuleComposer)
    expect(checkedStates(wrapper)).toEqual([true, true, true, true, true, true, false])
    expect(wrapper.text()).not.toContain("自用全篇")
  })

  it("点击全量预设后切换为全部模块", async () => {
    const wrapper = mount(RuleComposer)
    const button = wrapper.findAll(".rc-presets button").find((item) => item.text() === "全量")
    expect(button).toBeTruthy()
    await button!.trigger("click")
    expect(checkedStates(wrapper)).toEqual([true, true, true, true, true, true, true])
    expect(wrapper.find(".rc-preview pre").text()).toContain("## 可裁剪偏好")
  })

  it("预设由多切回少时整体覆盖，不保留上一次的模块", async () => {
    const wrapper = mount(RuleComposer)
    const presetButton = (label: string) => wrapper.findAll(".rc-presets button").find((item) => item.text() === label)!
    await presetButton("全量").trigger("click")
    expect(checkedStates(wrapper)).toEqual([true, true, true, true, true, true, true])
    await presetButton("极简").trigger("click")
    expect(checkedStates(wrapper)).toEqual([false, false, false, true, true, false, false])
    expect(wrapper.findAll(".rc-order li")).toHaveLength(2)
  })

  it("手动调整后显示自定义状态，点预设后消失", async () => {
    const wrapper = mount(RuleComposer)
    expect(wrapper.find(".rc-preset-state").exists()).toBe(false)
    await wrapper.findAll('input[type="checkbox"]')[6]!.setValue(true)
    expect(wrapper.find(".rc-preset-state").text()).toContain("当前：自定义")
    const button = wrapper.findAll(".rc-presets button").find((item) => item.text() === "推荐")!
    await button.trigger("click")
    expect(wrapper.find(".rc-preset-state").exists()).toBe(false)
  })

  it("全部取消清空选择、不写记忆，空态下按钮禁用", async () => {
    const wrapper = mount(RuleComposer)
    const clear = () => wrapper.findAll(".rc-toolbar button").find((item) => item.text() === "全部取消")!
    await clear().trigger("click")
    expect(checkedStates(wrapper)).toEqual([false, false, false, false, false, false, false])
    expect(wrapper.find(".rc-empty").exists()).toBe(true)
    expect(wrapper.find(".rc-primary").attributes("disabled")).toBeDefined()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(clear().attributes("disabled")).toBeDefined()
  })

  it("上移按钮改变组合顺序", async () => {
    const wrapper = mount(RuleComposer)
    const second = wrapper.findAll(".rc-order li")[1]
    await second!.find("button").trigger("click")
    expect(wrapper.findAll(".rc-order li")[0]!.text()).toContain("代码规范")
  })

  it("拖拽排序与上移结果一致", async () => {
    const wrapper = mount(RuleComposer)
    const items = wrapper.findAll(".rc-order li")
    await items[0]!.trigger("dragstart")
    await items[1]!.trigger("drop")
    expect(wrapper.findAll(".rc-order li")[0]!.text()).toContain("代码规范")
  })

  it("复制调用剪贴板并写入 localStorage", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    const wrapper = mount(RuleComposer)
    await wrapper.find(".rc-primary").trigger("click")
    await flushPromises()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0]?.[0]).toContain("## 代码规范")
    expect(wrapper.find(".rc-primary").text()).toBe("已复制")
  })

  it("选择变化后写入 schemaVersion 记忆", async () => {
    const wrapper = mount(RuleComposer)
    await flushPromises()
    await wrapper.findAll('input[type="checkbox"]')[0]!.setValue(false)
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>
    expect(stored.schemaVersion).toBe("1.0")
    expect(stored).not.toHaveProperty("schema")
  })

  it("复制成功 2 秒后按钮文案复位", async () => {
    vi.useFakeTimers()
    try {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
      const wrapper = mount(RuleComposer)
      await wrapper.find(".rc-primary").trigger("click")
      await flushPromises()
      expect(wrapper.find(".rc-primary").text()).toBe("已复制")
      vi.advanceTimersByTime(2000)
      await flushPromises()
      expect(wrapper.find(".rc-primary").text()).toBe("一键复制")
    } finally {
      vi.useRealTimers()
    }
  })

  it("重新挂载后从 localStorage 恢复选择", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: "1.0", modules: ["usage", "core"] }))
    const wrapper = mount(RuleComposer)
    await flushPromises()
    const order = wrapper.findAll(".rc-order li").map((item) => item.text())
    expect(order[0]).toContain("技能使用情况")
    expect(order[1]).toContain("代码规范")
  })

  it("兼容旧 schema 写法的本地记忆", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: 1, modules: ["usage", "core"] }))
    const wrapper = mount(RuleComposer)
    await flushPromises()
    const order = wrapper.findAll(".rc-order li").map((item) => item.text())
    expect(order[0]).toContain("技能使用情况")
    expect(order[1]).toContain("代码规范")
  })

  it("本地存储被禁用时仍可用", async () => {
    const blocked = () => {
      throw new Error("blocked")
    }
    vi.spyOn(localStorage, "getItem").mockImplementation(blocked)
    vi.spyOn(localStorage, "setItem").mockImplementation(blocked)
    vi.spyOn(localStorage, "removeItem").mockImplementation(blocked)
    const wrapper = mount(RuleComposer)
    await flushPromises()
    expect(wrapper.text()).toContain("当前浏览器不可用本地存储")
    await wrapper.findAll('input[type="checkbox"]')[0]!.setValue(false)
    expect(checkedStates(wrapper)[0]).toBe(false)
  })

  it("复制失败时显示复制失败，不误报已复制", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true })
    const execCommand = vi.fn(() => {
      throw new Error("copy failed")
    })
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true })
    const wrapper = mount(RuleComposer)
    await wrapper.find(".rc-primary").trigger("click")
    await flushPromises()
    expect(execCommand).toHaveBeenCalledWith("copy")
    expect(wrapper.find(".rc-primary").text()).toBe("复制失败")
    // execCommand 抛错时临时 textarea 也必须清理
    expect(document.querySelectorAll("textarea")).toHaveLength(0)
    const resetButton = wrapper.findAll(".rc-toolbar button").find((item) => item.text().includes("恢复默认"))
    await resetButton!.trigger("click")
    expect(wrapper.find(".rc-primary").text()).toBe("一键复制")
  })

  it("连续复制先成功后失败时不残留已复制状态", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("copy failed"))
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true })
    const wrapper = mount(RuleComposer)
    await wrapper.find(".rc-primary").trigger("click")
    await flushPromises()
    expect(wrapper.find(".rc-primary").text()).toBe("已复制")
    await wrapper.find(".rc-primary").trigger("click")
    await flushPromises()
    expect(wrapper.find(".rc-primary").text()).toBe("复制失败")
  })
})
