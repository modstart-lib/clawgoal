import { setNativeNodes, setUserNodes } from '@/components/workflow/editor/base'
import { registerNodeIcons } from '@/components/workflow/editor/core/nodeIconMap'
import ChatOutputNode from './nodes/ChatOutput'
import AsksNode from './nodes/Asks'
import McpToolsCallNode from './nodes/McpToolsCall'
import {
  workflowExtensionNodeIcons,
  workflowExtensionNodes,
} from './functionCalls'

setUserNodes(workflowExtensionNodes)
setNativeNodes([ChatOutputNode, AsksNode, McpToolsCallNode])
registerNodeIcons(workflowExtensionNodeIcons)
