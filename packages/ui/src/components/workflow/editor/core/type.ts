export type NodeFieldDataType =
  | 'string'
  | 'object'
  | 'array'
  | 'number'
  | 'boolean'

export type NodeFieldWidget =
  | 'input'
  | 'textarea'
  | 'select'
  | 'multiSelect'
  | 'jsonEditor'
  | 'filePicker'
  | 'fileListPicker'
  | 'codeEditor'
  | 'markdownEditor'

export interface NodeField {
  name: string
  dataType: NodeFieldDataType
  widget: NodeFieldWidget
  defaultValue?: string | string[] | object | number | boolean
  title?: string
  placeholder?: string
  value?: string | string[] | object | number | boolean
  fileExtensions?: string[]
  selectOptions?: Array<string | { label: string; value: string }>
  /** Language for codeEditor widget: 'javascript' | 'typescript' | 'json' | 'yaml' | 'markdown' | 'shell' | 'text' */
  codeLanguage?: string
}

export interface NodeSelectorItem {
  type: string
  title: string
  description: string
}

export interface WorkflowNodeDef {
  type: string
  title: string
  icon: string | any
  description: string
  component: any
  configComponent?: any
  inputFields: NodeField[]
  outputFields: NodeField[]
  defaultData?: Record<string, unknown>
  native?: boolean
}

// 前端本地节点执行相关类型（供 FunctionCall 扩展节点使用）
export type NodeRunController = Record<string, any>
export type NodeRunParam = Record<string, any>
export type NodeRunResult = Record<string, any>
