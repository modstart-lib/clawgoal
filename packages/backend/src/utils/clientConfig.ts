/**
 * Client config file (~/.clawgoal/client.json) read/write utilities.
 * Central store for dataPath, UUID, backendPid, and other client-wide state.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeJsonParse } from './json.js'

export interface ClientConfig {
  dataPath?: string
  uuid?: string
  backendPid?: number
}

function getClientConfigPath(): string {
  return path.join(os.homedir(), '.clawgoal', 'client.json')
}

function getFallbackConfigPath(): string {
  return path.join(os.tmpdir(), '.clawgoal', 'client.json')
}

export function loadClientConfig(): ClientConfig | null {
  // Try primary path (~/.clawgoal/client.json)
  const p = getClientConfigPath()
  try {
    const data = fs.readFileSync(p, 'utf-8')
    return safeJsonParse(data, null, 'clientConfig')
  } catch {
    // Fallback: try temp directory (used when home dir is not writable)
    try {
      const fallbackP = getFallbackConfigPath()
      const data = fs.readFileSync(fallbackP, 'utf-8')
      return safeJsonParse(data, null, 'clientConfig')
    } catch {
      return null
    }
  }
}

export function saveClientConfig(cfg: ClientConfig): void {
  const p = getClientConfigPath()
  const dir = path.dirname(p)
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch (err: any) {
    // EACCES: home dir not writable (e.g., container with restricted permissions).
    // Fall back to system temp directory.
    if (err.code === 'EACCES') {
      const fallbackP = getFallbackConfigPath()
      fs.mkdirSync(path.dirname(fallbackP), { recursive: true })
      fs.writeFileSync(fallbackP, JSON.stringify(cfg, null, 2), 'utf-8')
      return
    }
    throw err
  }
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2), 'utf-8')
}

/** Merge partial fields into existing config. */
export function updateClientConfig(partial: Partial<ClientConfig>): void {
  const existing = loadClientConfig() || {}
  saveClientConfig({ ...existing, ...partial })
}
