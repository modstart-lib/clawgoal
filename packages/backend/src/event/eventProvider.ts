/**
 * 事件提供者 — 统一注册入口
 *
 * 各模块通过 EventProvider 接口注册自身支持的事件，
 * 在 api/routes/event.ts 中通过 #if TYPE_XXX 条件编译注册。
 */

// ─── 类型定义 ─────────────────────────────────────────────────────────────────

export interface EventDef {
  /** 事件标识 */
  name: string
  /** 显示标题 */
  title: string
  /** 事件说明 */
  description: string
  /** 传入参数列表 */
  params: string[]
}

export interface EventGroup {
  name: string
  title: string
  events: EventDef[]
}

export interface EventProvider {
  /** 模块标识 */
  readonly moduleName: string
  /** 获取该模块支持的事件分组 */
  getGroups(): EventGroup[]
}

// ─── 全局注册器 ────────────────────────────────────────────────────────────────

const providers: EventProvider[] = []

/**
 * 注册一个事件提供者，由各模块在初始化时调用。
 * 通常配合 #if TYPE_XXX 条件编译使用。
 */
export function registerEventProvider(provider: EventProvider): void {
  // 避免重复注册
  if (providers.some((p) => p.moduleName === provider.moduleName)) return
  providers.push(provider)
}

/**
 * 获取所有已注册提供者的事件分组，用于 API 输出。
 */
export function getAllEventGroups(): EventGroup[] {
  const groups: EventGroup[] = []
  for (const p of providers) {
    groups.push(...p.getGroups())
  }
  return groups
}
