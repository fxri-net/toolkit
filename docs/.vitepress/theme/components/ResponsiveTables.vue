<script setup lang="ts">
// 表格双形态：窄屏按列数决定卡片化或横向滚动，改写只发生在渲染后的 DOM
import { nextTick, onBeforeUnmount, onMounted, watch } from "vue"
import { useRoute } from "vitepress"

// 列数不超过该值的表格在窄屏卡片化，超过则保留横向滚动
const CARD_COLUMN_LIMIT = 6

const route = useRoute()
let observer: MutationObserver | undefined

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

    if (headers.length <= CARD_COLUMN_LIMIT) {
      table.classList.add("fx-table-cards")
      // 卡片化会改变 display，显式补回表格语义
      table.setAttribute("role", "table")
      for (const row of Array.from(table.rows)) row.setAttribute("role", "row")
      for (const cell of Array.from(table.querySelectorAll("th, td"))) cell.setAttribute("role", "cell")
    } else {
      table.classList.add("fx-table-scroll")
    }
    table.dataset.fxResponsive = "done"
  }
}

async function refresh(): Promise<void> {
  await nextTick()
  annotate()
}

onMounted(() => {
  refresh()
  // 内容页内动态插入的表格（如复制按钮、展开块）也要覆盖
  observer = new MutationObserver(() => annotate())
  observer.observe(document.body, { childList: true, subtree: true })
})

watch(
  () => route.path,
  () => {
    refresh()
  },
)

onBeforeUnmount(() => {
  observer?.disconnect()
})
</script>

<template>
  <span class="fx-responsive-tables" aria-hidden="true" />
</template>
