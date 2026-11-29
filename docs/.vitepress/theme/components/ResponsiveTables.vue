<script setup lang="ts">
// 表格三形态：2 列键值、3–4 列行卡片、5 列以上横向滚动；改写只发生在渲染后的 DOM
import { nextTick, onBeforeUnmount, onMounted, watch } from "vue"
import { useRoute } from "vitepress"

// 列数阈值：不超过 2 列用键值行，不超过 4 列用行卡片，其余横向滚动
const KV_COLUMN_LIMIT = 2
const CARD_COLUMN_LIMIT = 4

const route = useRoute()
let observer: MutationObserver | undefined
const scrollWrappers = new Set<HTMLElement>()

// 只在确实溢出时显示滑动提示，避免窄表出现误导文案
function updateScrollHint(wrapper: HTMLElement): void {
  const body = wrapper.querySelector<HTMLElement>(".fx-table-scroll-body")
  if (!body) return
  wrapper.classList.toggle("fx-scrollable", body.scrollWidth > body.clientWidth + 1)
}

function updateScrollHints(): void {
  for (const wrapper of [...scrollWrappers]) {
    if (!wrapper.isConnected) {
      scrollWrappers.delete(wrapper)
      continue
    }
    updateScrollHint(wrapper)
  }
}

// 横向滚动：外层容器负责滚动，表格保持 table 布局，首列吸附
function wrapScrollable(table: HTMLTableElement): void {
  const parent = table.parentElement
  if (!parent || parent.classList.contains("fx-table-scroll")) return
  const wrapper = document.createElement("div")
  wrapper.className = "fx-table-scroll"
  const body = document.createElement("div")
  body.className = "fx-table-scroll-body"
  body.tabIndex = 0
  body.setAttribute("role", "region")
  body.setAttribute("aria-label", "表格，可左右滑动查看")
  const hint = document.createElement("span")
  hint.className = "fx-table-scroll-hint"
  hint.textContent = "左右滑动查看"
  parent.insertBefore(wrapper, table)
  body.appendChild(table)
  wrapper.append(body, hint)
  scrollWrappers.add(wrapper)
  window.requestAnimationFrame(() => updateScrollHint(wrapper))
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
    } else if (headers.length <= CARD_COLUMN_LIMIT) {
      table.classList.add("fx-table-cards")
      // 卡片化会改变 display，显式补回表格语义
      table.setAttribute("role", "table")
      for (const row of Array.from(table.rows)) row.setAttribute("role", "row")
      for (const cell of Array.from(table.querySelectorAll("th, td"))) cell.setAttribute("role", "cell")
    } else {
      wrapScrollable(table)
    }
  }
}

async function refresh(): Promise<void> {
  await nextTick()
  annotate()
  updateScrollHints()
}

onMounted(() => {
  refresh()
  // 内容页内动态插入的表格（如复制按钮、展开块）也要覆盖
  observer = new MutationObserver(() => annotate())
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener("resize", updateScrollHints)
})

watch(
  () => route.path,
  () => {
    refresh()
  },
)

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener("resize", updateScrollHints)
})
</script>

<template>
  <span class="fx-responsive-tables" aria-hidden="true" />
</template>
