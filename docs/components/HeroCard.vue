<script setup lang="ts">
// 首页右侧卡片：一条任务的一生，步骤与角色来自首页 frontmatter.heroCard
// 只依赖 vitepress，不直接导入 vue
import { useData } from "vitepress"

const { frontmatter } = useData()
</script>

<template>
  <div v-if="frontmatter.heroCard?.steps?.length" class="fx-hero-card fx-task">
    <div class="fx-task-bar">
      <span class="fx-task-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="fx-task-title">{{ frontmatter.heroCard.title }}</span>
    </div>
    <ol class="fx-task-steps">
      <li v-for="(step, index) in frontmatter.heroCard.steps" :key="index" class="fx-task-step">
        <span class="fx-task-index">{{ Number(index) + 1 }}</span>
        <span class="fx-task-text">{{ step.text }}</span>
        <span v-if="step.role" class="fx-task-role">{{ step.role }}</span>
      </li>
    </ol>
    <p v-if="frontmatter.heroCard?.note" class="fx-task-note">{{ frontmatter.heroCard.note }}</p>
  </div>
</template>

<style scoped>
.fx-task-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--fx-border, var(--vp-c-divider));
}

.fx-task-dots {
  display: inline-flex;
  gap: 5px;
}

.fx-task-dots i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--fx-border, var(--vp-c-divider));
}

.fx-task-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--fx-text-2, var(--vp-c-text-2));
}

.fx-task-steps {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 12px 0 0;
  padding: 12px;
  border-radius: 10px;
  background: var(--fx-bg-alt, var(--vp-c-bg-alt));
  list-style: none;
}

.fx-task-step {
  position: relative;
  display: grid;
  grid-template-columns: 24px 1fr auto;
  align-items: center;
  column-gap: 10px;
}

/* 步骤之间的竖线连接，最后一步不画 */
.fx-task-step:not(:last-child)::after {
  position: absolute;
  top: 26px;
  bottom: -12px;
  left: 11px;
  width: 1px;
  background-color: var(--fx-border, var(--vp-c-divider));
  content: "";
}

.fx-task-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  color: var(--fx-accent, var(--vp-c-brand-1));
  background-color: var(--fx-accent-soft, var(--vp-c-brand-soft));
}

.fx-task-text {
  font-size: 13px;
  line-height: 20px;
  color: var(--fx-text-1, var(--vp-c-text-1));
}

/* 末步强调：完成态 */
.fx-task-step:last-child .fx-task-text {
  font-weight: 600;
}

.fx-task-role {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  color: var(--fx-text-2, var(--vp-c-text-2));
  background-color: var(--vp-c-bg-soft, var(--vp-c-bg-alt));
  white-space: nowrap;
}

.fx-task-note {
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--fx-text-3, var(--vp-c-text-3));
}

/* 极窄屏：角色标签另起一行，序号保持顶部对齐，正文不再被标签挤压 */
@media (max-width: 480px) {
  .fx-task-step {
    grid-template-columns: 24px 1fr;
    row-gap: 4px;
    align-items: start;
  }

  .fx-task-role {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
