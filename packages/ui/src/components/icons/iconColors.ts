/**
 * 图标背景渐变色盘
 * 与 agent-team 的 ICON_COLORS 保持一致
 */

export interface IconConfig {
  icon: string
  color: string
}

export interface IconColorItem {
  key: string
  bg: string
  text: string
}

export const ICON_COLORS: IconColorItem[] = [
  {
    key: 'blue',
    bg: 'linear-gradient(135deg, #2c4bff 0%, #7a93ff 100%)',
    text: '#fff',
  },
  {
    key: 'indigo',
    bg: 'linear-gradient(135deg, #4338ca 0%, #6366f1 100%)',
    text: '#fff',
  },
  {
    key: 'purple',
    bg: 'linear-gradient(135deg, #7c3aed 0%, #a78bfa 100%)',
    text: '#fff',
  },
  {
    key: 'fuchsia',
    bg: 'linear-gradient(135deg, #a21caf 0%, #e879f9 100%)',
    text: '#fff',
  },
  {
    key: 'pink',
    bg: 'linear-gradient(135deg, #db2777 0%, #f472b6 100%)',
    text: '#fff',
  },
  {
    key: 'rose',
    bg: 'linear-gradient(135deg, #be123c 0%, #fb7185 100%)',
    text: '#fff',
  },
  {
    key: 'red',
    bg: 'linear-gradient(135deg, #dc2626 0%, #f87171 100%)',
    text: '#fff',
  },
  {
    key: 'orange',
    bg: 'linear-gradient(135deg, #ea580c 0%, #fb923c 100%)',
    text: '#fff',
  },
  {
    key: 'amber',
    bg: 'linear-gradient(135deg, #b45309 0%, #f59e0b 100%)',
    text: '#fff',
  },
  {
    key: 'yellow',
    bg: 'linear-gradient(135deg, #ca8a04 0%, #fbbf24 100%)',
    text: '#fff',
  },
  {
    key: 'lime',
    bg: 'linear-gradient(135deg, #65a30d 0%, #a3e635 100%)',
    text: '#fff',
  },
  {
    key: 'green',
    bg: 'linear-gradient(135deg, #16a34a 0%, #4ade80 100%)',
    text: '#fff',
  },
  {
    key: 'emerald',
    bg: 'linear-gradient(135deg, #047857 0%, #34d399 100%)',
    text: '#fff',
  },
  {
    key: 'teal',
    bg: 'linear-gradient(135deg, #0d9488 0%, #2dd4bf 100%)',
    text: '#fff',
  },
  {
    key: 'cyan',
    bg: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
    text: '#fff',
  },
  {
    key: 'sky',
    bg: 'linear-gradient(135deg, #0369a1 0%, #7dd3fc 100%)',
    text: '#fff',
  },
  {
    key: 'slate',
    bg: 'linear-gradient(135deg, #475569 0%, #94a3b8 100%)',
    text: '#fff',
  },
  {
    key: 'stone',
    bg: 'linear-gradient(135deg, #44403c 0%, #a8a29e 100%)',
    text: '#fff',
  },
]

export const DEFAULT_ICON_COLOR = 'blue'

export function getIconBg(colorKey: string): string {
  return ICON_COLORS.find((c) => c.key === colorKey)?.bg ?? ICON_COLORS[0].bg
}
