// ESLint 扁平配置：@eslint/js 推荐 + typescript-eslint 推荐
import js from "@eslint/js"
import tseslint from "typescript-eslint"

// 运行时基线：package.json 的 engines 为 Node >=18.17.0，禁用仅更高版本才稳定的内置 API
const NODE_BASELINE_BANS = [
  ["CallExpression[callee.object.name='Array'][callee.property.name='fromAsync']", "Array.fromAsync"],
  ["CallExpression[callee.object.name='Object'][callee.property.name='groupBy']", "Object.groupBy"],
  ["CallExpression[callee.object.name='Map'][callee.property.name='groupBy']", "Map.groupBy"],
  ["CallExpression[callee.object.name='Promise'][callee.property.name='withResolvers']", "Promise.withResolvers"],
  ["CallExpression[callee.property.name=/^(toSorted|toReversed|toSpliced|with)$/]", "数组的 toSorted / toReversed / toSpliced / with"],
  ["CallExpression[callee.property.name='isWellFormed']", "String.prototype.isWellFormed"],
  ["CallExpression[callee.property.name='toWellFormed']", "String.prototype.toWellFormed"],
]

// 运行时基线禁用项：统一转成 eslint 选择器
const NODE_BASELINE_RULES = NODE_BASELINE_BANS.map(([selector, api]) => ({
  selector,
  message: `${api} 需要 Node 20+；本项目 engines 基线为 18.17.0，请改用兼容写法`,
}))

// 着色入口唯一：ANSI 转义只允许出现在 src/term-style.ts，业务代码一律走 style.*
const ANSI_MESSAGE = "ANSI 转义只能写在 src/term-style.ts，业务代码请改用 style.ok / warn / error / hint / accent"
const ANSI_LITERAL_BANS = [
  // 字符串字面量里的真实 ESC 字符（源码写作 \u001b / \x1b）
  { selector: "Literal[value=/[\\u001b\\x1b]/]", message: ANSI_MESSAGE },
  // 模板字面量保留原样的转义写法（raw 中为反斜杠 + u001b / x1b）
  { selector: "TemplateElement[value.raw=/\\\\u001b|\\\\x1b/]", message: ANSI_MESSAGE },
]

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "coverage/**", "local/**", ".toolkit-verify/**", ".toolkit/cache/**", "docs/.vitepress/dist/**", "docs/.vitepress/cache/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // scripts/ 下的 Node 脚本（非 TS 源码）直接跑在 Node 环境，未引入 globals 包故按需声明
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
      },
    },
  },
  {
    rules: {
      // exceljs 为 CJS namespace 类型，跨模块 interop 需 any 兜底（import.ts / export.ts 已注释说明用途）
      "@typescript-eslint/no-explicit-any": "off",
      // 元数据行（负责人/状态/范围/完成时间）需用全角空格分隔，模板字符串中属有意书写
      "no-irregular-whitespace": "off",
      // 归档/修复的排他锁：openSync 返回值仅作 fd 占用标记，读与否不影响语义
      "no-useless-assignment": "off",
    },
  },
  {
    // 最低版本兼容：新 API 须先在 engines 下限验证，不得只为省事使用高版本内置
    files: ["src/**/*.ts", "scripts/**/*.mjs"],
    rules: {
      "no-restricted-syntax": ["error", ...NODE_BASELINE_RULES],
    },
  },
  {
    // 样式基建自身与其单测需要直接书写转义序列，其余 src 代码禁止散装 ANSI
    files: ["src/**/*.ts"],
    ignores: ["src/term-style.ts", "src/__tests__/unit/term-style.test.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...NODE_BASELINE_RULES, ...ANSI_LITERAL_BANS],
    },
  },
  {
    // 交互入口单一：所有交互都走 src/prompts.ts，禁止各命令直接依赖 inquirer
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@inquirer/prompts", message: "交互一律走 src/prompts.ts 的统一层，不要直接引入 inquirer" }],
        },
      ],
    },
  },
  {
    // unit 层准入：纯内存/纯函数测试，禁止真实文件系统、子进程与真实 Git 辅助
    files: ["src/__tests__/unit/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@inquirer/prompts", message: "交互一律走 src/prompts.ts 的统一层，不要直接引入 inquirer" },
            { name: "node:child_process", message: "unit 层禁止子进程；真实命令调用请放 integration / e2e 层" },
            { name: "node:fs", message: "unit 层禁止真实文件系统；文件/临时目录测试请放 integration / e2e 层" },
            { name: "node:fs/promises", message: "unit 层禁止真实文件系统；文件/临时目录测试请放 integration / e2e 层" },
          ],
          patterns: [
            { group: ["../helpers", "../temp-registry", "../setup-temp"], message: "unit 层禁止使用临时目录与进程级夹具，请下沉到 integration / e2e" },
          ],
        },
      ],
    },
  },
  {
    // 统一交互层自身是唯一合法引入点
    files: ["src/prompts.ts"],
    rules: { "no-restricted-imports": "off" },
  },
)
