/**
 * 工作流事件 API — 统一入口
 *
 * 各模块通过 EventProvider 注册自身事件，在此通过 #if TYPE_XXX 条件编译注册。
 *
 * API:
 *   POST /api/event/groups  — 获取所有已注册的工作流事件分组
 */

import { Router } from 'express'
import { apiHandler } from '../../utils/api.js'
import { success } from '../../utils/response.js'
import {
  registerEventProvider,
  getAllEventGroups,
} from '../../event/eventProvider.js'

import { clawEventProvider } from '../../workflow/nodes/Start/events.js'
registerEventProvider(clawEventProvider)


const router = Router()

/**
 * @Api /api/event/groups
 * @Summary Get all registered workflow event groups
 * @Description Returns event groups from all modules (claw, ops, etc.) registered via EventProvider
 * @ReturnDataExample {"groups":[{"name":"message","title":"消息流","events":[{"name":"claw:message:incoming","title":"用户消息到达","description":"任意渠道收到用户消息时触发","params":["agentId","chatId","content","userId","channelId","sessionId","source"]}]}]}
 */
router.post(
  '/event/groups',
  apiHandler(async (_req, res) => {
    return success(res, { groups: getAllEventGroups() })
  })
)

export default router
