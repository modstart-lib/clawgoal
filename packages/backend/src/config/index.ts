import crypto from 'crypto'
import fs from 'fs'
import yaml from 'js-yaml'
import path from 'path'
import { AppConfig } from '../config.js'
import configExampleContent from './config.example.yaml'
import { expandTilde, resolvePath } from './env.js'
import { LocaleKey } from '../locale/index.js'
import { jsonParse } from '../utils/json.js'

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'production'
}

const entry = process.argv[1] ?? ''
export const isSourceRuntime = /[/\\]src[/\\].+\.(ts|tsx|js|mjs|cjs)$/.test(
  entry
)

// Bun runtime may provide NODE_ENV=development implicitly.
// For non-source execution (dist/binary), default to production unless explicitly opted into dev mode.
if (
  !isSourceRuntime &&
  process.env.NODE_ENV === 'development' &&
  process.env.ALLOW_DEV_BINARY !== '1'
) {
  process.env.NODE_ENV = 'production'
}

interface RawConfig {
  port?: number
  database?: { provider?: string }
  auth?: {
    type?: string
    userId?: number
    tenantId?: number
    username?: string
    password?: string
  }
  jwt?: { secret?: string }
  log?: { path?: string }
  /**
   * Base directory for data storage. All relative data sub-paths (logs, uploads, database, etc.)
   * are derived from this path. Defaults to '~/.clawgoal/data'. Supports ~ home-directory alias.
   * Can also be overridden before loading config via the DATA_PATH environment variable.
   */
  dataPath?: string
  /**
   * UTC offset in hours for the cron scheduler and Model time injection.
   * e.g. 8 for UTC+8 (Asia/Shanghai). Defaults to 8.
   */
  timezone?: number
  /**
   * Default system language.
   * Used as the last-resort fallback when no Accept-Language header is present
   * and the user has no personalised language configured.
   * Supported values: 'zh-CN' | 'en-US'
   */
  lang?: string
  /**
   * Default user ID for system-level operations (setup.yaml seeding, API token auth, etc.).
   * Defaults to 1.
   */
  supervisorUserId?: number
  /**
   * Default corp ID for system-level operations. Defaults to 1.
   */
  supervisorTenantId?: number
  /**
   * Optional URL to report system-level errors to via a GET request.
   * When set, uncaught exceptions and unhandled rejections send:
   *   GET <reportUrl>?data=<url-encoded JSON>
   */
  reportUrl?: string
  /**
   * View mode: 'webComponent' for web-component embedded mode, 'client' for Electron client mode, '' for standalone web app.
   * When 'webComponent', API endpoints for security, API tokens, proxy, and upload settings will be disabled.
   */
  viewMode: '' | 'webComponent' | 'client'
  /** When true, logger level is set to debug for all transports. Defaults to false. */
  debug?: boolean
  /** Automatic database backup configuration */
  backup?: {
    /** Enable scheduled backups */
    enable?: boolean
    /** 5-part cron expression, e.g. "0 2 * * *" */
    cron?: string
    /** Days to retain backup snapshots; 0 = keep forever */
    keepDays?: number
  }
}

export function getConfigFilePath(): string {
  return findConfigFile()
}

function randomAlnum(len: number): string {
  return crypto
    .randomBytes(Math.ceil(len / 2))
    .toString('hex')
    .slice(0, len)
}

export function generateRandomPassword(): string {
  return randomAlnum(16)
}

function normalizeConfigTemplateToText(input: unknown): string {
  if (typeof input === 'string') return input
  if (Buffer.isBuffer(input)) return input.toString('utf-8')

  if (input && typeof input === 'object') {
    const maybeModule = input as { default?: unknown }
    if (typeof maybeModule.default === 'string') return maybeModule.default
    if (Buffer.isBuffer(maybeModule.default))
      return maybeModule.default.toString('utf-8')
    return yaml.dump(input, { lineWidth: -1 })
  }

  throw new Error('Embedded config.example.yaml content is invalid')
}

