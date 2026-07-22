<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const provider = ref('openai')
const baseUrl = ref('')
const apiKey = ref('')
const model = ref('')
const negativePrompt = ref('')
const n = ref(1)
const width = ref(1024)
const height = ref(1024)

const providerOptions = [
  { label: 'OpenAI (DALL-E)', value: 'openai' },
  { label: 'Stable Diffusion', value: 'stablediffusion' },
  { label: 'workflowNode.textToImage.providerCustom', value: 'custom' },
]

const sizePresets = [
  { label: '1024x1024', width: 1024, height: 1024 },
  { label: '1024x1792', width: 1024, height: 1792 },
  { label: '1792x1024', width: 1792, height: 1024 },
  { label: '512x512', width: 512, height: 512 },
  { label: '768x512', width: 768, height: 512 },
  { label: '512x768', width: 512, height: 768 },
  { label: '1024x576', width: 1024, height: 576 },
  { label: '576x1024', width: 576, height: 1024 },
]

watch(
  () => props.properties?.data,
  (d) => {
    if (d) {
      provider.value = d.provider || 'openai'
      baseUrl.value = d.baseUrl || ''
      apiKey.value = d.apiKey || ''
      model.value = d.model || ''
      negativePrompt.value = d.negativePrompt || ''
      n.value = d.n ?? 1
      width.value = d.width ?? 1024
      height.value = d.height ?? 1024
    }
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      provider: provider.value,
      baseUrl: baseUrl.value,
      apiKey: apiKey.value,
      model: model.value,
      negativePrompt: negativePrompt.value,
      n: n.value,
      width: width.value,
      height: height.value,
    },
  })
}

function applyPreset(preset: { label: string; width: number; height: number }) {
  width.value = preset.width
  height.value = preset.height
  sync()
}
</script>

<template>
  <div class="p-2 space-y-3">
    <!-- 供应商 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ $t('workflowNode.textToImage.provider') }}
      </div>
      <a-select v-model:value="provider" class="w-full" @change="sync">
        <a-select-option
          v-for="opt in providerOptions"
          :key="opt.value"
          :value="opt.value"
        >
          {{ $t(opt.label) }}
        </a-select-option>
      </a-select>
    </div>

    <!-- API 地址 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ $t('workflowNode.textToImage.baseUrl') }}
      </div>
      <a-input
        v-model:value="baseUrl"
        :placeholder="
          provider === 'openai'
            ? 'https://api.openai.com/v1/images/generations'
            : provider === 'stablediffusion'
              ? 'http://localhost:7860/sdapi/v1/txt2img'
              : 'https://example.com/api/generate'
        "
        class="font-mono"
        @change="sync"
      />
    </div>

    <!-- API Key -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ $t('workflowNode.textToImage.apiKey') }}
      </div>
      <a-input-password
        v-model:value="apiKey"
        placeholder="sk-..."
        class="font-mono"
        @change="sync"
      />
    </div>

    <!-- 模型 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ $t('workflowNode.textToImage.model') }}
      </div>
      <a-input
        v-model:value="model"
        :placeholder="
          provider === 'openai'
            ? 'dall-e-3'
            : provider === 'stablediffusion'
              ? 'sd3.5-large'
              : 'model-name'
        "
        class="font-mono"
        @change="sync"
      />
    </div>

    <!-- 反向提示词 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ $t('workflowNode.textToImage.negativePrompt') }}
      </div>
      <a-textarea
        v-model:value="negativePrompt"
        :rows="2"
        :placeholder="$t('workflowNode.textToImage.negativePromptPlaceholder')"
        class="font-mono"
        @change="sync"
      />
    </div>

    <!-- 生成数量 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">生成数量</div>
      <a-input-number
        v-model:value="n"
        :min="1"
        :max="4"
        class="w-full"
        @change="sync"
      />
    </div>

    <!-- 图像尺寸 -->
    <div>
      <div class="text-xs text-gray-500 mb-1">图像尺寸</div>
      <div class="flex items-center gap-2">
        <a-input-number
          v-model:value="width"
          :min="64"
          :max="4096"
          :step="64"
          placeholder="宽度"
          class="w-24"
          @change="sync"
        />
        <span class="text-xs text-gray-400">x</span>
        <a-input-number
          v-model:value="height"
          :min="64"
          :max="4096"
          :step="64"
          placeholder="高度"
          class="w-24"
          @change="sync"
        />
      </div>
      <div class="flex gap-1 flex-wrap mt-1">
        <a-button
          v-for="preset in sizePresets"
          :key="preset.label"
          size="small"
          :type="
            width === preset.width && height === preset.height
              ? 'primary'
              : 'default'
          "
          @click="applyPreset(preset)"
        >
          {{ preset.label }}
        </a-button>
      </div>
    </div>
  </div>
</template>
