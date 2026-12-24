// 交互提示测试替身：统一维护应答队列、调用记录与取消错误，替代各测试文件重复 mock
export interface PromptStubHandlers {
  select?: (options: Record<string, unknown>) => unknown | Promise<unknown>
  checkbox?: (options: Record<string, unknown>) => unknown | Promise<unknown>
  input?: (options: Record<string, unknown>) => unknown | Promise<unknown>
  confirm?: (options: Record<string, unknown>) => unknown | Promise<unknown>
}

export interface PromptStub {
  handlers: PromptStubHandlers
  select: unknown[]
  checkbox: unknown[]
  input: unknown[]
  confirm: unknown[]
  selectCalls: Array<Record<string, unknown>>
  checkboxCalls: Array<Record<string, unknown>>
  inputCalls: Array<Record<string, unknown>>
  confirmCalls: Array<Record<string, unknown>>
}

export const promptStub: PromptStub = {
  handlers: {},
  select: [],
  checkbox: [],
  input: [],
  confirm: [],
  selectCalls: [],
  checkboxCalls: [],
  inputCalls: [],
  confirmCalls: [],
}

// 清空队列与调用记录：在用例之间保持隔离
export function resetPromptStub(): void {
  promptStub.handlers = {}
  promptStub.select.length = 0
  promptStub.checkbox.length = 0
  promptStub.input.length = 0
  promptStub.confirm.length = 0
  promptStub.selectCalls.length = 0
  promptStub.checkboxCalls.length = 0
  promptStub.inputCalls.length = 0
  promptStub.confirmCalls.length = 0
}

// 构造 inquirer 风格的取消错误：与真实 cancel 错误同名，供 askWithBack 折算返回 / 取消
export function cancelPromptError(message = "User force closed the prompt"): Error {
  return Object.assign(new Error(message), { name: "CancelPromptError" })
}

// 按队列顺序消费应答；队列空立即报错，避免测试悄悄落回真实提示
function consume(
  queue: unknown[],
  calls: Array<Record<string, unknown>>,
  options: Record<string, unknown>,
  name: "select" | "checkbox" | "input" | "confirm",
): Promise<unknown> | unknown {
  calls.push(options)
  const handler = promptStub.handlers[name]
  if (handler) {
    // 处理器同步抛错转成拒绝 Promise，保留 askWithBack 的取消处理；返回带 cancel 的 Promise 则原样透传
    try {
      return handler(options)
    } catch (error) {
      return Promise.reject(error)
    }
  }
  if (queue.length === 0) return Promise.reject(new Error(`测试提示替身缺少 ${name} 应答：请先用 promptStub.${name}.push(...) 排队`))
  const value = queue.shift()
  if (value instanceof Error) return Promise.reject(value)
  return Promise.resolve(value)
}

// 构造 loadPrompts 返回值：供 vi.mock("../../prompts") 的工厂复用
export function createPromptStubModule(): Record<string, unknown> {
  return {
    select: (options: Record<string, unknown>) => consume(promptStub.select, promptStub.selectCalls, options, "select"),
    checkbox: (options: Record<string, unknown>) => consume(promptStub.checkbox, promptStub.checkboxCalls, options, "checkbox"),
    input: (options: Record<string, unknown>) => consume(promptStub.input, promptStub.inputCalls, options, "input"),
    confirm: (options: Record<string, unknown>) => consume(promptStub.confirm, promptStub.confirmCalls, options, "confirm"),
  }
}
