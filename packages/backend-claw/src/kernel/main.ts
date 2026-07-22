/**
 * claw kernel helpers — internal subsystem utilities.
 * Initialization logic lives in index.ts (useClaw / initClaw).
 */

// Re-export key singletons for external consumers
export { agentManager } from '../agent/index.js'
export { channelManager } from '../channel/manager.js'
export { cronManager } from '../cron/index.js'
export { skillRegistry } from '../skills/index.js'
export { toolRegistry } from '../tools/index.js'
export { botGateway } from './gateway.js'
