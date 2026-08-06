/**
 * Message role type
 */
export type MessageRole = 'user' | 'assistant'

/**
 * Node/task lifecycle stage — TaskStart, TaskNodeStart, tool call, workflow, AI thinking, etc.
 */
export interface MessageStage {
  /** Stage/node title */
  title: string
  /** Status */
  status: 'running' | 'success' | 'error'
  /** Success summary */
  success?: string
  /** Error message */
  error?: string
}

/**
 * Workflow execution card
 */
export interface MessageWorkflow {
  name: string
  title: string
  status: 'running' | 'paused' | 'success' | 'failed' | 'cancelled'
  logId?: number
  inputs?: Record<string, unknown>
  summary?: string
}

/**
 * Review/audit card
 */
export interface MessageReview {
  id: number
  type: 'code' | 'document' | 'plan' | 'media'
  title: string
  summary: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  /** Diff statistics like "+5 -3" */
  diffStat?: string
}

/**
 * Message Q&A interaction
 */
export interface MessageAsk {
  /** Ask ID (toolCallId from backend) */
  id: string
  /** Question text */
  question: string
  /** Option list */
  options: Array<string | { label: string; value: string }>
  /** Currently selected (1-based index, -1 means custom input) */
  optionActive: number
  /** Custom input content */
  optionInput?: string
  /** Submitted answer (used for read-only state) */
  optionSelected?: string
}

export interface MessageSuggestItem {
  /** Button text */
  text: string
  /** Optional onClick handler; if not provided, button will submit the message content as-is */
  checked: boolean
  /** Optional icon (Lucide icon name) */
  icon?: string
}

/**
 * Image attachment
 */
export interface ImageAttachment {
  /** Image name */
  name: string
  /** Image URL */
  url: string
  /** Image size (bytes) */
  size?: number
  /** Raw File object */
  file?: File
}

/**
 * File attachment
 */
export interface FileAttachment {
  /** File name */
  name: string
  /** File size (bytes) */
  size: number
  /** File MIME type */
  type?: string
  /** File URL (server-provided) */
  url?: string
  /** Raw File object */
  file?: File
}

/**
 * Message metadata — questionnaire response
 */
export interface AgentMessageMetaAsksResponse {
  type: 'asksResponse'
  /** ID of the associated questionnaire message */
  msgId: string
}

/**
 * Message metadata discriminated union type
 */
export type AgentMessageMeta = AgentMessageMetaAsksResponse

/**
 * File preview
 */
export interface FilePreview {
  /** Preview type: md or html */
  type: 'md' | 'html'
  /** File name */
  name: string
  /** File content */
  content: string
}

// ─── Part-based message model (inspired by OpenChamber) ───────────────────

/**
 * Text content part — Markdown rendered
 */
export interface TextPart {
  type: 'text'
  text: string
}

/**
 * Image display part
 */
export interface ImagePart {
  type: 'image'
  name: string
  url: string
  size?: number
}

/**
 * File attachment part
 */
export interface FilePart {
  type: 'file'
  name: string
  size: number
  url?: string
}

/**
 * Stage status part — tool progress, lifecycle, AI thinking
 */
export interface StagePart {
  type: 'stage'
  title: string
  status: 'running' | 'success' | 'error'
  success?: string
  error?: string
  /** Optional fetchLogs reference — attached by caller */
  fetchLogs?: (toolCallId: string) => Promise<any>
}

/**
 * Tool call card part
 */
export interface ToolPart {
  type: 'tool'
  toolName: string
  label?: string
  detail?: string
  toolCallId?: string
  status: 'running' | 'success' | 'error'
  paramsPreview?: string
  /** Optional fetchLogs reference — attached by caller */
  fetchLogs?: (toolCallId: string) => Promise<any>
}

/**
 * Workflow execution card part
 */
export interface WorkflowPart {
  type: 'workflow'
  name: string
  title: string
  status: 'running' | 'paused' | 'success' | 'failed' | 'cancelled'
  logId?: number
  inputs?: Record<string, unknown>
  summary?: string
}

/**
 * Review/audit card part
 */
