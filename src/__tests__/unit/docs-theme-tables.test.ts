// @vitest-environment happy-dom
// 宽表外壳可聚焦条件：桌面且实际溢出才可聚焦，移动端与无溢出不得声明可横向滚动
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import { nextTick } from "vue"
import ResponsiveTables from "../../../docs/.vitepress/theme/components/ResponsiveTables.vue"

// 收集组件注册的内容更新回调，挂载后模拟 VitePress 在内容就绪时触发
const { contentUpdatedCallbacks } = vi.hoisted(() => ({ contentUpdatedCallbacks: [] as Array<() => void> }))

vi.mock("vitepress", () => ({
  onContentUpdated: (callback: () => void) => contentUpdatedCallbacks.push(callback),
}))

const dims = { scrollWidth: 900, clientWidth: 600 }
let desktop = true
const originalScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth")
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")

// 固定外壳尺寸：同一用例内可切换桌面 / 移动与是否溢出
function stubDimensions(): void {
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => dims.scrollWidth })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => dims.clientWidth })
}

beforeEach(() => {
  desktop = true
  dims.scrollWidth = 900
  dims.clientWidth = 600
  contentUpdatedCallbacks.length = 0
  document.body.innerHTML = ""
  stubDimensions()
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("769") ? desktop : false, media: query }))
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0)
    return 0
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
  if (originalScrollWidth) Object.defineProperty(HTMLElement.prototype, "scrollWidth", originalScrollWidth)
  else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth
  if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth)
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

// 挂载一张 5 / 6 列表格，返回组件与外壳
async function mountWideTable(columns: number) {
  const wrap = document.createElement("div")
  wrap.className = "vp-doc"
  const headers = Array.from({ length: columns }, (_, index) => `<th>列 ${index + 1}</th>`).join("")
  const cells = Array.from({ length: columns }, (_, index) => `<td>值 ${index + 1}</td>`).join("")
  wrap.innerHTML = `<table><thead><tr>${headers}</tr></thead><tbody><tr>${cells}</tr></tbody></table>`
  // happy-dom 未实现表格的 rows / tBodies / cells 集合，按真实 DOM 形态补只读访问器
  const table = wrap.querySelector("table") as HTMLTableElement
  const head = table.tHead as HTMLTableSectionElement
  Object.defineProperty(head, "rows", { configurable: true, get: () => Array.from(head.querySelectorAll("tr")) })
  Object.defineProperty(table, "tBodies", { configurable: true, get: () => Array.from(table.querySelectorAll("tbody")) })
  Object.defineProperty(table, "rows", { configurable: true, get: () => Array.from(table.querySelectorAll("tr")) })
  for (const body of Array.from(table.tBodies)) {
    Object.defineProperty(body, "rows", { configurable: true, get: () => Array.from(body.querySelectorAll("tr")) })
  }
  for (const row of Array.from(table.querySelectorAll("tr"))) {
    Object.defineProperty(row, "cells", { configurable: true, get: () => Array.from(row.children) })
  }
  document.body.append(wrap)
  const wrapper = mount(ResponsiveTables)
  // 模拟 VitePress 在内容挂载后触发 onContentUpdated
  for (const callback of contentUpdatedCallbacks) callback()
  await flushPromises()
  await nextTick()
  await nextTick()
  const shell = document.querySelector<HTMLElement>(".fx-table-wide")
  expect(shell, "未生成宽表外壳").not.toBeNull()
  return { wrapper, shell: shell as HTMLElement }
}

describe("文档站宽表：可聚焦条件", () => {
  it.each([5, 6])("%i 列桌面且溢出时可聚焦", async (columns) => {
    const { wrapper, shell } = await mountWideTable(columns)
    expect(shell.getAttribute("tabindex")).toBe("0")
    expect(shell.getAttribute("role")).toBe("region")
    expect(shell.getAttribute("aria-label")).toBe("表格，可横向滚动查看")
    wrapper.unmount()
  })

  it("移动端记录卡不可聚焦、不带可横向滚动声明", async () => {
    desktop = false
    const { wrapper, shell } = await mountWideTable(5)
    expect(shell.hasAttribute("tabindex")).toBe(false)
    expect(shell.hasAttribute("role")).toBe(false)
    expect(shell.hasAttribute("aria-label")).toBe(false)
    wrapper.unmount()
  })

  it("桌面无溢出时不可聚焦、不带可横向滚动声明", async () => {
    dims.scrollWidth = 600
    const { wrapper, shell } = await mountWideTable(6)
    expect(shell.hasAttribute("tabindex")).toBe(false)
    expect(shell.hasAttribute("role")).toBe(false)
    expect(shell.hasAttribute("aria-label")).toBe(false)
    wrapper.unmount()
  })

  it("宽度变化后属性随实际溢出状态更新", async () => {
    const { wrapper, shell } = await mountWideTable(5)
    expect(shell.getAttribute("tabindex")).toBe("0")
    dims.scrollWidth = 600
    window.dispatchEvent(new Event("resize"))
    await nextTick()
    expect(shell.hasAttribute("tabindex")).toBe(false)
    dims.scrollWidth = 900
    window.dispatchEvent(new Event("resize"))
    await nextTick()
    expect(shell.getAttribute("tabindex")).toBe("0")
    wrapper.unmount()
  })
})
