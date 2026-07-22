/**
 * 通用 setting 表工具函数与核心业务配置读写
 */
import fs from 'fs'
import path from 'path'
import { getConfigFilePath } from '../config/index.js'
import { settingDb } from '../storage/store/base.js'
import { jsonParse, jsonStringify } from './json.js'
import { expandTilde, resolvePath } from '../config/env.js'

export interface ModelProviderModel {
  name: string
  temperature?: number
  maxTokens?: number
  contextWindow?: number
}

export interface ModelProviderRawConfig {
  name: string
  provider?: string
  format?: string
  apiBase?: string
  apiKey?: string
  isDefault?: boolean
  proxyName?: string
  models?: ModelProviderModel[]
}

export interface ModelProviderConfig {
  name: string
  provider: string
  format: string
  apiBase: string
  apiKey: string
  isDefault?: boolean
  proxyName?: string
  models: ModelProviderModel[]
}

export interface LLMRawSingleConfig {
  name?: string
}

export interface ModelConfig {
  type: string
  apiBase: string
  apiKey: string
  model: string
  name: string
  nameRef: string
  maxTokens?: number
  contextWindow?: number
  temperature?: number
}

export interface UploadSetting {
  type: string
  url: string
  limitExt: string
  limitSize: number
  local: { path: string }
  aliyunOss: {
    accessKeyId: string
    accessKeySecret: string
    bucket: string
    region: string
    endpoint: string
  }
  tencentCos: {
    secretId: string
    secretKey: string
    bucket: string
    region: string
  }
  qiniu: {
    accessKey: string
    secretKey: string
    bucket: string
    region: string
  }
  awsS3: {
    accessKeyId: string
    secretAccessKey: string
    bucket: string
    region: string
    endpoint: string
  }
  azureBlob: {
    accountName: string
    accountKey: string
    containerName: string
    endpoint: string
  }
  modstart: {
    baseUrl: string
    apiMemberSecret: string
  }
}

export interface EmbeddingModelSetting {
  type?: 'openai' | 'default'
  apiKey?: string
  apiBase?: string
  model?: string
}

export interface RuntimeConfig {
  path: string
  version: string
}

export interface RuntimeRawConfig {
  path?: string
  version?: string
}

export interface ProxyConfig {
  name: string
  type: 'http' | 'socks5'
  host: string
  port: string
  username?: string
  password?: string
}

export function buildProxyUrl(proxy: ProxyConfig): string | undefined {
  if (!proxy.host || !proxy.port) return undefined
  const proto = proxy.type === 'socks5' ? 'socks5' : 'http'
  const auth =
    proxy.username && proxy.password
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password)}@`
      : proxy.username
        ? `${encodeURIComponent(proxy.username)}@`
        : ''
  return `${proto}://${auth}${proxy.host}:${proxy.port}`
}

export interface AgentSetting {
  taskPath?: string
  maxConcurrent?: number
}

const SETTING = {
  systemUrl: 'system.url',
  upload: 'upload',
  proxy: 'proxy',
  runtime: 'runtime',
  modelProviders: 'modelProviders',
  embeddingModel: 'embeddingModel',
  model: 'model',
  agent: 'agent',
  env: 'env',
}

const defaultUpload: UploadSetting = {
  type: 'local',
  url: 'http://localhost:53001/uploads/',
  limitExt: 'jpg,png,gif,svg,doc,docx,xls,xlsx',
  limitSize: 1024000,
  local: { path: '' },
  aliyunOss: {
    accessKeyId: '',
    accessKeySecret: '',
    bucket: '',
    region: 'oss-cn-hangzhou',
    endpoint: '',
  },
  tencentCos: {
    secretId: '',
    secretKey: '',
    bucket: '',
    region: 'ap-guangzhou',
  },
  qiniu: {
    accessKey: '',
    secretKey: '',
    bucket: '',
    region: 'z0',
  },
  awsS3: {
    accessKeyId: '',
    secretAccessKey: '',
    bucket: '',
    region: 'us-east-1',
    endpoint: '',
  },
  azureBlob: {
    accountName: '',
    accountKey: '',
    containerName: '',
    endpoint: '',
  },
  modstart: {
    baseUrl: '',
    apiMemberSecret: '',
  },
}

