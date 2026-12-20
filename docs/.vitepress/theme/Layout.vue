<script setup lang="ts">
// 只扩展默认主题：顶栏挂宽窄切换，首页配置 heroCard 时挂右侧卡片
// 只依赖消费方已声明的 vitepress，不直接导入 vue
import DefaultTheme from "vitepress/theme"
import { useData } from "vitepress"
import ResponsiveTables from "./components/ResponsiveTables.vue"
import WidthToggle from "./components/WidthToggle.vue"

const { frontmatter } = useData()
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-content-after>
      <WidthToggle />
    </template>
    <!-- 条件插槽：未配置 heroCard.component 时插槽键不存在，hero 保持单栏 -->
    <template v-if="frontmatter.heroCard?.component" #home-hero-image>
      <!-- 统一容器供公共段识别双栏，不依赖具体卡片根类 -->
      <div class="fx-hero-card-slot">
        <!-- 站点自备卡片组件：heroCard.component 指定全局注册名 -->
        <component :is="frontmatter.heroCard.component" />
      </div>
    </template>
  </DefaultTheme.Layout>
  <ResponsiveTables />
</template>
