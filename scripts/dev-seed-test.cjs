#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = path.join(ROOT, '_temp')
const LOCK_DIR = path.join(TEMP_DIR, '.dev-seed-test.lock')
const BACKEND_DATA_DIR = path.join(ROOT, 'packages/backend/data')
const BACKEND_URL = process.env.TEST_BASE_URL || 'http://localhost:53001'
const FRONTEND_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:53000'
const BACKEND_PORT = Number(new URL(BACKEND_URL).port || 80)
const FRONTEND_PORT = Number(new URL(FRONTEND_URL).port || 80)
const EACH_MODE_ENV = /^(1|true|yes)$/i.test(process.env.TEST_EACH || '')
const SLOW_THRESHOLD_MS = Number(process.env.TEST_SLOW_THRESHOLD_MS || 30_000)

const BACKEND_TEST_DIRS = [
  'packages/backend/test',
  'packages/backend-write/test',
  'packages/backend-ops/test',
  'packages/backend-novel/test',
  'packages/backend-media/test',
  'packages/backend-claw/test',
  'packages/backend-flow/test',
  'packages/backend-work/test',
  'packages/backend-todo/test',
  'packages/backend-house/test',
  'packages/backend-stock/test',
  'packages/backend-bucket/test',
  'packages/backend-crm/test',
  'packages/backend-account/test',
]

function acquireLock() {
  // Ensure only one dev-seed-test process runs at a time
  // Uses atomic mkdir for cross-platform lock
  fs.mkdirSync(TEMP_DIR, { recursive: true })

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const isRunning = (pid) => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }

  // eslint-disable-next-line no-inner-declarations
  async function tryLock() {
    while (true) {
      try {
        fs.mkdirSync(LOCK_DIR)
        fs.writeFileSync(path.join(LOCK_DIR, 'pid'), String(process.pid), 'utf-8')
        return
      } catch {
        // Lock exists, check stale
        const pidFile = path.join(LOCK_DIR, 'pid')
        let stale = true
        try {
          const oldPid = Number(fs.readFileSync(pidFile, 'utf-8').trim())
          if (oldPid && isRunning(oldPid)) {
            stale = false
          }
        } catch {
          // pid file missing or invalid
        }
        if (stale) {
          fs.rmSync(LOCK_DIR, { recursive: true, force: true })
          continue
        }
        console.log(`⏳ 另一测试进程正在运行，等待锁释放...`)
        await sleep(2000)
      }
    }
  }

  return tryLock()
}

function releaseLock() {
  try {
    fs.rmSync(LOCK_DIR, { recursive: true, force: true })
  } catch {}
}

function ensureTemp() {
  fs.mkdirSync(TEMP_DIR, { recursive: true })
}

function attachConsoleLog(kind) {
  const logPath = path.join(TEMP_DIR, `dev-seed-test-${kind}.console.log`)
  const log = fs.createWriteStream(logPath, { flags: 'w' })
  const stdoutWrite = process.stdout.write.bind(process.stdout)
  const stderrWrite = process.stderr.write.bind(process.stderr)

  process.stdout.write = (chunk, encoding, cb) => {
    log.write(chunk)
    return stdoutWrite(chunk, encoding, cb)
  }
  process.stderr.write = (chunk, encoding, cb) => {
    log.write(chunk)
    return stderrWrite(chunk, encoding, cb)
  }
  process.on('exit', () => log.end())
  return `_temp/dev-seed-test-${kind}.console.log`
}

function writeStream(logPaths, flags = 'w') {
  return logPaths.map((item) =>
    fs.createWriteStream(path.join(ROOT, item), { flags })
  )
}

function writeAll(streams, chunk, output) {
  output.write(chunk)
  for (const stream of streams) stream.write(chunk)
}

function closeAll(streams) {
  for (const stream of streams) stream.end()
}

function printUsage() {
  console.error(
    '用法: make dev-seed-test backend-api|backend-biz|frontend-ui|frontend-biz <appType?> <file.test.ts?> [each]'
  )
}

