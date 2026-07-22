import type { IParamStore, ParamRow } from './base.js'

export type { IParamStore, ParamRow }

function dbProvider(): 'sqlite' | 'mysql' {
  const p = (process.env.DATABASE_PROVIDER ?? 'sqlite').toLowerCase()
  return p === 'mysql' ? 'mysql' : 'sqlite'
}

let _store: IParamStore | null = null
let _opening: Promise<void> | null = null

async function ensureStore() {
  if (_store) return
  if (!_opening) _opening = paramDb.open()
  await _opening
}

/** 全局 param 存储单例（mysql2 仅在 DATABASE_PROVIDER=mysql 时才会被加载） */
export const paramDb: IParamStore & { open(): Promise<void> } = {
  async open() {
    if (_store) return
    if (dbProvider() === 'mysql') {
      const { MysqlParamStore } = await import('../mysql/store/userParam.js')
      const inst = new MysqlParamStore()
      await inst.open()
      _store = inst
    } else {
      const { SqliteParamStore } = await import('../sqlite/store/userParam.js')
      const inst = new SqliteParamStore()
      inst.open()
      _store = inst
    }
  },
  async getParam(tenantId, userId, name) {
    await ensureStore()
    return _store!.getParam(tenantId, userId, name)
  },
  async setParam(tenantId, userId, name, value, scope, remark) {
    await ensureStore()
    return _store!.setParam(tenantId, userId, name, value, scope, remark)
  },
  async deleteParam(tenantId, userId, name) {
    await ensureStore()
    return _store!.deleteParam(tenantId, userId, name)
  },
  async findParamByNameAndValue(name, value) {
    await ensureStore()
    return _store!.findParamByNameAndValue(name, value)
  },
  async listByPrefix(tenantId, userId, prefix) {
    await ensureStore()
    return _store!.listByPrefix(tenantId, userId, prefix)
  },
}