const cache = {
  systemUrl: '',
  upload: { ...defaultUpload },
  proxy: [] as ProxyConfig[],
  runtime: {} as Record<string, RuntimeConfig>,
  modelProviders: [] as ModelProviderConfig[],
  embeddingModel: { type: 'default' } as EmbeddingModelSetting,
  model: {} as Record<string, ModelConfig[]>,
  modelRaw: {} as Record<string, LLMRawSingleConfig[]>,
  agent: { maxConcurrent: 3 } as AgentSetting,
  shellEnv: {} as Record<string, string>,
}

function dataSubPath(subPath: string): string {
  const configPath = getConfigFilePath()
  return path.join(path.dirname(configPath), subPath)
}

function pickNonEmptyString(
  value: string | undefined,
  fallback: string
): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function mergeUpload(raw: Partial<UploadSetting> | null): UploadSetting {
  const upload = raw ?? {}
  return {
    ...defaultUpload,
    ...upload,
    local: {
      path: pickNonEmptyString(upload.local?.path, dataSubPath('uploads/')),
    },
    aliyunOss: { ...defaultUpload.aliyunOss, ...upload.aliyunOss },
    tencentCos: { ...defaultUpload.tencentCos, ...upload.tencentCos },
    qiniu: { ...defaultUpload.qiniu, ...upload.qiniu },
    awsS3: { ...defaultUpload.awsS3, ...upload.awsS3 },
    azureBlob: { ...defaultUpload.azureBlob, ...upload.azureBlob },
    modstart: { ...defaultUpload.modstart, ...upload.modstart },
  }
}

function expandEnvVars(raw: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    result[key] = value.replace(
      /\$\{([^}]+)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
      (_m, braced, bare) => process.env[braced ?? bare] ?? ''
    )
  }
  return result
}

async function readJsonSetting<T>(name: string, fallback: T): Promise<T> {
  const row = await settingDb.getSetting(name)
  if (!row || row.value === '') return fallback
  return jsonParse(row.value, fallback, name) as T
}

async function writeJsonSetting(name: string, value: unknown): Promise<void> {
  await settingDb.upsertSetting(name, jsonStringify(value))
  await refreshCoreSettingCache()
}

export async function getSetting(
  name: string,
  defaultValue: string = ''
): Promise<string> {
  const row = await settingDb.getSetting(name)
  return row?.value ?? defaultValue
}

export async function setSetting(name: string, value: string): Promise<void> {
  await settingDb.upsertSetting(name, value)
}

export async function getMultiSettings(
  names: string[]
): Promise<Record<string, string>> {
  const rows = await settingDb.getManySettings(names)
  return Object.fromEntries(rows.map((r) => [r.name, r.value]))
}

export async function setMultiSettings(
  settings: Record<string, string>
): Promise<void> {
  await Promise.all(
    Object.entries(settings).map(([name, value]) =>
      settingDb.upsertSetting(name, value)
    )
  )
}

export function normalizeProviderType(raw?: string, format?: string): string {
  const val = raw ?? format ?? 'openai'
  if (
    val === 'openai' ||
    val === 'custom' ||
    val === 'gemini' ||
    val === 'claude'
  ) {
    return val
  }
  if (val === 'anthropic') return 'claude'
  if (val === 'google') return 'gemini'
  if (
    val === 'deepseek' ||
    val === 'qwen' ||
    val === 'alibaba' ||
    val === 'moonshot' ||
    val === 'kimi' ||
    val === 'zhipu' ||
    val === 'glm' ||
    val === 'openrouter'
  ) {
    return 'openai'
  }
  return 'custom'
}