function killPort(port) {
  try {
    const out = execFileSync('lsof', [`-ti:${port}`], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    for (const pid of out.split(/\s+/).filter(Boolean)) {
      try {
        process.kill(Number(pid), 'SIGKILL')
      } catch {}
    }
  } catch {}
}

function cleanData() {
  for (const item of ['db', 'memory', 'logs', 'agentTasks', 'cache', 'tmp']) {
    fs.rmSync(path.join(BACKEND_DATA_DIR, item), { recursive: true, force: true })
  }
  fs.mkdirSync(BACKEND_DATA_DIR, { recursive: true })
}

async function ping(url, method = 'POST') {
  try {
    const options =
      method === 'POST'
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          }
        : {}
    const res = await fetch(url, options)
    return res.ok
  } catch {
    return false
  }
}

async function waitFor(name, url, method, maxWait, serverLog, child) {
  console.log(`⏳ 等待${name}就绪（最多 ${maxWait}s）...`)
  for (let i = 1; i <= maxWait; i++) {
    if (child && child.exitCode !== null) {
      console.error(`❌ ${name}进程已退出，日志：${serverLog}`)
      if (fs.existsSync(path.join(ROOT, serverLog))) {
        const lines = fs.readFileSync(path.join(ROOT, serverLog), 'utf8').split('\n')
        console.error(lines.slice(-30).join('\n'))
      }
      process.exit(1)
    }
    if (await ping(url, method)) {
      console.log(`✅ ${name}已就绪 (${i}s)`)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  console.error(`❌ ${name}启动超时，日志：${serverLog}`)
  if (fs.existsSync(path.join(ROOT, serverLog))) {
    const lines = fs.readFileSync(path.join(ROOT, serverLog), 'utf8').split('\n')
    console.error(lines.slice(-30).join('\n'))
  }
  process.exit(1)
}

function startProcess(cmd, args, env, logPath) {
  const log = fs.createWriteStream(path.join(ROOT, logPath), { flags: 'w' })
  const child = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (chunk) => log.write(chunk))
  child.stderr.on('data', (chunk) => log.write(chunk))
  child.on('close', () => log.end())
  return child
}

function stopProcess(child, label) {
  if (!child || child.killed) return
  console.log(`🛑 停止${label} (PID: ${child.pid})...`)
  try {
    child.kill('SIGTERM')
  } catch {}
}

function latestMtime(paths) {
  let latest = 0
  for (const item of paths) {
    const full = path.join(ROOT, item)
    if (!fs.existsSync(full)) continue
    const stat = fs.statSync(full)
    if (stat.isFile()) {
      latest = Math.max(latest, stat.mtimeMs)
      continue
    }
    const stack = [full]
    while (stack.length > 0) {
      const dir = stack.pop()
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (
          entry.name === 'node_modules' ||
          entry.name === 'dist' ||
          entry.name === 'data'
        ) {
          continue
        }
        const child = path.join(dir, entry.name)
        const childStat = fs.statSync(child)
        if (entry.isDirectory()) stack.push(child)
        else latest = Math.max(latest, childStat.mtimeMs)
      }
    }
  }
  return latest
}

