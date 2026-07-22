declare module 'cube-character' {
  import type { Scene, TransformNode } from '@babylonjs/core'

  export interface CharacterConfig {
    hair: string | null
    top: string
    bottom: string
    accessory: string | null
    beard: string | null
    apron: string | null
    item: string | null
    eyes: string | null
    skintone: string
    hairColor: string
    topColor: string
    bottomColor: string
    apronColor: string
  }

  export interface AssetRecord {
    value: string | null
    title: string
    image?: string
  }

  export interface AssetCategory {
    name: string
    title: string
    records: AssetRecord[]
  }

  export interface BotOption {
    headTitle?: string
    headBallEnable?: boolean
    headBallColor?: string
    position?: [number, number, number]
    rotationY?: number
  }

  export interface FactoryOption {
    rotate?: [number, number, number]
    scale?: number
    assetsBaseUrl?: string
    transform?: [number, number, number]
    width?: number
    depth?: number
    height?: number
    boxScale?: [number, number, number]
    previewFace?: boolean
    debug?: boolean
    heldItemEnable?: boolean
  }

  export interface CubeCharacterBot {
    readonly config: CharacterConfig
    readonly scene: Scene
    readonly animationNames: string[]
    readonly meshRoot: TransformNode | null
    animate(name: string): void
    animateSerial(alias: string): number
    animateAlias(alias: 'idle' | 'walk' | 'handup' | 'play' | 'work'): number
    update(config: CharacterConfig): Promise<void>
    snapshotFace(size?: number): Promise<string>
    updateFaceViewport(): void
    setBallColor(color: string): void
    destroy(): void
  }

  export const EYE_OPTIONS: readonly {
    readonly key: string | null
    readonly label: string
    readonly col: number
    readonly row: number
  }[]

  export const CLOTHES_COLORS: { name: string; hex: string }[]

  export function buildRandomConfig(): CharacterConfig
  export function createCubeCharacterFactory(
    scene: Scene,
    option?: FactoryOption
  ): {
    init: () => Promise<void>
    assets: () => AssetCategory[]
    generate: (
      config?: CharacterConfig | null,
      options?: BotOption
    ) => Promise<CubeCharacterBot>
    randomConfig: () => CharacterConfig
    getUrl: (path: string) => string
    resolvedUrls: Record<string, string>
    destroy: () => void
  }
}