export function parseModelProviders(
  raw: ModelProviderRawConfig[] | undefined
): ModelProviderConfig[] {
  const namedApiBases: Record<string, string> = {
    deepseek: 'https://api.deepseek.com/v1',
    qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    alibaba: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    moonshot: 'https://api.moonshot.cn/v1',
    kimi: 'https://api.moonshot.cn/v1',
    zhipu: 'https://open.bigmodel.cn/api/paas/v4',
    glm: 'https://open.bigmodel.cn/api/paas/v4',
    openrouter: 'https://openrouter.ai/api/v1',
  }
  if (!raw || !Array.isArray(raw)) return []
  return raw.map((p) => {
    if (p.name === 'default') {
      throw new Error(
        'modelProviders: name "default" is reserved and cannot be used as a provider name'
      )
    }
    const rawProvider = p.provider ?? ''
    const providerType = normalizeProviderType(rawProvider, p.format)
    const defaultApiBase =
      namedApiBases[rawProvider] ??
      (providerType === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta'
        : providerType === 'claude'
          ? 'https://api.anthropic.com'
          : 'https://api.openai.com/v1')
    return {
      name: p.name,
      provider: providerType,
      format: p.format ?? (providerType === 'custom' ? 'openai' : providerType),
      apiBase: p.apiBase ?? defaultApiBase,
      apiKey: p.apiKey ?? '',
      isDefault: p.isDefault ?? false,
      proxyName: p.proxyName,
      models: p.models ?? [],
    }
  })
}

function parseModelConfigList(
  raw: LLMRawSingleConfig[] | undefined,
  providers: ModelProviderConfig[]
): ModelConfig[] {
  if (!raw || !Array.isArray(raw)) {
    if (!providers.length) return []
    const p = providers[0]
    const fallbackEntry = p.models[0]
    const fallbackModel = fallbackEntry?.name || ''
    if (!fallbackModel) return []
    return [
      {
        type: p.provider,
        apiBase: p.apiBase,
        apiKey: p.apiKey,
        model: fallbackModel,
        name: p.name,
        nameRef: `${p.name}|${fallbackModel}`,
        ...(fallbackEntry?.maxTokens
          ? { maxTokens: fallbackEntry.maxTokens }
          : {}),
        ...(fallbackEntry?.temperature !== undefined
          ? { temperature: fallbackEntry.temperature }
          : {}),
      },
    ]
  }
  return raw
    .map((item) => item.name)
    .filter((name): name is string => !!name)
    .map((name) => {
      const normalized = name === 'default' ? 'default|default' : name
      const [providerName, modelName] = normalized.split('|')
      if (!providerName || !modelName) return null
      if (providerName === 'builtin') return null
      const provider =
        providerName === 'default'
          ? (providers.find((p) => p.isDefault) ?? providers[0])
          : providers.find((p) => p.name === providerName)
      if (!provider) return null
      const modelEntry =
        modelName === 'default'
          ? provider.models[0]
          : (provider.models.find((m) => m.name === modelName) ??
            provider.models[0])
      if (!modelEntry) return null
      return {
        type: provider.provider,
        apiBase: provider.apiBase,
        apiKey: provider.apiKey,
        model: modelEntry.name,
        name: provider.name,
        nameRef: name,
        ...(modelEntry.maxTokens ? { maxTokens: modelEntry.maxTokens } : {}),
        ...(modelEntry.contextWindow
          ? { contextWindow: modelEntry.contextWindow }
          : {}),
        ...(modelEntry.temperature !== undefined
          ? { temperature: modelEntry.temperature }
          : {}),
      }
    })
    .filter((item): item is ModelConfig => item !== null)
}