function ensureClawConnectBinary() {
  const clawgoalBin = path.join(ROOT, 'dist/clawgoal')
  const binMtime = fs.existsSync(clawgoalBin)
    ? fs.statSync(clawgoalBin).mtimeMs
    : 0
  const sourceMtime = latestMtime([
    'packages/backend/src',
    'packages/backend-claw/src',
    'tools/claw-connect/Makefile',
  ])
  if (binMtime >= sourceMtime) return clawgoalBin

  console.log('🔨 构建 claw-connect-local 测试二进制...')
  execFileSync('make', ['-C', 'tools/claw-connect', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  if (!fs.existsSync(clawgoalBin)) {
    throw new Error('claw-connect-local 二进制构建失败：未找到 dist/clawgoal')
  }
  return clawgoalBin
}

function runLogged(cmd, args, env, logPaths, append = false) {
  return new Promise((resolve, reject) => {
    const streams = writeStream(logPaths, append ? 'a' : 'w')
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', (chunk) => writeAll(streams, chunk, process.stdout))
    child.stderr.on('data', (chunk) => writeAll(streams, chunk, process.stderr))
    child.on('error', (err) => {
      closeAll(streams)
      reject(err)
    })
    child.on('close', (code) => {
      closeAll(streams)
      if (code === 0) resolve()
      else reject(new Error(`${cmd} exited with code ${code}`))
    })
  })
}

function readAuth() {
  const file = path.join(ROOT, 'data/config.yaml')
  if (!fs.existsSync(file)) return { username: '', password: '' }
  const text = fs.readFileSync(file, 'utf8')
  const username =
    text.match(/^\s*username:\s*["']?([^"'\r\n]+)["']?/m)?.[1]?.trim() || ''
  const password =
    text.match(/^\s*password:\s*["']?([^"'\r\n]+)["']?/m)?.[1]?.trim() || ''
  return { username, password }
}

function walkTestFiles(dir) {
  if (!fs.existsSync(dir)) return []
  const result = []
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name)
    if (item.isDirectory()) result.push(...walkTestFiles(full))
    else if (item.isFile() && item.name.endsWith('.test.ts')) result.push(full)
  }
  return result
}

function filterBackendDirs(appType, kind) {
  const suffix = kind === 'backend-api' ? ['api', 'utils'] : ['biz']
  const dirs = []
  for (const testDir of BACKEND_TEST_DIRS) {
    if (appType) {
      const expected =
        appType === 'core'
          ? 'packages/backend/test'
          : `packages/backend-${appType}/test`
      if (testDir !== expected) continue
    }
    for (const sub of suffix) dirs.push(path.join(ROOT, testDir, sub))
  }
  return dirs
}

function collectBackendFiles(kind, appType, file) {
  const normalizedFile =
    file && /^[a-zA-Z0-9_-]+$/.test(file) ? `${file}.test.ts` : file
  const files = []
  for (const dir of filterBackendDirs(appType, kind)) {
    if (normalizedFile) {
      const target = path.join(dir, normalizedFile)
      if (fs.existsSync(target)) files.push(target)
    } else {
      files.push(...walkTestFiles(dir))
    }
  }
  return files.sort()
}

function collectFrontendFiles(kind, appType, fileArg) {
  const testKind = kind === 'frontend-biz' ? 'biz' : 'ui'
  const normalizedFile =
    fileArg && /^[a-zA-Z0-9_-]+$/.test(fileArg) ? `${fileArg}.test.ts` : fileArg
  const roots = appType
    ? [`packages/ui-${appType}/test/${testKind}`]
    : fs
        .readdirSync(path.join(ROOT, 'packages'), { withFileTypes: true })
        .filter((item) => item.isDirectory() && item.name.startsWith('ui-'))
        .map((item) => `packages/${item.name}/test/${testKind}`)

  const files = []
  for (const root of roots) {
    const dir = path.join(ROOT, root)
    if (normalizedFile) {
      const target = path.join(dir, normalizedFile)
      if (fs.existsSync(target)) files.push(target)
    } else {
      files.push(...walkTestFiles(dir))
    }
  }
  return files.sort()
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
}

function relative(file) {
  return path.relative(ROOT, file)
}

function printDurationSummary(results) {
  if (results.length === 0) return
  const sorted = [...results].sort((a, b) => b.ms - a.ms)
  console.log('')
  console.log('⏱️  单文件耗时排行：')
  for (const item of sorted) {
    const marker = item.ms >= SLOW_THRESHOLD_MS ? ' SLOW' : ''
    console.log(`  ${formatDuration(item.ms).padStart(6)}  ${relative(item.file)}${marker}`)
  }
  const slow = sorted.filter((item) => item.ms >= SLOW_THRESHOLD_MS)
  if (slow.length > 0) {
    console.log('')
    console.log(`⚠️  超过 ${formatDuration(SLOW_THRESHOLD_MS)} 的慢测试：${slow.length} 个`)
  }
}

