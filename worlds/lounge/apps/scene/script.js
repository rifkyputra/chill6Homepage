// chill6 Lounge scene script (runs on the server and on every client).
// Island model + sky, WIB day/night look, seats (4 benches + swing), the house door to the
// journal and the mirror avatar switch. The plaza spawn is the world's `spawn` config, written from
// models/spawn.json at deploy. The world runs with toneMapping `none`, so colours show as baked.

const OUTLINE = 0.05 // ink = surface colour x this
const NIGHT_TOON = [0.3, 0.34, 0.56] // moonlit multiplier for toon surfaces (shown as-is: no tone mapping)
const NIGHT_GLOW = 1.1 // lamps and windows read brighter against the dark
// moonlight on avatars (the only lit surfaces): NIGHT_TOON's hue, a little brighter than the island so players read
const NIGHT_SUN = { color: '#c2cdff', intensity: 0.9 }
const EXIT = [0, -0.3, -0.8] // standing up: a step out in front of the seat (anchor space), down to the ground
const JURNAL = 'https://chill6.space/jurnal'
const SEATS = ['seat_bench_1', 'seat_bench_2', 'seat_bench_3', 'seat_bench_4', 'seat_swing']
const SWING_LOCAL = new Vector3(0, -1.965, 0) // board top, below the pivot (see island_build.py)
const SWING_AMP = 0.38
const SWING_PERIOD = 3.2

app.configure(() => [
  { key: 'skyDay', type: 'file', kind: 'texture', label: 'Sky (day)' },
  { key: 'skyNight', type: 'file', kind: 'texture', label: 'Sky (night)' },
  { key: 'avatarCowok', type: 'file', kind: 'avatar', label: 'Avatar Cowok' },
  { key: 'avatarCewek', type: 'file', kind: 'avatar', label: 'Avatar Cewek' },
  { key: 'sit', type: 'file', kind: 'emote', label: 'Sit emote' },
])

// ---------------------------------------------------------------- anchors (both sides)
const anchors = {}
for (const id of SEATS) {
  const anchor = app.create('anchor', { id: `anchor_${id}` })
  if (id === 'seat_swing') {
    // rides on the swinging board; faces away from the frame's back like the seat empty
    anchor.position.copy(SWING_LOCAL)
    anchor.rotation.y = Math.PI
    app.get('swing_seat').add(anchor)
  } else {
    app.get(id).add(anchor)
  }
  anchors[id] = anchor
}

// ---------------------------------------------------------------- server: seat occupancy
if (world.isServer) {
  app.state.seats = {} // seat -> player id; reset on every server start
  const seats = app.state.seats
  const playerFor = networkId => world.getPlayers().find(p => p.networkId === networkId)
  const free = playerId => {
    let changed = false
    for (const k of Object.keys(seats)) {
      if (seats[k] === playerId) {
        delete seats[k]
        changed = true
      }
    }
    return changed
  }
  app.on('sit', (seat, networkId) => {
    const p = playerFor(networkId)
    if (!p || !SEATS.includes(seat)) return
    if (seats[seat] && seats[seat] !== p.id) return // taken
    free(p.id)
    seats[seat] = p.id
    app.send('seats', seats)
  })
  app.on('stand', (seat, networkId) => {
    const p = playerFor(networkId)
    if (!p || seats[seat] !== p.id) return
    delete seats[seat]
    app.send('seats', seats)
  })
  world.on('leave', e => {
    if (free(e.playerId)) app.send('seats', seats)
  })
}