export async function refreshCoreSettingCache(): Promise<void> {
  cache.systemUrl = await getSetting(SETTING.systemUrl, '')
  cache.upload = mergeUpload(
    await readJsonSetting<Partial<UploadSetting> | null>(SETTING.upload, null)
  )
  cache.proxy = (
    await readJsonSetting<Array<Partial<ProxyConfig>>>(SETTING.proxy, [])
  ).map((p) => ({
    name: p.name ?? '',
    type: (p.type ?? 'http') as 'http' | 'socks5',
    host: p.host ?? '',
    port: p.port ?? '',
    ...(p.username ? { username: p.username } : {}),
    ...(p.password ? { password: p.password } : {}),
  }))
  cache.runtime = Object.fromEntries(
    Object.entries(
      await readJsonSetting<Record<string, RuntimeRawConfig>>(
        SETTING.runtime,
        {}
      )
    ).map(([key, r]) => [key, { path: r.path ?? '', version: r.version ?? '' }])
  )
  cache.modelProviders = parseModelProviders(
    await readJsonSetting<ModelProviderRawConfig[]>(SETTING.modelProviders, [])
  )
  cache.embeddingModel = await readJsonSetting<EmbeddingModelSetting>(
    SETTING.embeddingModel,
    { type: 'default' }
  )
  cache.modelRaw = await readJsonSetting<Record<string, LLMRawSingleConfig[]>>(
    SETTING.model,
    {}
  )
  cache.model = Object.fromEntries(
    Object.entries(cache.modelRaw).map(([key, value]) => [
      key,
      parseModelConfigList(value, cache.modelProviders),
    ])
  )
  cache.agent = await readJsonSetting<AgentSetting>(SETTING.agent, {
    maxConcurrent: 3,
  })
  cache.shellEnv = expandEnvVars(
    await readJsonSetting<Record<string, string>>(SETTING.env, {})
  )
}

export function getCurrentSystemUrlSetting(): string {
  return cache.systemUrl
}

export async function getSystemUrlSetting(): Promise<string> {
  cache.systemUrl = await getSetting(SETTING.systemUrl, '')
  return cache.systemUrl
}

export async function setSystemUrlSetting(url: string): Promise<void> {
  await settingDb.upsertSetting(SETTING.systemUrl, url)
  cache.systemUrl = url
}

export function getCurrentUploadSetting(): UploadSetting {
  return cache.upload
}

export async function getUploadSetting(): Promise<UploadSetting> {
  cache.upload = mergeUpload(
    await readJsonSetting<Partial<UploadSetting> | null>(SETTING.upload, null)
  )
  return cache.upload
}

export async function setUploadSetting(
  upload: Partial<UploadSetting>
): Promise<void> {
  await writeJsonSetting(SETTING.upload, upload)
}

export function getCurrentProxySetting(): ProxyConfig[] {
  return cache.proxy
}

export async function getProxySetting(): Promise<ProxyConfig[]> {
  await refreshCoreSettingCache()
  return cache.proxy
}

export async function setProxySetting(proxy: ProxyConfig[]): Promise<void> {
  await writeJsonSetting(SETTING.proxy, proxy)
}

export function getCurrentRuntimeSetting(): Record<string, RuntimeConfig> {
  return cache.runtime
}

export async function getRuntimeSetting(): Promise<
  Record<string, RuntimeConfig>
> {
  await refreshCoreSettingCache()
  return cache.runtime
}

export async function setRuntimeSetting(
  runtime: Record<string, RuntimeRawConfig>
): Promise<void> {
  await writeJsonSetting(SETTING.runtime, runtime)
}

export function getCurrentModelProvidersSetting(): ModelProviderConfig[] {
  return cache.modelProviders
}

export async function getModelProvidersSetting(): Promise<
  ModelProviderConfig[]
> {
  await refreshCoreSettingCache()
  return cache.modelProviders
}

export async function setModelProvidersSetting(
  modelProviders: ModelProviderRawConfig[]
): Promise<void> {
  await writeJsonSetting(SETTING.modelProviders, modelProviders)
}

export function getCurrentEmbeddingModelSetting(): EmbeddingModelSetting {
  return cache.embeddingModel
}

