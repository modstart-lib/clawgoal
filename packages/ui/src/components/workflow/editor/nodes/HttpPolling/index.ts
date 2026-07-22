import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '../../core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'
import RefreshCw from '~icons/lucide/refresh-cw'

export default {
  type: 'HttpPolling',
  title: i18n.global.t('workflowNode.httpPollingTitle'),
  icon: RefreshCw,
  description: i18n.global.t('workflowNode.httpPollingDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [],
  outputFields: [
    {
      name: 'Body',
      dataType: 'object' as const,
      widget: 'jsonEditor' as const,
    },
    { name: 'Status', dataType: 'number' as const, widget: 'input' as const },
    {
      name: 'Attempts',
      dataType: 'number' as const,
      widget: 'input' as const,
    },
  ],
  defaultData: {
    method: 'GET',
    url: '',
    headers: [],
    queryParams: [],
    bodyType: 'json',
    body: '',
    formParams: [],
    interval: 3000,
    maxRetries: 30,
    conditionCode: `/**
 * 轮询终止条件 - JS 匿名函数
 *
 * 支持以下三种写法：
 *
 * ① 匿名函数（推荐）：多行逻辑，灵活性最高
 *    function(ctx) { return ctx.body?.status === 'done'; }
 *
 * ② 纯表达式（简洁）：单行判断
 *    ctx.body?.status === 'done'
 *
 * ③ 异步函数：支持 await
 *    async function(ctx) { const res = await fetch(...); return res.ok; }
 *
 * ctx 对象属性：
 *   ctx.body    - HTTP 响应体（已解析的 JSON 或文本）
 *   ctx.status  - HTTP 状态码（如 200）
 *   ctx.headers - HTTP 响应头（键值对对象）
 *   ctx.attempt - 当前是第几次轮询（从 1 开始）
 */
function(ctx) {
  // 在此编写你的终止条件逻辑
  // 返回 true  → 停止轮询，继续执行后续节点
  // 返回 false → 继续下一次轮询
  return ctx.body?.status === 'done';
}`,
  },
} satisfies WorkflowNodeDef
