<script setup lang="ts">
// 整站宽窄切换：两态各有一个静态按钮，显示由根类与 CSS 决定，组件本身不依赖响应式
// 只依赖相对模块，不直接导入 vue
import { DEFAULT_WIDTH, WIDTH_STORAGE_KEY } from "../width-init"

// 未接入 head 脚本时的兜底：初始化时按本地偏好或站点默认应用根类
if (typeof document !== "undefined") {
  const stored = window.localStorage.getItem(WIDTH_STORAGE_KEY)
  const initialNarrow = stored ? stored === "narrow" : DEFAULT_WIDTH === "narrow"
  document.documentElement.classList.toggle("fx-narrow", initialNarrow)
}

// 点击只切换根元素类与本地偏好；首帧状态已由 head 脚本在绘制前写好
function toggleWidth(): void {
  const next = !document.documentElement.classList.contains("fx-narrow")
  document.documentElement.classList.toggle("fx-narrow", next)
  window.localStorage.setItem(WIDTH_STORAGE_KEY, next ? "narrow" : "wide")
}
</script>

<template>
  <div class="fx-width-switch">
    <!-- 两态按钮仅一个可见；aria-checked 表示宽屏模式是否开启 -->
    <button
      class="fx-width-switch-track fx-width-switch-wide"
      type="button"
      role="switch"
      aria-checked="true"
      aria-label="切换到窄屏"
      title="切换到窄屏"
      @click="toggleWidth"
    >
      <span class="fx-width-switch-text">宽屏</span>
      <span class="fx-width-switch-knob" />
    </button>
    <button
      class="fx-width-switch-track fx-width-switch-narrow"
      type="button"
      role="switch"
      aria-checked="false"
      aria-label="切换到宽屏"
      title="切换到宽屏"
      @click="toggleWidth"
    >
      <span class="fx-width-switch-text">窄屏</span>
      <span class="fx-width-switch-knob" />
    </button>
  </div>
</template>

<style scoped>
/* 左侧竖线与外观按钮右侧的竖线一起把开关隔离出来 */
.fx-width-switch {
  display: inline-flex;
  align-items: center;
  height: 24px;
  margin-right: 8px;
  padding-left: 16px;
  border-left: 1px solid var(--vp-c-divider);
}

/* 文字内置的滑杆开关：宽屏用浅品牌底，窄屏用中性底，保持低饱和 */
.fx-width-switch-track {
  position: relative;
  width: 64px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  color: var(--vp-c-text-2);
  background-color: var(--vp-c-bg-alt);
}

.fx-width-switch-track[aria-checked="true"] {
  border-color: transparent;
  color: var(--vp-c-brand-1);
  background-color: var(--vp-c-brand-soft);
}

.fx-width-switch-track:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

/* 文字随状态瞬时换边，避免出现「先宽屏后窄屏」的过渡动画 */
.fx-width-switch-text {
  position: absolute;
  top: 0;
  font-size: 12px;
  line-height: 22px;
  white-space: nowrap;
}

.fx-width-switch-track[aria-checked="true"] .fx-width-switch-text {
  left: 9px;
  right: 26px;
  text-align: left;
}

.fx-width-switch-track[aria-checked="false"] .fx-width-switch-text {
  left: 26px;
  right: 9px;
  text-align: right;
}

.fx-width-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background-color: var(--vp-c-neutral-inverse);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
}

.fx-width-switch-track[aria-checked="true"] .fx-width-switch-knob {
  transform: translateX(40px);
}

/* 两态按钮互斥显示：根类在首帧前由 head 脚本写入，避免先宽后窄 */
.fx-width-switch-narrow {
  display: none;
}

html.fx-narrow .fx-width-switch-wide {
  display: none;
}

html.fx-narrow .fx-width-switch-narrow {
  display: inline-block;
}

/* 窄视口两种模式没有差异，隐藏入口 */
@media (max-width: 1023px) {
  .fx-width-switch {
    display: none;
  }
}
</style>
