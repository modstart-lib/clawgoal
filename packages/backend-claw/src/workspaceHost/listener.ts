/**
 * Workspace host event listener.
 *
 * Subscribes to `workspaceHost:connected` and `workspaceHost:disconnected` events on
 * the eventBus and forwards them as outgoing messages from the Supervisor
 * agent so that operators receive real-time notifications about workspace host lifecycle:
 *
 *   workspaceHost:connected    → 🔌 WorkspaceHost online: "<title>" (id=<id>)
 *   workspaceHost:disconnected → 🔌 WorkspaceHost offline: "<title>" (id=<id>)
 *
 * This module must be initialised once during system boot via initWorkspaceHostListener().
 */

import { config } from '../../../backend/src/config/index.js'
import { useLocale } from '../locale/index.js'
import { agentManager } from '../agent/index.js'
import type { WorkspaceHostLifecycleEvent } from '../event/eventBus.js'
import { eventBus } from '../event/eventBus.js'
import { createLogger } from '../kernel/logger.js'
import { createNewSession } from '../storage/sessionManager.js'
import type { AgentContext } from '../types/index.js'
import { clawMessage } from '../types/index.js'
import { getAgentLogger } from '../utils/logger.js'

const logger = createLogger('workspace-host:listener')
const { t: tW } = useLocale(config.lang)

/** chatId used for internal workspace-host-triggered messages (no real channel conversation) */
const WORKSPACE_HOST_CHAT_ID = 0

function getSupervisor() {
  return agentManager.listAll().find((w) => w.roleName === 'supervisor')
}

function sendMessage(text: string, isError = false): void {
  const supervisor = getSupervisor()
  if (!supervisor) {
    logger.warn(
      'no supervisor agent found, skipping workspace host notification'
    )
    return
  }
  const sessionId = createNewSession(
    supervisor.tenantId,
    supervisor.userId,
    supervisor.id,
    0,
    text.slice(0, 100)
  )
  // DB 持久化由 agentLog.ts 通过 message:outgoing 事件驱动
  eventBus.emit('claw:message:outgoing', {
    agentId: supervisor.id,
    chatId: WORKSPACE_HOST_CHAT_ID,
    sessionId,
    content: clawMessage.text(text),
    userId: supervisor.userId,
    source: 'cron',
    ...(isError ? { isError: true } : {}),
    agentContext: {
      logger: getAgentLogger(supervisor.roleName, supervisor.id, '0'),
      tenantId: supervisor.tenantId,
      userId: supervisor.userId,
      agentId: Number(supervisor.id),
      sessionId,
    } satisfies AgentContext,
  })
}

function onWorkspaceHostConnected(evt: WorkspaceHostLifecycleEvent): void {
  const text = tW('claw.workspaceHostOnlineNotif')
    .replace('{title}', evt.workspaceHostTitle)
    .replace('{id}', String(evt.workspaceHostId))
  logger.info(
    { workspaceHostId: evt.workspaceHostId },
    'workspaceHost:connected notification'
  )
  sendMessage(text)
}

function onWorkspaceHostDisconnected(evt: WorkspaceHostLifecycleEvent): void {
  const text = tW('claw.workspaceHostOfflineNotif')
    .replace('{title}', evt.workspaceHostTitle)
    .replace('{id}', String(evt.workspaceHostId))
  logger.info(
    { workspaceHostId: evt.workspaceHostId },
    'workspaceHost:disconnected notification'
  )
  sendMessage(text, true)
}

/**
 * Register workspaceHost lifecycle event listeners.
 * Safe to call multiple times — subsequent calls are no-ops.
 */
let _initialized = false
export function initWorkspaceHostListener(): void {
  if (_initialized) return
  _initialized = true

  eventBus.on('claw:workspaceHost:connected', onWorkspaceHostConnected)
  eventBus.on('claw:workspaceHost:disconnected', onWorkspaceHostDisconnected)

  logger.info(
    'WorkspaceHost listener registered (workspaceHost:connected, workspaceHost:disconnected)'
  )
}
