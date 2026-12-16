// Spike only (PERS-39 step 1): point a STOPPED worldkit world's $scene model and default avatar at local files.
// Usage: node set-scene.mjs <worldDir> <scene.glb> [avatar.vrm]
// Replaced later by worldkit's generic SCENE_HYP / world:set-scene (PERS-40).
import { createHash } from 'node:crypto'
import { readFileSync, copyFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const [worldDir, glb, vrm] = process.argv.slice(2)
const put = (file, ext) => {
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  copyFileSync(file, path.join(worldDir, 'assets', `${hash}.${ext}`))
  return `asset://${hash}.${ext}`
}
const db = path.join(worldDir, 'db.sqlite')
const sql = q => execFileSync('sqlite3', [db, q]).toString().trim()
const bp = JSON.parse(sql("select data from blueprints where id='$scene'"))
bp.model = put(glb, 'glb')
bp.version += 1
sql(`update blueprints set data='${JSON.stringify(bp).replaceAll("'", "''")}' where id='$scene'`)
if (vrm) {
  const s = JSON.parse(sql("select value from config where key='settings'"))
  s.avatar = { type: 'avatar', name: path.basename(vrm), url: put(vrm, 'vrm') }
  sql(`update config set value='${JSON.stringify(s).replaceAll("'", "''")}' where key='settings'`)
}
console.log(JSON.stringify({ model: bp.model, version: bp.version, avatar: !!vrm }))
