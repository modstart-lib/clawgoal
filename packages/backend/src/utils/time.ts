/**
 * 时区工具函数
 * 所有时间均基于 config.yaml 中 timezone 字段（UTC 偏移小时数）计算，
 * 与系统本地时区解耦，确保在任意宿主环境下行为一致。
 */

import { config } from '../config'

/**
 * 返回 config.timezone 对应的时区标签，如 "UTC+8" / "UTC-5"
 */
export function getTimezoneLabel(): string {
  const tz = config.timezone
  return tz >= 0 ? `UTC+${tz}` : `UTC${tz}`
}

/**
 * 将任意 Date 对象转换为 config.timezone 所指定的本地时间 Date。
 * 返回的 Date 仍是 JS Date，但其 UTC 字段值对应配置时区的本地时间，
 * 请使用 getUTCFullYear() / getUTCHours() 等 UTC 系列方法读取。
 */
export function toConfigLocalTime(date: Date = new Date()): Date {
  const offsetMs = config.timezone * 60 * 60 * 1000
  return new Date(date.getTime() + offsetMs)
}

/**
 * 返回当前时间在 config.timezone 时区下的格式化字符串。
 * 格式：YYYY-MM-DD HH:mm:ss (UTC±N)
 */
export function getLocalTimeStr(date: Date = new Date()): string {
  const local = toConfigLocalTime(date)
  const pad = (n: number) => String(n).padStart(2, '0')
  const dateStr = [
    local.getUTCFullYear(),
    pad(local.getUTCMonth() + 1),
    pad(local.getUTCDate()),
  ].join('-')
  const timeStr = [
    pad(local.getUTCHours()),
    pad(local.getUTCMinutes()),
    pad(local.getUTCSeconds()),
  ].join(':')
  return `${dateStr} ${timeStr} (${getTimezoneLabel()})`
}

/**
 * 返回当前日期在 config.timezone 时区下的字符串，格式 YYYY-MM-DD。
 */
export function today(date: Date = new Date()): string {
  const local = toConfigLocalTime(date)
  const y = local.getUTCFullYear()
  const m = String(local.getUTCMonth() + 1).padStart(2, '0')
  const d = String(local.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * 简单日期格式化
 * 支持: YYYY MM DD HH mm ss
 */
export function format(date: Date, pattern: string): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return pattern
    .replace('YYYY', String(date.getFullYear()))
    .replace('MM', pad(date.getMonth() + 1))
    .replace('DD', pad(date.getDate()))
    .replace('HH', pad(date.getHours()))
    .replace('mm', pad(date.getMinutes()))
    .replace('ss', pad(date.getSeconds()))
}

/**
 * 从 process.env.TZ（Etc/GMT 格式）解析 UTC 偏移小时数。
 * Etc/GMT 使用反符号：Etc/GMT-8 = UTC+8。
 * 无法解析时返回默认值 8。
 */
function parseTzOffset(): number {
  const envTz = process.env.TZ || ''
  const m = envTz.match(/^Etc\/GMT([+-])(\d+)$/)
  if (m) {
    // Etc/GMT-8 → +8 (UTC+8)
    return m[1] === '-' ? parseInt(m[2], 10) : -parseInt(m[2], 10)
  }
  return 8
}

/**
 * Pino timestamp 函数：输出配置时区的 ISO 时间（含时区偏移）。
 * 替代 pino.stdTimeFunctions.isoTime（始终输出 UTC），
 * 确保日志文件中的时间戳与用户配置时区一致。
 *
 * 不依赖 `config` 导入（避免模块初始化时循环依赖），
 * 而是直接读取 process.env.TZ（由 config/index.ts 在初始化时设置）。
 *
 * 返回格式如: ,"time":"2026-07-21T12:00:00.000+08:00"
 */
export function pinoConfigTimezoneTimestamp(): string {
  const now = new Date()
  const tz = parseTzOffset()
  const offsetMs = tz * 60 * 60 * 1000
  const local = new Date(now.getTime() + offsetMs)
  const y = local.getUTCFullYear()
  const m = String(local.getUTCMonth() + 1).padStart(2, '0')
  const d = String(local.getUTCDate()).padStart(2, '0')
  const h = String(local.getUTCHours()).padStart(2, '0')
  const min = String(local.getUTCMinutes()).padStart(2, '0')
  const s = String(local.getUTCSeconds()).padStart(2, '0')
  const ms = String(local.getUTCMilliseconds()).padStart(3, '0')
  const sign = tz >= 0 ? '+' : '-'
  const absTz = Math.abs(tz)
  return `,"time":"${y}-${m}-${d}T${h}:${min}:${s}.${ms}${sign}${String(absTz).padStart(2, '0')}:00"`
}
