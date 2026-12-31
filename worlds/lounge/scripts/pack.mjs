// Pack a worldkit app folder into a .hyp (format: worldkit docs/supported-files/hyp-format.md).
// Usage: node pack.mjs <appDir> <out.hyp>
// <appDir>/blueprint.json: { name, model?: "<path>", script?: "<path>", props?: { key: value | { type, path } } }
// Paths are relative to <appDir>. Each file becomes asset://<sha256>.<ext>, matching worldkit's asset naming.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const MIME = { glb: 'model/gltf-binary', vrm: 'model/gltf-binary', js: 'application/javascript', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', hdr: 'image/vnd.radiance', mp3: 'audio/mpeg' }

export function pack(appDir) {
  const spec = JSON.parse(readFileSync(path.join(appDir, 'blueprint.json'), 'utf8'))
  const assets = []
  const blobs = []
  const add = (rel, type) => {
    const bytes = readFileSync(path.join(appDir, rel))
    const ext = path.extname(rel).slice(1).toLowerCase()
    const url = `asset://${createHash('sha256').update(bytes).digest('hex')}.${ext}`
    if (!assets.some(a => a.url === url)) {
      assets.push({ type, url, size: bytes.length, mime: MIME[ext] || 'application/octet-stream' })
      blobs.push(bytes)
    }
    return url
  }
  const blueprint = {
    id: spec.id || spec.name,
    version: 0,
    name: spec.name,
    image: null,
    author: spec.author || null,
    url: null,
    desc: spec.desc || null,
    model: spec.model ? add(spec.model, spec.model.endsWith('.vrm') ? 'avatar' : 'model') : null,
    script: spec.script ? add(spec.script, 'script') : null,
    props: {},
    preload: !!spec.preload,
    public: false,
    locked: false,
    frozen: false,
    unique: !!spec.unique,
    scene: !!spec.scene,
    disabled: false,
  }
  for (const [key, value] of Object.entries(spec.props || {})) {
    blueprint.props[key] = value && typeof value === 'object' && value.path
      ? { type: value.type, name: path.basename(value.path), url: add(value.path, value.type) }
      : value
  }
  const header = Buffer.from(JSON.stringify({ blueprint, assets }))
  const size = Buffer.alloc(4)
  size.writeUInt32LE(header.length, 0)
  return Buffer.concat([size, header, ...blobs])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [appDir, out] = process.argv.slice(2)
  if (!appDir || !out) {
    console.error('usage: node pack.mjs <appDir> <out.hyp>')
    process.exit(2)
  }
  const buf = pack(appDir)
  writeFileSync(out, buf)
  console.log(JSON.stringify({ out, bytes: buf.length }))
}