function buildInitialConfigContent(
  username?: string,
  password?: string,
  options?: { dataPath?: string; port?: number },
  existingSecret?: string
): string {
  const templateText = normalizeConfigTemplateToText(configExampleContent)
  const parsed = yaml.load(templateText)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return templateText
  }

  const cfg = parsed as Record<string, unknown>
  const auth =
    cfg.auth && typeof cfg.auth === 'object' && !Array.isArray(cfg.auth)
      ? (cfg.auth as Record<string, unknown>)
      : {}
  const jwt =
    cfg.jwt && typeof cfg.jwt === 'object' && !Array.isArray(cfg.jwt)
      ? (cfg.jwt as Record<string, unknown>)
      : {}

  auth.username = username ?? `user_${randomAlnum(8)}`
  auth.password = password ?? randomAlnum(16)
  cfg.auth = auth

  // Preserve existing jwt.secret to avoid invalidating all tokens on re-setup
  jwt.secret = existingSecret ?? randomAlnum(48)
  cfg.jwt = jwt

  if (options?.port !== undefined) cfg.port = options.port
  if (options?.dataPath) cfg.dataPath = options.dataPath

  return yaml.dump(cfg, { lineWidth: -1 })
}

/**
 * Resolve the data directory with the following priority:
 * 1. DATA_PATH environment variable
 * 2. Walk up from CWD looking for a local data/ directory (monorepo dev support)
 * 3. Default: ~/.clawgoal/data
 */
function resolveDataDir(): string {
  if (process.env.DATA_PATH) {
    const raw = process.env.DATA_PATH
    return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw)
  }
  const localData = path.join(process.cwd(), 'data')
  if (fs.existsSync(localData) && fs.statSync(localData).isDirectory()) {
    return localData
  }
  return expandTilde(`~/.${AppConfig.name}/data`)
}

/**
 * Returns true if the daemon depends on the current working directory to resolve
 * its data path (i.e. uses a local data/ directory in CWD rather than an
 * absolute DATA_PATH or the default ~/.clawgoal/data).
 */
export function isDependOnWorkingDirectory(): boolean {
  if (process.env.DATA_PATH) return false
  const localData = path.join(process.cwd(), 'data')
  return fs.existsSync(localData) && fs.statSync(localData).isDirectory()
}

function findConfigFile(): string {
  const dataDir = resolveDataDir()
  const configPath = path.join(dataDir, 'config.yaml')
  if (fs.existsSync(configPath)) return configPath

  // In binary/production mode, refuse to auto-create — user must run `setup` first.
  if (!isSourceRuntime) {
    throw new Error(
      `配置文件不存在: ${configPath}\n请先运行 '${AppConfig.name} setup' 进行初始化。`
    )
  }

  // Dev/source mode: auto-generate from the embedded config.example.yaml content
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(configPath, buildInitialConfigContent(), 'utf-8')
  console.log(`Auto-generated config file to ${configPath}`)
  return configPath
}

/**
 * Returns true if a config file already exists (same search logic as findConfigFile,
 * but without creating anything).
 */
export function configFileExists(): boolean {
  try {
    return fs.existsSync(path.join(resolveDataDir(), 'config.yaml'))
  } catch {
    return false
  }
}

/**
 * Creates the initial config file with the given credentials.
 * Writes to the standard data directory (or options.dataPath if provided) and returns the config file path.
 */
export function writeInitialConfig(
  username: string,
  password: string,
  options?: { dataPath?: string; port?: number }
): string {
  let dataDir: string
  if (options?.dataPath) {
    const rawPath = expandTilde(options.dataPath)
    dataDir = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(process.cwd(), rawPath)
  } else {
    dataDir = resolveDataDir()
  }
  const configPath = path.join(dataDir, 'config.yaml')

  // Preserve existing jwt.secret so re-running setup doesn't invalidate all tokens
  let existingSecret: string | undefined
  if (fs.existsSync(configPath)) {
    try {
      const existingContent = fs.readFileSync(configPath, 'utf-8')
      const existingParsed = yaml.load(existingContent) as Record<
        string,
        unknown
      >
      const existingJwt = existingParsed?.jwt as
        | Record<string, unknown>
        | undefined
      if (
        existingJwt &&
        typeof existingJwt.secret === 'string' &&
        existingJwt.secret
      ) {
        existingSecret = existingJwt.secret
      }
    } catch {
      // Ignore read errors, proceed with new config
    }
  }

  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(
    configPath,
    buildInitialConfigContent(username, password, options, existingSecret),
    'utf-8'
  )
  return configPath
}

function loadRawConfig(): RawConfig {
  const configPath = findConfigFile()
  const content = fs.readFileSync(configPath, 'utf-8')
  const ext = path.extname(configPath).toLowerCase()
  if (ext === '.yaml' || ext === '.yml') {
    return (yaml.load(content) as RawConfig) ?? {}
  }
  return (jsonParse(content) as RawConfig) ?? {}
}