function parseCliArgs(argv) {
  const flags = new Set(['--each', 'each', '--serial', '--one-by-one'])
  const eachMode = EACH_MODE_ENV || argv.some((arg) => flags.has(arg))
  const values = argv.filter((arg) => !flags.has(arg) && arg !== '')
  return {
    appType: values[0] || '',
    file: values[1] || '',
    eachMode,
  }
}

function ensureGeneratedFiles() {
  const generatedFiles = [
    { path: 'packages/backend/src/generated/buildId.ts', content: '// Auto-generated for development\nexport const BUILD_ID = \'dev\';\n' },
    { path: 'packages/backend/src/generated/buildSourcemap.ts', content: '// Auto-generated for development\nexport const BUILD_SOURCEMAP_ENABLE = false;\n' },
  ]
  for (const f of generatedFiles) {
    const filePath = path.join(ROOT, f.path)
    if (!fs.existsSync(filePath)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      fs.writeFileSync(filePath, f.content, 'utf-8')
      console.log(`📄 自动生成: ${f.path}`)
    }
  }
  // Run make gen if apiDocData.ts is missing (runs gen:api-doc + embed:roles)
  const apiDocPath = path.join(ROOT, 'packages/backend/src/generated/apiDocData.ts')
  const bundledRolesPath = path.join(ROOT, 'packages/backend-claw/src/generated/bundledRoles.ts')
  if (!fs.existsSync(apiDocPath) || !fs.existsSync(bundledRolesPath)) {
    console.log('⚙️  运行 make gen 生成接口文档和内置角色...')
    execFileSync('make', ['gen'], { cwd: ROOT, stdio: 'inherit' })
  }
}

async function startBackendForBackend(kind) {
  ensureGeneratedFiles()
  const serverLog =
    kind === 'backend-api'
      ? '_temp/clawgoal-backend-api.log'
      : '_temp/clawgoal-backend-biz.log'
  console.log(`🔌 清理端口 ${BACKEND_PORT}...`)
  killPort(BACKEND_PORT)
  await new Promise((resolve) => setTimeout(resolve, 500))
  console.log('🧹 清理数据库...')
  cleanData()
  console.log('🌱 启动测试服务器（SEED_DATA_INIT=1 AUTO_TEST_MODE=1）...')
  const child = startProcess(
    'bun',
    ['run', 'packages/backend/src/index.ts'],
    {
      NODE_ENV: 'development',
      SEED_DATA_INIT: '1',
      AUTO_TEST_MODE: '1',
      PORT: String(BACKEND_PORT),
    },
    serverLog
  )
  await waitFor('服务', `${BACKEND_URL}/api/ping`, 'POST', 40, serverLog, child)
  return { child, serverLog }
}

async function runBackend(kind, appType, file, eachMode) {
  const isBiz = kind === 'backend-biz'
  const title = isBiz ? '业务逻辑测试（test/biz/）' : 'API 测试（test/api/ + test/utils/）'
  const mainLog = isBiz
    ? '_temp/dev-seed-test-backend-biz.log'
    : '_temp/dev-seed-test-backend-api.log'
  const { child } = await startBackendForBackend(kind)
  try {
    console.log('')
    console.log(`🧪 运行${title}...`)
    console.log(appType ? `🎯 目标：${appType}${file ? ` / ${file}` : ''}` : '🎯 目标：全部')
    const files = collectBackendFiles(kind, appType, file)
    if (files.length === 0) {
      throw new Error(`未找到${isBiz ? ' biz' : ''}测试文件`)
    }
    console.log(`📋 找到 ${files.length} 个测试文件`)
    if (eachMode) console.log('🔎 逐个测试文件执行，并输出耗时排行')
    console.log(`📄 测试日志：${mainLog}`)
    const auth = readAuth()
    const start = Date.now()
    const env = {
      TEST_BASE_URL: BACKEND_URL,
      TEST_USERNAME: auth.username,
      TEST_PASSWORD: auth.password,
    }
    if (eachMode) {
      const results = []
      let appendLog = false
      for (const item of files) {
        console.log('')
        console.log(`▶ ${relative(item)}`)
        const fileStart = Date.now()
        const args = ['test']
        if (isBiz) args.push('--timeout', '1800000')
        args.push(item)
        await runLogged('bun', args, env, [mainLog], appendLog)
        appendLog = true
        const ms = Date.now() - fileStart
        results.push({ file: item, ms })
        console.log(`✅ ${relative(item)} → ${formatDuration(ms)}`)
      }
      printDurationSummary(results)
    } else {
      const args = ['test']
      if (isBiz) args.push('--timeout', '1800000')
      args.push(...files)
      await runLogged('bun', args, env, [mainLog])
    }
    console.log('')
    console.log(`⏱️  测试总耗时: ${formatDuration(Date.now() - start)}`)
  } finally {
    stopProcess(child, '测试服务器')
  }
}