// ---------------------------------------------------------------- client
if (world.isClient) {
  // sky
  const sky = app.create('sky')
  sky.sunDirection = new Vector3(0.45, -0.7, -0.55).normalize()
  sky.fogNear = 260
  sky.fogFar = 900
  app.add(sky)

  // materials by name (island_build.py): Toon, Glow, Outline
  const mats = { Toon: [], Glow: [], Outline: [] }
  const seen = new Set()
  app.traverse(node => {
    const mat = node.material
    if (!mat || seen.has(mat.id)) return
    seen.add(mat.id)
    mats[mat.name]?.push(mat)
  })

  // WIB time; ?jam=0..23 overrides it for testing
  const wibHour = () => {
    const q = world.getQueryParam('jam')
    if (q !== null && q !== undefined && q !== '' && !isNaN(Number(q))) return Number(q) % 24
    return (Date.now() / 3600000 + 7) % 24
  }
  let night = null
  const applyLook = () => {
    const h = wibHour()
    const isNight = h < 6 || h >= 18
    if (isNight === night) return
    night = isNight
    const t = night ? NIGHT_TOON : [1, 1, 1]
    for (const mat of mats.Toon) mat.color.setRGB(t[0], t[1], t[2])
    for (const mat of mats.Glow) mat.color.setScalar(night ? NIGHT_GLOW : 1)
    for (const mat of mats.Outline) mat.color.setRGB(t[0] * OUTLINE, t[1] * OUTLINE, t[2] * OUTLINE)
    sky.bg = (night ? props.skyNight : props.skyDay)?.url
    sky.sunIntensity = night ? NIGHT_SUN.intensity : 1.2
    sky.sunColor = night ? NIGHT_SUN.color : '#ffffff'
    sky.fogColor = night ? '#1d2448' : '#9fd3f7'
  }
  applyLook()

  // seats (the anchor sits inside the seat's collider; `exit` steps the player out in front of it)
  let seatMap = { ...(app.state.seats || {}) }
  let sitting = null
  const seatActions = {}
  const sync = () => {
    for (const id of SEATS) seatActions[id].active = !seatMap[id]
    const me = world.getPlayer()
    if (!me) return
    const mine = SEATS.find(id => seatMap[id] === me.id) || null
    if (mine && mine !== sitting) {
      sitting = mine
      me.applyEffect({
        anchor: anchors[mine],
        emote: props.sit?.url,
        cancellable: true,
        exit: EXIT,
        onEnd: () => {
          if (sitting !== mine) return
          sitting = null
          app.send('stand', mine)
        },
      })
    } else if (!mine && sitting) {
      sitting = null
      me.cancelEffect()
    }
  }
  for (const id of SEATS) {
    const action = app.create('action', {
      label: 'Duduk',
      distance: 2.2,
      duration: 0.3,
      onTrigger: () => app.send('sit', id),
    })
    action.position.y = 0.25
    anchors[id].add(action)
    seatActions[id] = action
  }
  app.on('seats', s => {
    seatMap = { ...s }
    sync()
  })
  sync()

  // house door -> the journal
  const door = app.create('action', {
    label: 'Masuk ke Jurnal',
    distance: 2.5,
    duration: 0.5,
    onTrigger: () => world.open(JURNAL),
  })
  door.position.y = 1.2
  app.get('door_house').add(door)

  // mirror: switch between the two Lounge avatars (session only)
  let look = null
  const mirror = app.create('action', {
    label: 'Jadi Cowok',
    distance: 2.2,
    duration: 0.4,
    onTrigger: () => {
      look = look === 'cowok' ? 'cewek' : 'cowok'
      const url = (look === 'cowok' ? props.avatarCowok : props.avatarCewek)?.url
      if (url) world.getPlayer()?.setSessionAvatar(url)
      mirror.label = look === 'cowok' ? 'Jadi Cewek' : 'Jadi Cowok'
    },
  })
  mirror.position.set(0, 1.2, 0.6)
  app.get('mirror').add(mirror)

  // swing motion (synced by network time) + recheck day/night once a minute
  const swingSeat = app.get('swing_seat')
  const swingRest = swingSeat.quaternion.clone()
  const xAxis = new Vector3(1, 0, 0)
  const qSwing = new Quaternion()
  let amp = 0
  let clock = 0
  app.on('update', dt => {
    const target = seatMap.seat_swing ? SWING_AMP : 0
    amp += (target - amp) * Math.min(1, dt * 0.8)
    const angle = amp * Math.sin((world.getTime() / SWING_PERIOD) * Math.PI * 2)
    swingSeat.quaternion.copy(swingRest).multiply(qSwing.setFromAxisAngle(xAxis, angle))
    clock += dt
    if (clock > 60) {
      clock = 0
      applyLook()
    }
  })
}