export interface ReviewPart {
  type: 'review'
  id: number
  reviewType: 'code' | 'document' | 'plan' | 'media'
  title: string
  summary: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  diffStat?: string
}

/**
 * Interactive Q&A part
 */
export interface AskPart {
  type: 'ask'
  id: string
  question: string
  options: Array<string | { label: string; value: string }>
  optionActive: number
  optionInput?: string
  optionSelected?: string
}

/**
 * Quick reply suggest part
 */
export interface SuggestPart {
  type: 'suggest'
  text: string
  checked: boolean
  icon?: string
}

/**
 * File preview part
 */
export interface PreviewPart {
  type: 'preview'
  previewType: 'md' | 'html'
  name: string
  content: string
}

/**
 * Action view button part — opens a detail modal
 */
export interface ActionViewPart {
  type: 'actionView'
  label: string
  data?: any
}

/**
 * Workspace directory browser part
 */
export interface DirBrowserPart {
  type: 'dirBrowser'
  workspaceHostId: number
  path: string
  title?: string
  url?: string
}

/**
 * Discriminated union of all Part types
 */
export type Part =
  | TextPart
  | ImagePart
  | FilePart
  | StagePart
  | ToolPart
  | WorkflowPart
  | ReviewPart
  | AskPart
  | SuggestPart
  | PreviewPart
  | ActionViewPart
  | DirBrowserPart

// ─── Agent message ───────────────────────────────────────────────────────

/**
 * Agent message
 *
 * Supports both the legacy flat-field format (for backward compat)
 * and the new Part-based format. When `parts` is present, UI renders
 * from `parts`; otherwise falls back to the flat fields.
 */
export interface AgentMessage {
  /** Message ID */
  id: string
  /** Message role */
  role: MessageRole
  /** Message type — 'newSession' marks the start of a new session */
  type?: 'newSession'
  /** Parts array (new Part-based model) */
  parts?: Part[]
  /** Legacy: Message content */
  content?: string
  /** Legacy: Image list */
  images?: ImageAttachment[]
  /** Legacy: File list */
  files?: FileAttachment[]
  /** Legacy: Stage — covers node lifecycle, tool calls, workflow status, AI thinking */
  stage?: MessageStage
  /** Legacy: Workflow execution card */
  workflow?: MessageWorkflow
  /** Legacy: Review/audit card */
  review?: MessageReview
  /** Legacy: Q&A interaction */
  asks?: MessageAsk[]
  /** Legacy: File preview */
  preview?: FilePreview
  /** Legacy: Suggest button */
  suggests?: MessageSuggestItem[]
  /** Legacy: Action view button */
  actionView?: { label: string; data?: any }
  /** Arbitrary metadata — e.g. { toolCallId, workflowId, auditId } */
  meta?: Record<string, any>
  /** Timestamp */
  timestamp: string
}

/**
 * Send message data
 */
export interface SendMessageData {
  /** Text content */
  content: string
  /** Image attachments */
  images: ImageAttachment[]
  /** File attachments */
  files: FileAttachment[]
  /** Additional metadata */
  meta?: AgentMessageMeta
}

// ─── Tool action types ────────────────────────────────────────────────────────

export interface ToolActionTextField {
  type: 'text'
  name: string
  title: string
  defaultValue?: string
  required?: boolean
}

export interface ToolActionRadioField {
  type: 'radio'
  name: string
  title: string
  options: string[]
  defaultValue?: string
  required?: boolean
}

export interface ToolActionTextareaField {
  type: 'textarea'
  name: string
  title: string
  defaultValue?: string
  required?: boolean
  minRows?: number
  maxRows?: number
}

export type ToolActionField =
  | ToolActionTextField
  | ToolActionRadioField
  | ToolActionTextareaField

export interface ToolActionFormConfig {
  fields: ToolActionField[]
  /** Mustache-style template rendered with field values. Use {{fieldName}} placeholders. */
  template: string
}

export interface ToolAction {
  type: 'form'
  /** Lucide icon name */
  icon?: string
  title: string
  config: ToolActionFormConfig
}

export interface SlashCommand {
  name: string
  title: string
  description?: string
  insertText?: string
  action?: 'newSession' | 'send'
}
