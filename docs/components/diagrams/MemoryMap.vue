<script setup lang="ts">
// 三类记忆图：记忆 → 丢失原因 → 接住它的机制，节点均可点
import DiagramFrame from "../../.vitepress/theme/components/diagrams/DiagramFrame.vue"
import DiagramNode from "../../.vitepress/theme/components/diagrams/DiagramNode.vue"

interface MemoryLayer {
  title: string
  caption: string
  nodes: { id: string; label: string; to: string; note: string }[]
}

const MEMORY_LAYERS: MemoryLayer[] = [
  {
    title: "三类记忆",
    caption: "工程协作需要跨会话记住的东西",
    nodes: [
      { id: "plan", label: "方案细节", to: "/why-it-works", note: "打磨十几轮定下的边界与取舍" },
      { id: "decision", label: "认可结论", to: "/why-it-works", note: "多次确认过的决定" },
      { id: "lesson", label: "踩坑经验", to: "/why-it-works", note: "踩过一次的教训" },
    ],
  },
  {
    title: "为什么会丢",
    caption: "它们只活在对话里，没有落成仓库资产",
    nodes: [
      { id: "plan-lost", label: "方案只活在对话里", to: "/why-it-works", note: "会话一关就被挤出去" },
      { id: "decision-lost", label: "认可没落成记录", to: "/why-it-works", note: "换话题就无从查起" },
      { id: "lesson-lost", label: "经验没变成规则", to: "/why-it-works", note: "新会话重新讲一遍" },
    ],
  },
  {
    title: "哪套机制接住",
    caption: "把短暂的东西写进仓库，换会话、换人、换电脑都还在",
    nodes: [
      { id: "task", label: "任务档", to: "/guide/tasks", note: "定稿即落档" },
      { id: "plan-table", label: "计划表", to: "/guide/tasks#计划表与进度汇报", note: "先落档、再排顺序" },
      { id: "convention", label: "规范载体", to: "/guide/sessions#conventions-规范沉淀地", note: "会话经验沉淀成规范" },
    ],
  },
]
</script>

<template>
  <div class="fx-diagram fx-map">
    <template v-for="(layer, index) in MEMORY_LAYERS" :key="layer.title">
      <DiagramFrame :badge="String(index + 1).padStart(2, '0')" :title="layer.title" :caption="layer.caption">
        <div class="fx-nodes">
          <DiagramNode v-for="node in layer.nodes" :key="node.id" :to="node.to" :label="node.label" :note="node.note" />
        </div>
      </DiagramFrame>
      <div v-if="index < MEMORY_LAYERS.length - 1" class="fx-flow" aria-hidden="true">↓</div>
    </template>
  </div>
</template>

<style scoped>
.fx-map {
  display: grid;
  gap: 0;
}

/* 节点按可用宽度自适应：窄屏收窄到 132px 仍保持两列 */
.fx-nodes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
  gap: 8px;
}

@media (max-width: 768px) {
  .fx-nodes {
    grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  }
}

.fx-flow {
  justify-self: center;
  padding: 4px 0;
  color: var(--fx-text-3);
  font-size: 12px;
  line-height: 1;
}
</style>
