import { getSharedDb } from '../../../backend/src/storage/sqlite.js'
import { ClawWorkflowStore } from './sqlite/store/workflow.js'
import { ClawWorkflowLogStore } from './sqlite/store/workflowLog.js'
import { AgentWorkflowSettingStore } from './sqlite/store/agentWorkflowSetting.js'

let _store:
  | {
      workflow: ClawWorkflowStore
      workflowLog: ClawWorkflowLogStore
      agentWorkflowSetting: AgentWorkflowSettingStore
    }
  | undefined

export function getClawWorkflowStore() {
  if (!_store) {
    const db = getSharedDb()
    _store = {
      workflow: new ClawWorkflowStore(db),
      workflowLog: new ClawWorkflowLogStore(db),
      agentWorkflowSetting: new AgentWorkflowSettingStore(db),
    }
  }
  return _store
}
