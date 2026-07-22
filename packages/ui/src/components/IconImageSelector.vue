<template>
  <a-popover
    v-model:open="open"
    trigger="click"
    placement="bottomLeft"
    :arrow="false"
    :overlay-style="{ padding: 0 }"
  >
    <template #content>
      <div class="p-2" style="width: 284px">
        <!-- Tab 切换 -->
        <div class="flex gap-1 mb-2">
          <button
            v-for="t in tabs"
            :key="t.key"
            type="button"
            class="flex-1 px-0 py-1 rounded-lg border-none cursor-pointer text-sm font-medium transition-all duration-150"
            :class="
              tab === t.key
                ? 'bg-primary text-white'
                : 'text-gray-400 dark:text-gray-500 bg-transparent hover:bg-gray-100 dark:hover:bg-gray-700'
            "
            @click="tab = t.key"
          >
            {{ t.label }}
          </button>
        </div>

        <!-- 图标网格 -->
        <div v-if="tab === 'icon'" class="grid grid-cols-8 gap-0.5">
          <a-tooltip
            v-for="item in iconList"
            :key="item.name"
            :title="item.label"
            :mouseenter-delay="0.5"
          >
            <button
              type="button"
              class="flex items-center justify-center w-[28px] h-[28px] rounded-lg border-2 cursor-pointer transition-all duration-100"
              :class="
                currentIcon === item.name
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-transparent text-gray-400 dark:text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'
              "
              @click="handleIconChange(item.name)"
            >
              <component :is="item.component" class="text-[14px]" />
            </button>
          </a-tooltip>
        </div>

        <!-- 颜色面板 -->
        <div
          v-if="tab === 'color'"
          class="flex flex-wrap gap-1.5 justify-center"
        >
          <a-tooltip
            v-for="c in colorList"
            :key="c.key"
            :title="c.key"
            :mouseenter-delay="0.5"
          >
            <button
              type="button"
              class="w-8 h-8 rounded-xl border-[3px] cursor-pointer outline-none transition-transform duration-100"
              :class="
                currentColor === c.key
                  ? 'border-gray-900 dark:border-white'
                  : 'border-transparent'
              "
              :style="{
                background: c.bg,
                transform: currentColor === c.key ? 'scale(1.15)' : 'scale(1)',
              }"
              @click="handleColorChange(c.key)"
            />
          </a-tooltip>
        </div>
      </div>
    </template>

    <!-- 触发按钮：带颜色背景的图标 -->
    <button
      type="button"
      class="flex items-center justify-center shrink-0 border-none cursor-pointer transition-transform duration-150"
      :style="triggerStyle"
      @mouseenter="onHover(true)"
      @mouseleave="onHover(false)"
    >
      <component
        :is="iconComponent"
        v-if="iconComponent"
        style="color: #fff"
        :style="{ fontSize: (size || 40) * 0.48 + 'px' }"
      />
    </button>
  </a-popover>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getIconComponent, ICON_LIST } from './icons/icons'
import { ICON_COLORS, DEFAULT_ICON_COLOR, getIconBg } from './icons/iconColors'
import type { IconConfig } from './icons/iconColors'

const { t } = useI18n()

const props = defineProps<{
  modelValue?: IconConfig | null
  size?: number
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: IconConfig | null): void
}>()

const open = ref(false)
const tab = ref<'icon' | 'color'>('icon')
const hover = ref(false)

const tabs = [
  { key: 'icon' as const, label: t('iconImageSelector.tabIcon') },
  { key: 'color' as const, label: t('iconImageSelector.tabColor') },
]

const defaultValue: IconConfig = { icon: 'Target', color: DEFAULT_ICON_COLOR }

const currentConfig = computed(() => props.modelValue || defaultValue)
const currentIcon = computed(() => currentConfig.value.icon)
const currentColor = computed(() => currentConfig.value.color)

const iconComponent = computed(() => getIconComponent(currentIcon.value))

const iconList = ICON_LIST

const colorList = ICON_COLORS

const triggerStyle = computed(() => {
  const s = props.size ?? 40
  return {
    width: s + 'px',
    height: s + 'px',
    borderRadius: s * 0.28 + 'px',
    background: getIconBg(currentColor.value),
    boxShadow: hover.value
      ? '0 6px 16px -4px rgba(0,0,0,0.3)'
      : '0 4px 12px -4px rgba(0,0,0,0.25)',
    transform: hover.value ? 'scale(1.08)' : 'scale(1)',
  }
})

function onHover(v: boolean) {
  hover.value = v
}

function handleIconChange(iconKey: string) {
  emit('update:modelValue', { ...currentConfig.value, icon: iconKey })
  tab.value = 'color'
}

function handleColorChange(colorKey: string) {
  emit('update:modelValue', { ...currentConfig.value, color: colorKey })
  open.value = false
  tab.value = 'icon'
}
</script>
