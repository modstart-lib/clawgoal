/**
 * Lightweight JavaScript code formatter.
 * Handles indentation based on brace depth, preserving strings, comments, and regex literals.
 */
export function formatJavaScript(code: string): string {
  const lines = code.split('\n')
  const result: string[] = []
  let indent = 0
  const indentStr = '  '

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      // Keep one blank line max
      if (result.length > 0 && result[result.length - 1] !== '') {
        result.push('')
      }
      continue
    }

    // Parse the line to count braces correctly (skipping strings, comments, regex)
    const braceInfo = countBraces(trimmed)

    // Apply dedent for closing braces at the start of the line
    let effectiveDedent = 0
    if (braceInfo.closeBraces > 0 && !startsWithCloseBrace(trimmed)) {
      // Mixed line like `} else {` or `} catch (e) {` - don't dedent
    } else if (braceInfo.closeBraces > 0) {
      effectiveDedent = braceInfo.closeBraces
    }

    const lineIndent = Math.max(0, indent - effectiveDedent)
    const indentedLine = indentStr.repeat(lineIndent) + trimmed
    result.push(indentedLine)

    // Adjust indent for next line
    indent += braceInfo.openBraces - braceInfo.closeBraces
    if (indent < 0) indent = 0
  }

  // Remove trailing blank lines
  while (result.length > 0 && result[result.length - 1] === '') {
    result.pop()
  }

  return result.join('\n')
}

interface BraceInfo {
  openBraces: number
  closeBraces: number
  lastNonWhitespaceChar: string
}

function countBraces(line: string): BraceInfo {
  let openBraces = 0
  let closeBraces = 0
  let inString = false
  let stringChar = ''
  let inLineComment = false
  let inBlockComment = false
  let inRegex = false
  let i = 0

  while (i < line.length) {
    const ch = line[i]
    const next = i + 1 < line.length ? line[i + 1] : ''

    if (inLineComment) {
      break
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false
        i += 2
      } else {
        i++
      }
      continue
    }

    if (inString) {
      if (ch === '\\') {
        i += 2
        continue
      }
      if (ch === stringChar) {
        inString = false
      } else if (ch === '$' && next === '{' && stringChar === '`') {
        // Template literal interpolation start - skip the ${ and stay in template
        i += 2
        continue
      }
      i++
      continue
    }

    if (inRegex) {
      if (ch === '\\') {
        i += 2
        continue
      }
      if (ch === '/') {
        inRegex = false
      }
      i++
      continue
    }

    // Line comment
    if (ch === '/' && next === '/') {
      inLineComment = true
      i += 2
      continue
    }

    // Block comment
    if (ch === '/' && next === '*') {
      inBlockComment = true
      i += 2
      continue
    }

    // String start
    if (ch === "'" || ch === '"' || ch === '`') {
      inString = true
      stringChar = ch
      i++
      continue
    }

    // Regex detection - heuristic: `/` after operators is likely a regex
    if (ch === '/' && canBeRegexStart(line, i)) {
      inRegex = true
      i++
      continue
    }

    // Braces
    if (ch === '{') {
      openBraces++
    } else if (ch === '}') {
      closeBraces++
    }

    i++
  }

  // Find last non-whitespace character for the line
  let lastNonWhitespaceChar = ''
  for (let j = line.length - 1; j >= 0; j--) {
    const c = line[j]
    if (c !== ' ' && c !== '\t') {
      lastNonWhitespaceChar = c
      break
    }
  }

  return { openBraces, closeBraces, lastNonWhitespaceChar }
}

function canBeRegexStart(line: string, index: number): boolean {
  // At the start of a line or after certain operators, `/` is likely a regex
  if (index === 0) return true
  const prev = line[index - 1]
  return '=([{,:;!&|?^~<>%*/+-'.includes(prev)
}

function startsWithCloseBrace(line: string): boolean {
  const trimmed = line.trimStart()
  return trimmed.startsWith('}')
}