function findPlaywrightBin() {
  const candidates = [
    'packages/ui/node_modules/.bin/playwright',
    'node_modules/@playwright/test/node_modules/.bin/playwright',
    'node_modules/.pnpm/node_modules/.bin/playwright',
  ]
  for (const item of candidates) {
    const full = path.join(ROOT, item)
    if (fs.existsSync(full)) return full
  }
  throw new Error('未找到 Playwright 可执行文件，请先执行 pnpm install')
}

async function ensureUiServers(kind) {
  const backendLog = `_temp/clawgoal-${kind}-backend.log`
  const frontendLog = `_temp/clawgoal-${kind}-frontend.log`
  let backendChild = null
  let frontendChild = null
  let clawConnectChild = null
  console.log('🔌 清理前后端测试端口...')
  killPort(FRONTEND_PORT)
  killPort(BACKEND_PORT)
  await new Promise((resolve) => setTimeout(resolve, 300))

  console.log('🌱 启动后端（SEED_DATA_INIT=1）...')
  cleanData()
  backendChild = startProcess(
    'bun',
    ['run', 'packages/backend/src/index.ts'],
    {
      NODE_ENV: 'development',
      SEED_DATA_INIT: '1',
      AUTO_TEST_MODE: '1',
      PORT: String(BACKEND_PORT),
    },
    backendLog
  )
  await waitFor('后端', `${BACKEND_URL}/api/ping`, 'POST', 60, backendLog)

  // frontend-biz 测试需要本地工作主机连接，启动 claw-connect-local
  if (kind === 'frontend-biz') {
    const clawgoalBin = ensureClawConnectBinary()
    const connectUrl = `${BACKEND_URL.replace('localhost', '127.0.0.1')}/api/websocket/workspaceHost/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6`
    const connectLog = '_temp/claw-connect-local-client.log'
    console.log('🔗 启动 claw-connect-local...')
    console.log(`   地址: ${connectUrl}`)
    clawConnectChild = startProcess(clawgoalBin, ['connect', connectUrl], {}, connectLog)
    // 稍等片刻让连接建立
    await new Promise((resolve) => setTimeout(resolve, 2000))
    console.log('✅ claw-connect-local 已启动')
  }

  console.log('🖥️  启动前端 Vite dev server...')
  frontendChild = startProcess(
    'pnpm',
    ['--filter', '@clawgoal/ui', 'dev'],
    {
      VITE_SKIP_BACKEND_WAIT: '1',
      VITE_DEV_BACKEND_ORIGIN: BACKEND_URL.replace('localhost', '127.0.0.1'),
      VITE_DEV_PORT: String(FRONTEND_PORT),
    },
    frontendLog
  )
  await waitFor('前端', FRONTEND_URL, 'GET', 60, frontendLog)
  return { backendChild, frontendChild, clawConnectChild }
}

