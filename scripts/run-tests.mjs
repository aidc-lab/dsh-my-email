#!/usr/bin/env node
// The plugin uses Node's built-in SQLite module (available in Node 22.5+ and
// the Electron/Node runtime bundled with DSH). Use DSH's runtime when the
// ambient `node` is older, so `npm test` works from any shell.
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tests = readdirSync(join(root, 'test'))
  .filter(name => name.endsWith('.test.js'))
  .sort()
  .map(name => join('test', name))

const candidate = process.env.DSH_NODE_EXECUTABLE
const node = candidate || process.execPath
const env = { ...process.env }
if (candidate) env.ELECTRON_RUN_AS_NODE = '1'
const result = spawnSync(node, ['--test', ...tests], { cwd: root, env, stdio: 'inherit' })
if (result.error) {
  console.error(`[dsh-my-email] 无法启动测试运行时：${result.error.message}`)
  process.exit(1)
}
process.exit(result.status ?? 1)