export async function getEmbeddingModelSetting(): Promise<EmbeddingModelSetting> {
  await refreshCoreSettingCache()
  return cache.embeddingModel
}

export async function setEmbeddingModelSetting(
  embeddingModel: EmbeddingModelSetting
): Promise<void> {
  await writeJsonSetting(SETTING.embeddingModel, embeddingModel)
}

export function getCurrentModelSetting(): Record<string, ModelConfig[]> {
  return cache.model
}

export async function getModelSetting(): Promise<
  Record<string, LLMRawSingleConfig[]>
> {
  return readJsonSetting<Record<string, LLMRawSingleConfig[]>>(
    SETTING.model,
    {}
  )
}

export async function setModelSetting(
  model: Record<string, LLMRawSingleConfig[]>
): Promise<void> {
  await writeJsonSetting(SETTING.model, model)
}

export function getCurrentAgentSetting(): Required<AgentSetting> {
  return {
    taskPath: cache.agent.taskPath ?? dataSubPath('agentTasks/'),
    maxConcurrent: cache.agent.maxConcurrent ?? 3,
  }
}

export async function setAgentSetting(agent: AgentSetting): Promise<void> {
  await writeJsonSetting(SETTING.agent, agent)
}

export function getCurrentShellEnvSetting(): Record<string, string> {
  return cache.shellEnv
}

export async function getModelConfigList(
  userId: number,
  tenantId: number,
  name: string
): Promise<ModelConfig[]> {
  await refreshCoreSettingCache()

  let allProviders = cache.modelProviders

  if (name && name.includes('|')) {
    const [providerName, modelName] = name.split('|')
    const provider = allProviders.find((p) => p.name === providerName)
    if (!provider) return []
    const resolvedModel =
      provider.name === 'builtin'
        ? modelName
        : (
            provider.models.find((m) => m.name === modelName) ??
            provider.models[0]
          )?.name
    if (!resolvedModel) return []
    const modelEntry = provider.models.find((m) => m.name === resolvedModel)
    return [
      {
        type: provider.provider,
        apiBase: provider.apiBase,
        apiKey: provider.apiKey,
        model: resolvedModel,
        name: provider.name,
        nameRef: name,
        ...(modelEntry?.maxTokens ? { maxTokens: modelEntry.maxTokens } : {}),
        ...(modelEntry?.contextWindow
          ? { contextWindow: modelEntry.contextWindow }
          : {}),
        ...(modelEntry?.temperature !== undefined
          ? { temperature: modelEntry.temperature }
          : {}),
      },
    ]
  }

  const staticList = cache.model[name] || cache.model.default || []
  if (staticList.length > 0) return staticList

  if (name === 'default') {
    const firstProvider = allProviders.find((p) => p.models.length > 0)
    if (firstProvider?.models[0]) {
      const modelEntry = firstProvider.models[0]
      return [
        {
          type: firstProvider.provider,
          apiBase: firstProvider.apiBase,
          apiKey: firstProvider.apiKey,
          model: modelEntry.name,
          name: firstProvider.name,
          nameRef: `${firstProvider.name}|${modelEntry.name}`,
        },
      ]
    }
  }

  return []
}

function parseEnvLine(line: string): [string, string] | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  const idx = trimmed.indexOf('=')
  if (idx <= 0) return null
  const key = trimmed.slice(0, idx).trim()
  let value = trimmed.slice(idx + 1).trim()
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1)
  }
  return [key, value]
}

function boolValue(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined
  return value === '1' || value.toLowerCase() === 'true'
}

