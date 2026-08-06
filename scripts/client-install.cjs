#!/usr/bin/env node
'use strict'

const fs = require('fs')
const path = require('path')
const cp = require('child_process')

const dir = process.argv[2]

if (!dir) {
  console.error('用法: node scripts/client-install.cjs <目标目录>')
  console.error('示例: node scripts/client-install.cjs ./../clawgoal/clawgoal')
  process.exit(1)
}

const target = path.resolve(process.cwd(), dir)

// 1. 安装依赖并构建（前端已经过 publish 条件编译，后端同步编译）
console.log('🔨 在目标目录安装依赖并构建（前端已经过条件编译，后端同步编译）...')
cp.execSync('pnpm install --frozen-lockfile && pnpm build', { cwd: target, stdio: 'inherit' })

// 2. 构建 Electron 应用（NO_SIGN 跳过 macOS 签名）
console.log('1️⃣ 同步后端二进制并构建 Electron 应用...')
cp.execSync('NO_SIGN=1 node client/scripts/build.cjs', { cwd: target, stdio: 'inherit' })

// 3. 安装到 /Applications
console.log('2️⃣ 安装到 /Applications...')
const buildDir = path.join(target, 'client', 'build')
const macDir = fs.readdirSync(buildDir).find((d) => d.startsWith('mac'))
if (!macDir) {
  console.error('未找到构建产物目录（mac*）')
  process.exit(1)
}
const appDir = path.join(buildDir, macDir)
const appBundle = fs.readdirSync(appDir).find((e) => e.endsWith('.app'))
if (!appBundle) {
  console.error('未找到 .app 构建产物')
  process.exit(1)
}
const appPath = path.join(appDir, appBundle)
const appDst = path.join('/Applications', appBundle)
cp.execSync(`rm -rf "${appDst}" && cp -r "${appPath}" "${appDst}"`)
console.log(`✅ ${appBundle.replace('.app', '')}.app 已安装到 /Applications！`)
