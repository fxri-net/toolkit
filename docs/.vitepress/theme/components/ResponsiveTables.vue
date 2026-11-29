<script setup lang="ts">
// 表格增强的运行时兜底：静态表格已在构建期完成列数判定与结构改写
// 这里只处理动态插入的表格，以及宽表外壳的可聚焦状态（依赖实际溢出宽度）
// 只依赖 vitepress 的 onContentUpdated，不直接导入 vue
import { onContentUpdated } from "vitepress"
import { classifyTable } from "../markdown-tables"

let observer: MutationObserver | undefined
let resizeObserver: ResizeObserver | undefined
const wideShells = new Set<HTMLElement>()
let started = false

// 宽表外壳仅在桌面且实际溢出时可聚焦：移动端记录卡与宽屏无溢出都不应产生假焦点
function updateWideShell(shell: HTMLElement): void {
  const focusable = window.matchMedia("(min-width: 769px)").matches && shell.scrollWidth > shell.clientWidth + 1
  if (focusable) {
    shell.tabIndex = 0
    shell.setAttribute("role", "region")
    shell.setAttribute("aria-label", "表格，可横向滚动查看")
    return
  }
  shell.removeAttribute("tabindex")
  shell.removeAttribute("role")
  shell.removeAttribute("aria-label")
}

// 登记宽表外壳：构建期已生成外壳，这里只补可聚焦判定并跟踪尺寸变化
function trackWideShells(): void {
  for (const shell of Array.from(document.querySelectorAll<HTMLElement>(".vp-doc .fx-table-wide"))) {
    if (wideShells.has(shell)) continue
    wideShells.add(shell)
    resizeObserver?.observe(shell)
    updateWideShell(shell)
  }
  for (const shell of [...wideShells]) {
    if (shell.isConnected) continue
    resizeObserver?.unobserve(shell)
    wideShells.delete(shell)
  }
}

// 视口变化：宽表可聚焦状态随实际溢出更新（ResizeObserver 未触发的环境也有兜底）
function updateAllWideShells(): void {
  for (const shell of wideShells) updateWideShell(shell)
}

// 普通表：只加外壳，桌面数据表与移动记录列表共用同一份 DOM
function wrapTable(table: HTMLTableElement, wide: boolean): void {
  const parent = table.parentElement
  if (!parent || parent.classList.contains("fx-table")) return
  const shell = document.createElement("div")
  shell.className = wide ? "fx-table fx-table-wide" : "fx-table"
  parent.insertBefore(shell, table)
  shell.appendChild(table)
}

// 横滑兜底：仅 >6 列使用，提示放在滚动区上方
function wrapScrollable(table: HTMLTableElement): void {
  const parent = table.parentElement
  if (!parent || parent.classList.contains("fx-table")) return
  const shell = document.createElement("div")
  shell.className = "fx-table fx-table-scroll"
  const hint = document.createElement("span")
  hint.className = "fx-table-scroll-hint"
  hint.textContent = "左右滑动查看"
  const body = document.createElement("div")
  body.className = "fx-table-scroll-body"
  body.tabIndex = 0
  body.setAttribute("role", "region")
  body.setAttribute("aria-label", "表格，可左右滑动查看")
  parent.insertBefore(shell, table)
  body.appendChild(table)
  shell.append(hint, body)
}

// 仅处理构建期未覆盖的表格（动态组件、运行时插入的内容）
function annotate(): void {
  for (const table of Array.from(document.querySelectorAll<HTMLTableElement>(".vp-doc table"))) {
    if (table.dataset.fxResponsive === "done") continue
    const head = table.tHead
    if (!head || head.rows.length === 0) continue
    // 嵌套表格与已有角色标记的表格跳过，避免标签错位
    if (table.querySelector("table")) continue
    const lastRow = head.rows[head.rows.length - 1]
    if (!lastRow) continue
    const headers = Array.from(lastRow.cells).map((cell) => cell.textContent?.trim() ?? "")
    if (headers.length === 0) continue

    for (const body of Array.from(table.tBodies)) {
      for (const row of Array.from(body.rows)) {
        Array.from(row.cells).forEach((cell, index) => {
          const label = headers[index]
          if (label) cell.dataset.label = label
        })
      }
    }

    table.dataset.fxResponsive = "done"
    const layout = classifyTable(headers.length)
    if (layout === "scroll") {
      wrapScrollable(table)
      continue
    }
    table.classList.add(layout === "kv" ? "fx-table-kv" : "fx-table-cards")
    if (layout === "cards") {
      // 记录卡会改变 display，显式补回表格语义
      table.setAttribute("role", "table")
      for (const row of Array.from(table.rows)) row.setAttribute("role", "row")
      for (const cell of Array.from(table.querySelectorAll("th, td"))) cell.setAttribute("role", "cell")
    }
    wrapTable(table, headers.length >= 5)
  }
}

// 首次内容更新时创建观察器；主题 Layout 常驻，组件不会因路由切换卸载
function start(): void {
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) updateWideShell(entry.target)
    }
  })
  // 内容页内动态插入的表格（如展开块、组件渲染）也要覆盖
  observer = new MutationObserver(() => {
    annotate()
    trackWideShells()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener("resize", updateAllWideShells)
}

// 每次内容更新后补做增强；首次同时启动观察器
onContentUpdated(() => {
  if (!started) {
    started = true
    start()
  }
  annotate()
  trackWideShells()
})

// 开发期热更新时清理观察器，避免旧模块的监听继续运行
type HotContext = { dispose(callback: () => void): void }
const hot = (import.meta as ImportMeta & { hot?: HotContext }).hot
hot?.dispose(() => {
  observer?.disconnect()
  resizeObserver?.disconnect()
  window.removeEventListener("resize", updateAllWideShells)
})
</script>

<template>
  <span class="fx-responsive-tables" aria-hidden="true" />
</template>
