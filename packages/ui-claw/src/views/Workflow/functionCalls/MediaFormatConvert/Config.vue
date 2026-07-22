<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const targetFormat = ref('mp4')
const videoCodec = ref('libx264')
const audioCodec = ref('aac')
const videoBitrate = ref(2000)
const audioBitrate = ref(128)
const lossless = ref(false)

const formatOptions = [
  {
    label: 'MP4 (H.264)',
    format: 'mp4',
    videoCodec: 'libx264',
    audioCodec: 'aac',
  },
  {
    label: 'MP4 (H.265/HEVC)',
    format: 'mp4',
    videoCodec: 'libx265',
    audioCodec: 'aac',
  },
  {
    label: 'WebM (VP9)',
    format: 'webm',
    videoCodec: 'libvpx-vp9',
    audioCodec: 'libopus',
  },
  {
    label: 'MKV (H.264)',
    format: 'mkv',
    videoCodec: 'libx264',
    audioCodec: 'aac',
  },
  {
    label: 'MP3 (音频)',
    format: 'mp3',
    videoCodec: '',
    audioCodec: 'libmp3lame',
  },
  { label: 'AAC (音频)', format: 'aac', videoCodec: '', audioCodec: 'aac' },
  {
    label: 'WAV (音频)',
    format: 'wav',
    videoCodec: '',
    audioCodec: 'pcm_s16le',
  },
  { label: 'FLAC (音频)', format: 'flac', videoCodec: '', audioCodec: 'flac' },
]

watch(
  () => props.properties?.data,
  (d) => {
    targetFormat.value = d?.targetFormat || 'mp4'
    videoCodec.value = d?.videoCodec || 'libx264'
    audioCodec.value = d?.audioCodec || 'aac'
    videoBitrate.value = d?.videoBitrate ?? 2000
    audioBitrate.value = d?.audioBitrate ?? 128
    lossless.value = d?.lossless ?? false
  },
  { immediate: true }
)

function onFormatPresetChange(label: string) {
  const preset = formatOptions.find((f) => f.label === label)
  if (preset) {
    targetFormat.value = preset.format
    if (!lossless.value) {
      videoCodec.value = preset.videoCodec
      audioCodec.value = preset.audioCodec
    }
  }
  sync()
}

function sync() {
  emit('update:properties', {
    data: {
      targetFormat: targetFormat.value,
      videoCodec: videoCodec.value,
      audioCodec: audioCodec.value,
      videoBitrate: videoBitrate.value,
      audioBitrate: audioBitrate.value,
      lossless: lossless.value,
    },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">格式预设</div>
    <a-select
      class="w-full"
      placeholder="选择格式预设"
      @change="onFormatPresetChange"
    >
      <a-select-option
        v-for="opt in formatOptions"
        :key="opt.label"
        :value="opt.label"
        >{{ opt.label }}</a-select-option
      >
    </a-select>

    <div class="text-xs text-gray-500 mt-1">目标格式</div>
    <a-input v-model:value="targetFormat" placeholder="mp4" @change="sync" />

    <div class="text-xs text-gray-500 mt-1">视频编码</div>
    <a-input v-model:value="videoCodec" placeholder="libx264" @change="sync" />

    <div class="text-xs text-gray-500 mt-1">音频编码</div>
    <a-input v-model:value="audioCodec" placeholder="aac" @change="sync" />

    <div class="flex items-center gap-2 mt-1">
      <a-checkbox v-model:checked="lossless" @change="sync"
        >无损编码</a-checkbox
      >
    </div>

    <template v-if="!lossless">
      <div class="text-xs text-gray-500 mt-1">视频比特率 (kbps)</div>
      <a-input-number
        v-model:value="videoBitrate"
        :min="100"
        :max="50000"
        :step="100"
        class="w-full"
        @change="sync"
      />

      <div class="text-xs text-gray-500 mt-1">音频比特率 (kbps)</div>
      <a-input-number
        v-model:value="audioBitrate"
        :min="32"
        :max="320"
        :step="32"
        class="w-full"
        @change="sync"
      />
    </template>
  </div>
</template>
