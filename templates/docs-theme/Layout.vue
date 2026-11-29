<script setup lang="ts">
// 只扩展默认主题：顶栏挂宽窄切换，首页有 heroAside 时挂右侧流程卡
// 只依赖消费方已声明的 vitepress，不直接导入 vue
import DefaultTheme from "vitepress/theme"
import { useData } from "vitepress"
import HeroAside from "./components/HeroAside.vue"
import ResponsiveTables from "./components/ResponsiveTables.vue"
import WidthToggle from "./components/WidthToggle.vue"

const { frontmatter } = useData()
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-content-after>
      <WidthToggle />
    </template>
    <!-- 条件插槽：未配置 heroAside 时插槽键不存在，hero 保持单栏 -->
    <template v-if="frontmatter.heroAside" #home-hero-image>
      <HeroAside />
    </template>
  </DefaultTheme.Layout>
  <ResponsiveTables />
</template>
