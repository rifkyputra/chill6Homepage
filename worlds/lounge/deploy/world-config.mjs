// Apply the Lounge's world config to a worldkit world database. Run it while the server is STOPPED
// (worldkit keeps settings in memory and saves them back).
// Usage: node world-config.mjs <worldkitDir> <worldDir>
// Sets: `spawn` (models/spawn.json) and `settings` (title, playerLimit 20, ao off, no custom avatars,
// default avatar cowok.vrm). The avatar asset itself is installed by SCENE_HYP (it is a scene prop).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const [worldkitDir, worldDir] = process.argv.slice(2)
if (!worldkitDir || !worldDir) {
  console.error('usage: node world-config.mjs <worldkitDir> <worldDir>')
  process.exit(2)
}
const Database = createRequire(path.join(path.resolve(worldkitDir), 'package.json'))('better-sqlite3')
const db = new Database(path.join(worldDir, 'db.sqlite'))

const get = key => db.prepare('select value from config where key = ?').get(key)?.value
const set = (key, value) =>
  db.prepare('insert into config (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, value)

const lounge = path.join(here, '..')
const spawn = JSON.parse(readFileSync(path.join(lounge, 'models/spawn.json'), 'utf8'))
const vrm = readFileSync(path.join(lounge, 'models/avatars/cowok.vrm'))
const avatarUrl = `asset://${createHash('sha256').update(vrm).digest('hex')}.vrm`

const settings = {
  ...JSON.parse(get('settings') || '{}'),
  title: 'chill6 Lounge',
  desc: 'Pulau santai chill6: duduk, ngobrol, lihat senja.',
  avatar: { type: 'avatar', name: 'cowok.vrm', url: avatarUrl },
  playerLimit: 20,
  ao: false,
  customAvatars: false,
}
set('spawn', JSON.stringify(spawn))
set('settings', JSON.stringify(settings))
db.close()
console.log(JSON.stringify({ spawn, settings: { ...settings, avatar: settings.avatar.name } }))