async function runFrontend(kind, appType, testArg, eachMode) {
  const testKind = kind === 'frontend-biz' ? 'biz' : 'ui'
  const mainLog = `_temp/dev-seed-test-${kind}.log`
  const { backendChild, frontendChild, clawConnectChild } = await ensureUiServers(kind)

  let fileArg = ''
  let grep = ''
  if (testArg?.endsWith('.test.ts')) {
    fileArg = testArg
  } else if (testArg && /^[a-zA-Z0-9_-]+$/.test(testArg)) {
    fileArg = `${testArg}.test.ts`
  } else {
    grep = testArg || ''
  }

  const playwrightFile =
    fileArg && appType
      ? `packages/ui-${appType}/test/${testKind}/${fileArg}`
      : ''

  console.log('')
  console.log('🧪 运行 UI 测试（Playwright）...')
  console.log(appType ? `🎯 目标：ui-${appType}/${testKind}${testArg ? ` / ${testArg}` : ''}` : `🎯 目标：全部 ${testKind}`)
  if (eachMode) console.log('🔎 逐个测试文件执行，并输出耗时排行')
  console.log(`📄 测试日志：${mainLog}`)
  const auth = readAuth()
  const start = Date.now()
  const env = {
    PLAYWRIGHT_BASE_URL: FRONTEND_URL,
    TEST_BASE_URL: BACKEND_URL,
    TEST_USERNAME: auth.username,
    TEST_PASSWORD: auth.password,
    UI_SCOPE: appType || '',
    FRONTEND_TEST_KIND: testKind,
  }
  try {
    if (eachMode) {
      if (grep) {
        throw new Error('--each 模式不支持 grep 文本筛选，请传 module/file 或移除 --each')
      }
      const files = collectFrontendFiles(kind, appType, fileArg)
      if (files.length === 0) throw new Error('未找到前端测试文件')
      console.log(`📋 找到 ${files.length} 个测试文件`)
      const results = []
      let appendLog = false
      for (const item of files) {
        console.log('')
        console.log(`▶ ${relative(item)}`)
        const fileStart = Date.now()
        const eachArgs = ['test', '--config', 'packages/ui/playwright.config.ts']
        if (testKind === 'biz') eachArgs.push('--timeout', '300000')
        eachArgs.push(item)
        await runLogged(
          findPlaywrightBin(),
          eachArgs,
          env,
          [mainLog],
          appendLog
        )
        appendLog = true
        const ms = Date.now() - fileStart
        results.push({ file: item, ms })
        console.log(`✅ ${relative(item)} → ${formatDuration(ms)}`)
      }
      printDurationSummary(results)
    } else {
      const args = ['test', '--config', 'packages/ui/playwright.config.ts']
      if (testKind === 'biz') args.push('--timeout', '300000')
      if (grep) args.push('--grep', grep)
      if (playwrightFile) args.push(playwrightFile)
      await runLogged(findPlaywrightBin(), args, env, [mainLog])
    }
    console.log('')
    console.log(`⏱️  UI 测试总耗时: ${formatDuration(Date.now() - start)}`)
    console.log('✅ UI 测试完成')
  } finally {
    stopProcess(frontendChild, '前端 Vite')
    stopProcess(backendChild, '后端服务')
    stopProcess(clawConnectChild, 'claw-connect-local')
  }
}

async function main() {
  await acquireLock()
  process.on('exit', releaseLock)
  process.on('SIGINT', () => { releaseLock(); process.exit(1) })
  process.on('SIGTERM', () => { releaseLock(); process.exit(1) })
  ensureTemp()
  const [kind, ...rest] = process.argv.slice(2)
  const parsed = parseCliArgs(rest)
  let appType = parsed.appType
  let file = parsed.file
  const eachMode = parsed.eachMode
  if (kind === 'frontend-biz' && appType === 'workflow' && !file) {
    appType = 'claw'
    file = 'workflow.test.ts'
  }
  if (kind === 'frontend-biz' && appType === 'agent-all' && !file) {
    appType = 'claw'
    file = 'agent-all.test.ts'
  }
  if (!['backend-api', 'backend-biz', 'frontend-ui', 'frontend-biz'].includes(kind)) {
    printUsage()
    process.exit(1)
  }
  const consoleLog = attachConsoleLog(kind)
  console.log(`📄 控制台日志：${consoleLog}`)
  try {
    if (kind === 'backend-api' || kind === 'backend-biz') {
      await runBackend(kind, appType, file, eachMode)
    } else {
      await runFrontend(kind, appType, file, eachMode)
    }
  } catch (err) {
    console.error(`❌ ${err.message || err}`)
    process.exit(1)
  }
}

main()