// ─── Lazy config init ───────────────────────────────────────────────────────
function _buildConfig() {
  const raw = loadRawConfig()

  // Priority: DATA_PATH env var (from Electron/client.json) > config.yaml dataPath > resolveDataDir()
  const envDataPath = process.env.DATA_PATH
  const rawDataPath = raw.dataPath
  const dataPath = envDataPath
    ? path.isAbsolute(envDataPath)
      ? envDataPath
      : path.resolve(process.cwd(), envDataPath)
    : rawDataPath
      ? path.isAbsolute(rawDataPath)
        ? rawDataPath
        : resolvePath(expandTilde(rawDataPath))
      : resolveDataDir()
  const resolveDataSubPath = (subPath: string) => {
    const base = path.isAbsolute(dataPath) ? dataPath : resolvePath(dataPath)
    return path.join(base, subPath)
  }

  // Set the database provider (mysql or sqlite), consumed by the Prisma schema and migrate.ts
  const dbProvider = (raw.database?.provider ?? 'mysql').toLowerCase()

  if (dbProvider !== 'sqlite' && dbProvider !== 'mysql') {
    throw new Error(
      `Unsupported database provider: "${dbProvider}". Use "mysql" or "sqlite".`
    )
  }
  process.env.DATABASE_PROVIDER = dbProvider

  // Set process.env.TZ so all native Date operations use the configured offset.
  // Note: Etc/GMT uses the opposite sign convention (Etc/GMT-8 = UTC+8).
  {
    const tz = raw.timezone ?? 8
    process.env.TZ = `Etc/GMT${tz <= 0 ? '+' + -tz : '-' + tz}`
  }

  return {
    dataPath,
    port: process.env.PORT
      ? parseInt(process.env.PORT, 10)
      : (raw.port ?? 53001),
    env: process.env.NODE_ENV || 'development',
    apiPrefix: '/api',
    logPath: raw.log?.path ?? resolveDataSubPath('logs/'),
    auth: {
      type: raw.auth?.type ?? 'fixed',
      userId: Number(raw.auth?.userId ?? 1),
      tenantId: Number(raw.auth?.tenantId ?? 1),
      username: raw.auth?.username ?? 'user',
      password: raw.auth?.password ?? 'password',
    },
    jwt: {
      secret: raw.jwt?.secret ?? 'default-secret-key',
      expiresIn: '24h',
    },
    /**
     * UTC offset in hours used for cron scheduling and Model time injection.
     * Defaults to 8 (Asia/Shanghai, UTC+8).
     */
    timezone: raw.timezone ?? 8,
    /**
     * Default system language. Last-resort fallback for locale resolution.
     * Priority: Accept-Language header > user param 'UserLang' > this value.
     */
    lang: raw.lang as LocaleKey,
    /**
     * Default user ID for system-level operations: setup.yaml seeding, API token auth,
     * and any place where a userId context is required but none is explicitly provided.
     * Defaults to 1.
     */
    supervisorUserId: Number(raw.supervisorUserId ?? 1),
    /** Default corp ID for system-level operations. Defaults to 1. */
    supervisorTenantId: Number(raw.supervisorTenantId ?? 1),
    /**
     * Optional URL to report system-level errors. When configured, uncaught exceptions
     * and unhandled promise rejections will be sent as GET requests:
     *   GET <reportUrl>?data=<url-encoded JSON payload>
     */
    reportUrl: raw.reportUrl ?? null,
    /** Automatic database backup configuration */
    backup: {
      enable: raw.backup?.enable ?? false,
      cron: raw.backup?.cron ?? '0 2 * * *',
      keepDays: raw.backup?.keepDays ?? 30,
    },
    /**
     * View mode: 'webComponent' (web-component embedded), 'client' (Electron client), '' (standalone web app).
     * Backend endpoints for security, API tokens, proxy, and upload are disabled in 'webComponent' mode.
     */
    viewMode:
      (raw.viewMode as string) ||
      (process.env.IS_CLIENT === '1' ? 'client' : ''),
    /** When true, all debug-level logs are emitted. Defaults to false. */
    debug: raw.debug ?? false,
  }
}

type AppConfig = ReturnType<typeof _buildConfig>
let _appConfig: AppConfig | null = null

function _getConfig(): AppConfig {
  if (!_appConfig) _appConfig = _buildConfig()
  return _appConfig
}

export function reloadConfig() {
  _appConfig = null
}

export const config = new Proxy({} as AppConfig, {
  get(_, key: string | symbol) {
    return _getConfig()[key as keyof AppConfig]
  },
})
