import type { NodeFieldDataType } from './type.js'

function getNestedValue(obj: any, path: string): any {
  const keys = path.split('.')
  let current = obj
  for (const key of keys) {
    if (current && typeof current === 'object' && key in current) {
      current = current[key]
    } else {
      return undefined
    }
  }
  return current
}

function readVariable(path: string, variables: Record<string, any>): any {
  const parts = path.split('.')
  if (parts.length === 1) return variables[parts[0]]
  const sourceNodeTitle = parts[0]
  const fieldPath = parts.slice(1).join('.')
  if (!sourceNodeTitle || !fieldPath || !variables[sourceNodeTitle])
    return undefined
  return getNestedValue(variables[sourceNodeTitle], fieldPath)
}

function stringifyTemplateValue(value: any): string {
  return value && typeof value === 'object'
    ? JSON.stringify(value)
    : String(value)
}

function normalizeByDataType(value: any, dataType: NodeFieldDataType): any {
  if (dataType === 'string') {
    return value && typeof value === 'object'
      ? JSON.stringify(value)
      : String(value ?? '')
  }
  if (dataType === 'number') {
    const n = typeof value === 'number' ? value : Number(value)
    if (Number.isFinite(n)) return n
    throw new Error('workflow field value must be number')
  }
  if (dataType === 'boolean') {
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value !== 0
    if (typeof value === 'string') {
      const v = value.trim().toLowerCase()
      if (['true', '1', 'yes', 'on'].includes(v)) return true
      if (['false', '0', 'no', 'off', ''].includes(v)) return false
    }
    throw new Error('workflow field value must be boolean')
  }
  if (dataType === 'array') {
    if (Array.isArray(value)) return value
    throw new Error('workflow field value must be array')
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  throw new Error('workflow field value must be object')
}

function resolveVariables(
  value: string | object,
  variables: Record<string, any>,
  _defaultValue: string = '',
  dataType: NodeFieldDataType = 'string'
): any {
  const replaceVariable = (v: string): string => {
    return v.replace(/\$\{([^}]+)\}/g, (_, varPath) => {
      const resolved = readVariable(varPath, variables)
      return resolved === undefined ? '' : stringifyTemplateValue(resolved)
    })
  }

  const replaceVariableAll = (input: any): any => {
    if (typeof input === 'string') {
      const exact = input.match(/^\$\{([^}]+)\}$/)
      if (exact) {
        const resolved = readVariable(exact[1], variables)
        return resolved === undefined ? '' : resolved
      }
      return replaceVariable(input)
    } else if (Array.isArray(input))
      return input.map((item) => replaceVariableAll(item))
    else if (input && typeof input === 'object') {
      const res: any = {}
      for (const k in input) {
        res[k] = replaceVariableAll(input[k])
      }
      return res
    }
    return input
  }

  return normalizeByDataType(replaceVariableAll(value), dataType)
}

export { getNestedValue, normalizeByDataType, resolveVariables }
