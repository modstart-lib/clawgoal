/**
 * Hook API — public webhook endpoints (no auth required).
 *
 * Routes:
 *   GET  /hook/claw/agent/say/:token        — push message to agent channels via webhook token
 *   POST /hook/claw/agent/say/:token        — push message to agent channels via webhook token
 *   GET  /hook/claw/workflow/run/:token     — trigger workflow via hook token
 *   POST /hook/claw/workflow/run/:token     — trigger workflow via hook token
 *
 * Body / query params (agent say):
 *   content  (string, required) — message content
 *   format   ('markdown' | 'html' | 'text', default: 'markdown')
 *
 * Body / query params (workflow run):
 *   inputs   (object, optional) — workflow input parameters
 */

import { Router, type RequestHandler } from 'express'
import { logger } from '../../../../backend/src/utils/logger.js'
import { htmlToMarkdown } from '../../../../backend/src/utils/utils.js'
import { channelManager } from '../../channel/manager.js'
import { runClawWorkflow } from '../../kernel/clawWorkflowService.js'
import { getClawWorkflowStore } from '../../storage/workflowStore.js'

const router: Router = Router()

type WebhookFormat = 'markdown' | 'html' | 'text'

function normalizeToMarkdown(content: string, format: WebhookFormat): string {
  if (format === 'html') return htmlToMarkdown(content)
  return content
}

const agentSayHandler: RequestHandler = async (req, res) => {
  const token = req.params.token
  const content =
    (req.body as { content?: string })?.content ??
    (req.query.content as string | undefined)
  const format = ((req.body as { format?: string })?.format ??
    (req.query.format as string | undefined) ??
    'markdown') as WebhookFormat
  logger.info(
    { method: req.method, path: req.path, token, format },
    'hook_request'
  )
  if (!token || !content) {
    return res
      .status(400)
      .json({ code: 400, msg: 'token and content are required' })
  }
  const validFormats: WebhookFormat[] = ['markdown', 'html', 'text']
  if (!validFormats.includes(format)) {
    return res
      .status(400)
      .json({ code: 400, msg: 'format must be one of: markdown, html, text' })
  }
  const markdown = normalizeToMarkdown(String(content), format)
  try {
    const result = await channelManager.sendByWebhookToken(
      String(token),
      markdown
    )
    return res.json({ code: 0, msg: 'ok', data: result })
  } catch (err) {
    const e = err as Error & { code?: string }
    if (e.code === 'INVALID_TOKEN') {
      return res.status(403).json({ code: 403, msg: 'Invalid token' })
    }
    return res
      .status(500)
      .json({ code: 500, msg: e.message ?? 'Internal error' })
  }
}

/**
 * @Api /api/hook/claw/agent/say/:token
 * @Summary Say
 * @BodyParam content string Message content to send
 * @BodyParam format string? Message format: markdown|html|text (default: markdown)
 * @ReturnDataExample {"code":0,"msg":"ok","data":{}}
 */
router.post('/claw/agent/say/:token', agentSayHandler)

// ─── Workflow Hook Trigger ────────────────────────────────────────────────────

const workflowRunHandler: RequestHandler = async (req, res) => {
  const token = req.params.token
  if (!token) {
    return res.status(400).json({ code: 400, msg: 'token is required' })
  }

  const store = getClawWorkflowStore()
  const workflow = store.workflow.findByHookToken(String(token))
  if (!workflow) {
    return res.status(403).json({ code: 403, msg: 'Invalid token' })
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const inputs =
    body.inputs && typeof body.inputs === 'object' ? body.inputs : {}

  try {
    const result = await runClawWorkflow({
      tenantId: workflow.tenant_id,
      userId: workflow.user_id,
      id: workflow.id,
      inputs,
    })
    return res.json({ code: 0, msg: 'ok', data: result })
  } catch (err) {
    const e = err as Error
    return res
      .status(500)
      .json({ code: 500, msg: e.message ?? 'Internal error' })
  }
}

/**
 * @Api /api/hook/claw/workflow/run/:token
 * @Summary Hook trigger workflow run
 * @BodyParam inputs object? Workflow input parameters
 * @ReturnDataExample {"code":0,"msg":"ok","data":{"logId":1,"status":"running","summary":"workflow started"}}
 */
router.get('/claw/workflow/run/:token', workflowRunHandler)
/**
 * @Api /api/hook/claw/workflow/run/:token
 * @Summary Hook trigger workflow run (POST)
 * @BodyParam inputs object? Workflow input parameters
 * @ReturnDataExample {"code":0,"msg":"ok","data":{"logId":1,"status":"running","summary":"workflow started"}}
 */
router.post('/claw/workflow/run/:token', workflowRunHandler)

export default router
