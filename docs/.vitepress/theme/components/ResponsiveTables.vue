<script setup lang="ts">
// 表格呈现：桌面数据表外壳，移动端 2 列定义行 / 3–6 列记录卡，>6 列才横滑兜底
import { nextTick, onBeforeUnmount, onMounted, watch } from "vue"
import { useRoute } from "vitepress"

// 列数阈值：不超过 2 列用定义行，不超过 6 列用记录卡，其余横滑兜底
const KV_COLUMN_LIMIT = 2
const CARD_COLUMN_LIMIT = 6

const route = useRoute()
let observer: MutationObserver | undefined
let resizeObserver: ResizeObserver | undefined
const scrollWrappers = new Set<HTMLElement>()
const wideShells = new Set<HTMLElement>()

// 只在确实溢出时显示滑动提示，避免窄表出现误导文案
function updateScrollHint(wrapper: HTMLElement): void {
  const body = wrapper.querySelector<HTMLElement>(".fx-table-scroll-body")
  if (!body) return
  wrapper.classList.toggle("fx-scrollable", body.scrollWidth > body.clientWidth + 1)
}

// 宽表外壳仅在桌面且实际溢出时可聚焦：移动端记录卡与宽屏无溢出都不应产生假焦点
function updateWideShell(wrapper: HTMLElement): void {
  const focusable = window.matchMedia("(min-width: 769px)").matches && wrapper.scrollWidth > wrapper.clientWidth + 1
  if (focusable) {
    wrapper.tabIndex = 0
    wrapper.setAttribute("role", "region")
    wrapper.setAttribute("aria-label", "表格，可横向滚动查看")
    return
  }
  wrapper.removeAttribute("tabindex")
  wrapper.removeAttribute("role")
  wrapper.removeAttribute("aria-label")
}

function updateScrollStates(): void {
  for (const wrapper of [...scrollWrappers]) {
    if (!wrapper.isConnected) {
      scrollWrappers.delete(wrapper)
      continue
    }
    updateScrollHint(wrapper)
  }
  for (const wrapper of [...wideShells]) {
    if (!wrapper.isConnected) {
      wideShells.delete(wrapper)
      continue
    }
    updateWideShell(wrapper)
  }
}

// 普通表：只加外壳，桌面数据表与移动记录列表共用同一份 DOM
function wrapTable(table: HTMLTableElement, wide = false): void {
  const parent = table.parentElement
  if (!parent || parent.classList.contains("fx-table")) return
  const shell = document.createElement("div")
  shell.className = wide ? "fx-table fx-table-wide" : "fx-table"
  if (wide) {
    wideShells.add(shell)
    resizeObserver?.observe(shell)
  }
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
  scrollWrappers.add(shell)
  window.requestAnimationFrame(() => updateScrollHint(shell))
}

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
    if (headers.length <= KV_COLUMN_LIMIT) {
      table.classList.add("fx-table-kv")
      wrapTable(table)
    } else if (headers.length <= CARD_COLUMN_LIMIT) {
      table.classList.add("fx-table-cards")
      // 记录卡会改变 display，显式补回表格语义
      table.setAttribute("role", "table")
      for (const row of Array.from(table.rows)) row.setAttribute("role", "row")
      for (const cell of Array.from(table.querySelectorAll("th, td"))) cell.setAttribute("role", "cell")
      wrapTable(table, headers.length >= 5)
    } else {
      wrapScrollable(table)
    }
  }
}

async function refresh(): Promise<void> {
  await nextTick()
  annotate()
  updateScrollStates()
}

onMounted(() => {
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) updateWideShell(entry.target)
    }
  })
  refresh()
  // 内容页内动态插入的表格（如复制按钮、展开块）也要覆盖
  observer = new MutationObserver(() => annotate())
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener("resize", updateScrollStates)
})

watch(
  () => route.path,
  () => {
    refresh()
  },
)

onBeforeUnmount(() => {
  observer?.disconnect()
  resizeObserver?.disconnect()
  window.removeEventListener("resize", updateScrollStates)
})
</script>

<template>
  <span class="fx-responsive-tables" aria-hidden="true" />
</template>
