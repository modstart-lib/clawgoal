<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const commands = ref<string[]>([''])
const outputExt = ref('mp4')

const commandsPresets = [
  {
    title: '提取音频',
    commands: ['-i {input1} -q:a 0 -map a {output1}'],
    outputExt: 'mp3',
  },
  {
    title: '裁剪视频',
    commands: ['-i {input1} -ss 00:00:10 -to 00:00:20 -c copy {output1}'],
    outputExt: 'mp4',
  },
]

watch(
  () => props.properties?.data,
  (d) => {
    commands.value =
      Array.isArray(d?.commands) && d.commands.length > 0
        ? [...d.commands]
        : ['']
    outputExt.value = d?.outputExt || 'mp4'
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: { commands: [...commands.value], outputExt: outputExt.value },
  })
}

function applyPreset(preset: (typeof commandsPresets)[0]) {
  commands.value = [...preset.commands]
  outputExt.value = preset.outputExt
  sync()
}

function removeCommand(index: number) {
  commands.value.splice(index, 1)
  sync()
}

function insertCommand(index: number) {
  commands.value.splice(index + 1, 0, '')
  sync()
}

function addCommand() {
  commands.value.push('')
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">输出格式扩展名</div>
    <a-input
      v-model:value="outputExt"
      placeholder="mp4"
      class="w-24"
      @change="sync"
    />

    <div class="text-xs text-gray-500 mt-2">命令模板</div>
    <div class="flex flex-wrap items-center gap-1">
      <a-tag>ffmpeg</a-tag>
      <template v-for="(_cmd, index) in commands" :key="index">
        <a-input
          v-model:value="commands[index]"
          class="w-28"
          size="small"
          @change="sync"
        />
        <a-button size="small" @click="removeCommand(index)">-</a-button>
        <a-button size="small" @click="insertCommand(index)">+</a-button>
      </template>
      <a-button size="small" @click="addCommand()">添加参数</a-button>
    </div>

    <div class="text-xs text-gray-500 mt-2">预设</div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in commandsPresets"
        :key="preset.title"
        size="small"
        @click="applyPreset(preset)"
        >{{ preset.title }}</a-button
      >
    </div>
  </div>
</template>
