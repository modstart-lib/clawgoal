import type {
  ConversationEntry,
  IntentHistoryItem,
  NodeHistoryItem,
  RoutingIntent,
  UserResponse,
} from './types'

export interface BaseAgentState<T extends string> {
  /** Whether waiting for user input */
  isPending?: boolean
  /** Next node determined by the router */
  nextNode?: T
  /** Name of the currently executing node */
  currentNode?: T
  /** Previous executed node (supports back navigation) */
  previousNode?: T
  /** List of nodes currently allowed for jumping (for frontend display) */
  allowedNodes?: T[]
  /** Current user intent (structured) */
  userIntent?: RoutingIntent<T>
  /** Intent history records */
  intentHistories?: IntentHistoryItem<T>[]
  /** Node execution history (full record) */
  nodeHistories?: NodeHistoryItem<T>[]
  /** Multi-turn conversation history (supports context understanding) */
  conversationHistory?: ConversationEntry<T>[]
  /** User response (text, images, files, intent) */
  userResponse?: UserResponse<T>
}

export function createBaseState<T extends string>(): BaseAgentState<T> {
  return {}
}
