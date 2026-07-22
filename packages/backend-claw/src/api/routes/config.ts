/**
 * Claw config API routes
 *
 * POST /claw/config/paramForm  — return tools param config schema
 */
import { Router } from 'express'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { success } from '../../../../backend/src/utils/response.js'
import { ToolsParamConfig } from '../../tools/web.js'
import {
  getPlatformRouterConfig,
  setPlatformRouterConfig,
} from '../../kernel/platformRouter.js'
import {
  getCurrentClawSetting,
  getStoredClawSetting,
  saveClawSetting,
} from '../../utils/setting.js'
import { skillRegistry } from '../../skills/index.js'

const router: Router = Router()

/**
 * @Api /api/claw/config/paramForm
 * @Summary Get param form config
 * @ReturnDataExample [{"group":"搜索","params":[{"name":"Tools.Web.BraveApiKey","title":"Brave Search API Key","type":"text","defaultValue":""}]}]
 */
router.post(
  '/claw/config/paramForm',
  apiHandler(async (_req, res) => {
    return success(res, ToolsParamConfig)
  })
)
/**
 * @Api /api/claw/config/router/get
 * @Summary Get platform router config
 * @ReturnDataExample {"record":{"model":{"name":"default","temperature":0,"maxTokens":32},"workflowIntentPrompt":"","branchPrompt":""}}
 */
router.post(
  '/claw/config/router/get',
  apiHandler(async (_req, res) => {
    return success(res, { record: await getPlatformRouterConfig() })
  })
)

/**
 * @Api /api/claw/config/setting/get
 * @Summary Get claw setting
 * @ReturnDataExample {"record":{"skillDirs":["/path/to/skills"]}}
 */
router.post(
  '/claw/config/setting/get',
  apiHandler(async (_req, res) => {
    return success(res, { record: getStoredClawSetting() })
  })
)

export default router

/**
 * @Api /api/claw/config/router/edit
 * @Summary Edit platform router config
 * @BodyParam model object Router model ref
 * @BodyParam workflowIntentPrompt string Workflow intent prompt
 * @BodyParam branchPrompt string Branch prompt
 * @ReturnDataExample {"record":{"model":{"name":"default"}}}
 */
router.post(
  '/claw/config/router/edit',
  apiHandler(async (req, res) => {
    const { model, workflowIntentPrompt, branchPrompt } = req.body ?? {}
    const record = await setPlatformRouterConfig({
      model: model && typeof model === 'object' ? model : undefined,
      workflowIntentPrompt:
        typeof workflowIntentPrompt === 'string'
          ? workflowIntentPrompt
          : undefined,
      branchPrompt: typeof branchPrompt === 'string' ? branchPrompt : undefined,
    })
    return success(res, { record })
  })
)

/**
 * @Api /api/claw/config/setting/save
 * @Summary Save claw setting
 * @BodyParam skillDirs string[] Skill directories
 * @ReturnDataExample {"record":{"skillDirs":["/path/to/skills"]}}
 */
router.post(
  '/claw/config/setting/save',
  apiHandler(async (req, res) => {
    const { skillDirs } = req.body ?? {}
    const record = await saveClawSetting({
      skillDirs: Array.isArray(skillDirs) ? skillDirs.map(String) : [],
    })
    skillRegistry.setSkillDirs(getCurrentClawSetting().skillDirs)
    await skillRegistry.loadAll()
    return success(res, { record })
  })
)
