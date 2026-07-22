<script setup lang="ts">
/**
 * CodeDiffViewer - 代码差异预览组件
 *
 * 对比两个文本内容，以行级 diff 方式展示差异（新增/删除/不变）。
 *
 * @prop before  - 变更前文本
 * @prop after   - 变更后文本
 * @prop language - 语言标识（仅用于标签显示）
 */
import { computed } from 'vue'

const props = defineProps<{
  before: string
  after: string
  language?: string
}>()

interface DiffLine {
  type: 'add' | 'remove' | 'same'
  text: string
  lineNumBefore?: number
  lineNumAfter?: number
}

/**
 * 简易行级 diff 算法：基于 LCS 找出新增/删除的行
 */
function lineDiff(before: string, after: string): DiffLine[] {
  const aLines = before.split('\n')
  const bLines = after.split('\n')
  const aLen = aLines.length
  const bLen = bLines.length

  // 构建 LCS 表
  const dp: number[][] = Array.from({ length: aLen + 1 }, () =>
    new Array(bLen + 1).fill(0)
  )
  for (let i = 1; i <= aLen; i++) {
    for (let j = 1; j <= bLen; j++) {
      if (aLines[i - 1] === bLines[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
      }
    }
  }

  // 回溯构建 diff 结果
  const result: DiffLine[] = []
  let i = aLen
  let j = bLen
  const temp: DiffLine[] = []

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && aLines[i - 1] === bLines[j - 1]) {
      temp.push({ type: 'same', text: aLines[i - 1] })
      i--
      j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      temp.push({ type: 'add', text: bLines[j - 1] })
      j--
    } else {
      temp.push({ type: 'remove', text: aLines[i - 1] })
      i--
    }
  }

  // 反转并计算行号
  let beforeLineNum = 0
  let afterLineNum = 0
  for (let k = temp.length - 1; k >= 0; k--) {
    const line = temp[k]
    if (line.type === 'same') {
      beforeLineNum++
      afterLineNum++
      result.push({
        ...line,
        lineNumBefore: beforeLineNum,
        lineNumAfter: afterLineNum,
      })
    } else if (line.type === 'remove') {
      beforeLineNum++
      result.push({ ...line, lineNumBefore: beforeLineNum })
    } else {
      afterLineNum++
      result.push({ ...line, lineNumAfter: afterLineNum })
    }
  }

  return result
}

const diffLines = computed(() => lineDiff(props.before, props.after))
const hasChanges = computed(() =>
  diffLines.value.some((l) => l.type !== 'same')
)
</script>

<template>
  <div
    class="code-diff-viewer border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden"
  >
    <!-- 标题栏 -->
    <div
      class="flex items-center justify-between px-3 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 font-mono"
    >
      <span v-if="language" class="uppercase">{{ language }}</span>
      <span v-else />
      <span :class="hasChanges ? 'text-amber-500' : 'text-green-500'">
        {{
          hasChanges
            ? '± ' +
              diffLines.filter((l) => l.type !== 'same').length +
              ' changes'
            : 'no changes'
        }}
      </span>
    </div>

    <!-- Diff 内容 -->
    <div class="overflow-auto max-h-[60vh] text-xs leading-5 font-mono">
      <div
        v-for="(line, idx) in diffLines"
        :key="idx"
        class="flex min-h-[20px]"
        :class="{
          'bg-green-50 dark:bg-green-900/20': line.type === 'add',
          'bg-red-50 dark:bg-red-900/20': line.type === 'remove',
        }"
      >
        <!-- 行号区 -->
        <div
          class="flex-none w-16 text-right pr-3 select-none text-gray-400 dark:text-gray-500 border-r border-gray-100 dark:border-gray-800 py-px"
          :class="{
            'text-green-600 dark:text-green-400': line.type === 'add',
            'text-red-600 dark:text-red-400': line.type === 'remove',
          }"
        >
          <span v-if="line.lineNumBefore || line.lineNumAfter">
            <template v-if="line.lineNumBefore">{{
              line.lineNumBefore
            }}</template>
            <template v-else />
            <span class="mx-0.5" />
            <template v-if="line.lineNumAfter">{{
              line.lineNumAfter
            }}</template>
          </span>
        </div>
        <!-- 操作符号 -->
        <div
          class="flex-none w-5 text-center select-none font-bold"
          :class="{
            'text-green-600 dark:text-green-400 bg-green-100/50 dark:bg-green-900/30':
              line.type === 'add',
            'text-red-600 dark:text-red-400 bg-red-100/50 dark:bg-red-900/30':
              line.type === 'remove',
            'text-gray-400': line.type === 'same',
          }"
        >
          {{ line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' ' }}
        </div>
        <!-- 代码内容 -->
        <div
          class="flex-1 pl-2 whitespace-pre-wrap break-all py-px"
          :class="{
            'text-green-800 dark:text-green-300': line.type === 'add',
            'text-red-800 dark:text-red-300': line.type === 'remove',
            'text-gray-700 dark:text-gray-300': line.type === 'same',
          }"
        >
          {{ line.text }}
        </div>
      </div>
    </div>

    <!-- 空状态 -->
    <div
      v-if="diffLines.length === 0"
      class="flex items-center justify-center h-24 text-sm text-gray-400"
    >
      (empty)
    </div>
  </div>
</template>