function numberValue(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

async function seedJsonIfMissing(name: string, value: unknown): Promise<void> {
  const row = await settingDb.getSetting(name)
  if (!row) await settingDb.upsertSetting(name, jsonStringify(value))
}

async function seedStringIfMissing(name: string, value: string): Promise<void> {
  const row = await settingDb.getSetting(name)
  if (!row) await settingDb.upsertSetting(name, value)
}

export async function seedSettingsFromEnvFile(): Promise<void> {
  if (process.env.SEED_DATA_INIT !== '1') return
  const envPath = getConfigFilePath().replace(/config\.ya?ml$/, '.env')
  if (!fs.existsSync(envPath)) return
  const env = Object.fromEntries(
    fs
      .readFileSync(envPath, 'utf-8')
      .split(/\r?\n/)
      .map(parseEnvLine)
      .filter((item): item is [string, string] => item !== null)
  )

  if (env.SETTING_SYSTEM_URL !== undefined) {
    await seedStringIfMissing(SETTING.systemUrl, env.SETTING_SYSTEM_URL)
  }

  await seedJsonIfMissing(SETTING.upload, {
    type: env.SETTING_UPLOAD_TYPE ?? 'local',
    url: env.SETTING_UPLOAD_URL ?? defaultUpload.url,
    limitExt: env.SETTING_UPLOAD_LIMIT_EXT ?? defaultUpload.limitExt,
    limitSize:
      numberValue(env.SETTING_UPLOAD_LIMIT_SIZE) ?? defaultUpload.limitSize,
  })

  if (env.SETTING_PROXY_DEFAULT_NAME) {
    await seedJsonIfMissing(SETTING.proxy, [
      {
        name: env.SETTING_PROXY_DEFAULT_NAME,
        type: env.SETTING_PROXY_DEFAULT_TYPE ?? 'http',
        host: env.SETTING_PROXY_DEFAULT_HOST ?? '',
        port: env.SETTING_PROXY_DEFAULT_PORT ?? '',
      },
    ])
  }

  await seedJsonIfMissing(SETTING.runtime, {
    python: {
      path: env.SETTING_RUNTIME_PYTHON_PATH ?? '/usr/bin/python3',
    },
  })

  if (env.SETTING_MODEL_PROVIDER_DEFAULT_NAME) {
    await seedJsonIfMissing(SETTING.modelProviders, [
      {
        name: env.SETTING_MODEL_PROVIDER_DEFAULT_NAME,
        provider: env.SETTING_MODEL_PROVIDER_DEFAULT_PROVIDER ?? 'custom',
        format: env.SETTING_MODEL_PROVIDER_DEFAULT_FORMAT ?? 'openai',
        apiBase: env.SETTING_MODEL_PROVIDER_DEFAULT_API_BASE ?? '',
        apiKey: env.SETTING_MODEL_PROVIDER_DEFAULT_API_KEY ?? '',
        isDefault:
          boolValue(env.SETTING_MODEL_PROVIDER_DEFAULT_IS_DEFAULT) ?? true,
        models: [
          {
            name: env.SETTING_MODEL_PROVIDER_DEFAULT_MODEL ?? 'default',
          },
        ],
      },
    ])
  }

  await seedJsonIfMissing(SETTING.embeddingModel, {
    type: env.SETTING_EMBEDDING_MODEL_TYPE ?? 'default',
  })
  await seedJsonIfMissing(SETTING.model, {
    default: [{ name: env.SETTING_MODEL_DEFAULT_NAME ?? 'default' }],
    router: [{ name: env.SETTING_MODEL_ROUTER_NAME ?? 'default' }],
    claw: [{ name: env.SETTING_MODEL_CLAW_NAME ?? 'default' }],
    vision: [
      {
        name:
          env.SETTING_MODEL_VISION_NAME ??
          `${env.SETTING_MODEL_PROVIDER_DEFAULT_NAME ?? 'default'}|default`,
      },
    ],
  })
  await seedJsonIfMissing(SETTING.agent, {
    maxConcurrent: numberValue(env.SETTING_AGENT_MAX_CONCURRENT) ?? 3,
  })
  await refreshCoreSettingCache()
}

export function expandSettingPath(raw: string): string {
  const expanded = expandTilde(raw)
  return path.isAbsolute(expanded) ? expanded : resolvePath(expanded)
}
