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
const SEATS = [
  'seat_bench_1', 'seat_bench_2', 'seat_bench_3', 'seat_bench_4', 'seat_swing',
  'seat_party_1', 'seat_party_2', 'seat_party_3', 'seat_party_4',
]
const SWING_LOCAL = new Vector3(0, -1.965, 0) // board top, below the pivot (see island_build.py)
const SWING_AMP = 0.38
const SWING_PERIOD = 3.2

// New Year party island (party_build.py): reached by teleport from the boat at the main dock
const NEW_YEAR = 1798736400 // 2027-01-01 00:00 WIB, unix seconds
const FINALE = 600 // seconds of dense fireworks after midnight
const HUSH = 12 // no fireworks in the last seconds before midnight
const PARTY_RADIUS = 60 // a player this close to the party centre is at the party
const BEAT = 0.5 // party.mp3 is 120 BPM
const SONG = 64 // and 64 s long
const PARTY_COLORS = ['#ff5fa8', '#ffd45c', '#5fe6ff', '#b4ff6b', '#c08bff', '#ff8a4c']

app.configure(() => [
  { key: 'skyDay', type: 'file', kind: 'texture', label: 'Sky (day)' },
  { key: 'skyNight', type: 'file', kind: 'texture', label: 'Sky (night)' },
  { key: 'avatarCowok', type: 'file', kind: 'avatar', label: 'Avatar Cowok' },
  { key: 'avatarCewek', type: 'file', kind: 'avatar', label: 'Avatar Cewek' },
  { key: 'sit', type: 'file', kind: 'emote', label: 'Sit emote' },
  { key: 'dance', type: 'file', kind: 'emote', label: 'Dance emote' },
  { key: 'music', type: 'file', kind: 'audio', label: 'Party music' },
  { key: 'boom', type: 'file', kind: 'audio', label: 'Firework sound' },
  { key: 'horn', type: 'file', kind: 'audio', label: 'Boat horn' },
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
  // the server's clock is the party clock: unix time = epoch + world.getTime() on every client
  app.state.epoch = Date.now() / 1000 - world.getTime()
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
  const mats = { Toon: [], Glow: [], Outline: [], Neon: [], Disco1: [], Disco2: [], Disco3: [], Disco4: [] }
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
  let atParty = false
  const applyLook = () => {
    const h = wibHour()
    const isNight = atParty || h < 6 || h >= 18 // the party island is always at night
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

  // ---------------------------------------------------------------- New Year party
  // ?nye=<seconds> puts midnight that many seconds from now, for testing
  const partyNow = () => (app.state.epoch ?? Date.now() / 1000 - world.getTime()) + world.getTime()
  const nyeTest = world.getQueryParam('nye')
  const clockShift = nyeTest && !isNaN(Number(nyeTest)) ? NEW_YEAR - Number(nyeTest) - partyNow() : 0
  const now = () => partyNow() + clockShift
  const worldPos = id => new Vector3().setFromMatrixPosition(app.get(id).matrixWorld)
  const yawOf = id => new Euler().setFromRotationMatrix(app.get(id).matrixWorld, 'YXZ').y
  const partyCenter = worldPos('party_center')

  const text = (value, fontSize, color, extra) =>
    app.create('uitext', { value, fontSize, color, textAlign: 'center', fontWeight: 'bold', ...extra })
  const signUI = (id, width, height, opts) => {
    const ui = app.create('ui', {
      width, height, size: 0.01, alignItems: 'center', justifyContent: 'center', pointerEvents: false, ...opts,
    })
    app.get(id).add(ui)
    return ui
  }

  // signs at the docks and the LED wall above the stage
  const mainSign = signUI('sign_main', 430, 116)
  mainSign.add(text('PESTA TAHUN BARU 2027', 30, '#ffd45c', { margin: 4 }))
  const mainSignInfo = text('', 23, '#ffffff', { margin: 4 })
  mainSign.add(mainSignInfo)
  const partySign = signUI('sign_party', 430, 116)
  partySign.add(text('PULANG KE LOUNGE', 32, '#5fe6ff', { margin: 4 }))
  partySign.add(text('Naik perahu di dermaga', 23, '#ffffff', { margin: 4 }))
  for (const [id, value, color] of [
    ['sign_main', 'CHILL6 LOUNGE', '#ffd45c'],
    ['sign_party', 'SELAMAT DATANG!', '#ff8ac0'],
  ]) {
    const back = signUI(id, 430, 116) // the side facing the sea
    back.position.z = -0.24
    back.rotation.y = Math.PI
    back.add(text(value, 40, color))
  }
  const board = signUI('party_board', 1480, 620, { res: 1 })
  const boardTitle = text('', 84, '#ff8ac0', { margin: 14 })
  const boardTime = text('', 230, '#ffd45c', { margin: 26 })
  const boardNote = text('', 56, '#ffffff', { margin: 14 })
  board.add(boardTitle)
  board.add(boardTime)
  board.add(boardNote)

  // screen-space: last-ten-seconds countdown, midnight greeting and the crossing fade
  const screenText = (width, height, fontSize, y) => {
    const ui = app.create('ui', {
      space: 'screen', width, height, pivot: 'center', position: [0.5, y, 0], alignItems: 'center', justifyContent: 'center',
      pointerEvents: false,
    })
    const label = text('', fontSize, '#ffffff')
    ui.add(label)
    ui.active = false
    app.add(ui)
    let shown = ''
    return value => {
      if (value === shown) return
      shown = value
      if (value) label.value = value
      ui.active = !!value
    }
  }
  const showBig = screenText(340, 170, 130, 0.17)
  const showGreeting = screenText(340, 120, 38, 0.13)
  const showCrossing = screenText(340, 60, 24, 0.5)
  const fade = app.create('ui', {
    space: 'screen', width: 4000, height: 3000, res: 0.02, pivot: 'center', position: [0.5, 0.5, 0], pointerEvents: false,
    backgroundColor: 'rgba(11, 10, 30, 0)',
  })
  fade.active = false
  app.add(fade)

  const pad = n => (n < 10 ? '0' : '') + n
  const clockText = s => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
  let shownSecond = null
  const updateCountdown = () => {
    const t = now()
    const left = Math.ceil(NEW_YEAR - t)
    if (left === shownSecond) return
    shownSecond = left
    const since = t - NEW_YEAR
    showBig(left > 0 && left <= 10 ? String(left) : '')
    showGreeting(left <= 0 && since < 12 ? 'Selamat Tahun Baru\n2027!' : '')
    const title = left > 0 ? 'MENUJU 2027' : 'SELAMAT TAHUN BARU'
    if (boardTitle.value !== title) {
      boardTitle.value = title
      boardNote.value = left > 0 ? 'Tengah malam WIB' : 'Semoga tahun ini hangat dan bahagia'
    }
    const time = left > 0 ? clockText(left) : '2027'
    if (boardTime.value !== time) boardTime.value = time
    const info = left > 0 ? `${clockText(left)} lagi · naik perahu` : 'Naik perahu di dermaga'
    if (mainSignInfo.value !== info) mainSignInfo.value = info
  }

  // the boats: teleport to the other dock behind a short fade
  let crossing = null // { to, label, t, moved }
  const cross = (to, label) => {
    if (crossing) return
    crossing = { to, label, t: 0, moved: false }
    if (props.horn?.url) world.playSound(props.horn.url, { volume: 0.4 })
    showCrossing(label)
    fade.active = true // activated last: worldkit stacks later screen UIs underneath
  }
  const updateCrossing = dt => {
    crossing.t += dt
    const t = crossing.t
    if (!crossing.moved && t >= 0.7) {
      crossing.moved = true
      world.getPlayer().teleport(worldPos(crossing.to), yawOf(crossing.to))
    }
    const alpha = t < 0.6 ? t / 0.6 : t < 1.4 ? 1 : Math.max(0, 1 - (t - 1.4) / 0.6)
    fade.backgroundColor = `rgba(11, 10, 30, ${alpha.toFixed(2)})`
    if (t >= 1.4) showCrossing('')
    if (t >= 2) {
      fade.active = false
      crossing = null
    }
  }
  const boatAction = (id, label, to, message) => {
    const action = app.create('action', { label, distance: 4.5, duration: 0.5, onTrigger: () => cross(to, message) })
    app.get(id).add(action)
  }
  boatAction('board_main', 'Naik ke Pesta 2027', 'arrive_party', 'Berlayar ke Pesta 2027...')
  boatAction('board_party', 'Pulang ke Lounge', 'arrive_main', 'Berlayar pulang...')

  // dance until the player moves
  const dance = app.create('action', {
    label: 'Joget',
    distance: 5.5,
    duration: 0.3,
    onTrigger: () => {
      dance.active = false
      world.getPlayer().applyEffect({
        emote: props.dance?.url,
        cancellable: true,
        onEnd: () => {
          dance.active = true
        },
      })
    },
  })
  app.get('party_floor').add(dance)

  // music: in step with the shared clock, only at the party
  const music = props.music?.url
    ? app.create('audio', { src: props.music.url, loop: true, spatial: false, group: 'music', volume: 0 })
    : null
  if (music) app.add(music)
  const setAtParty = value => {
    atParty = value
    applyLook()
    if (!music) return
    if (value) {
      music.currentTime = now() % SONG
      music.play()
      music.fade(0.45, 1.5)
    } else {
      music.stop()
      music.volume = 0
    }
  }
  const checkPlace = () => {
    const p = world.getPlayer()?.position
    if (!p) return
    const here = Math.hypot(p.x - partyCenter.x, p.z - partyCenter.z) < PARTY_RADIUS
    if (here !== atParty) setAtParty(here)
  }

  // fireworks: every client derives the same shell from the time slot
  const rand = (slot, k) => {
    const x = Math.sin(slot * 12.9898 + k * 78.233) * 43758.5453
    return x - Math.floor(x)
  }
  const skyMatrix = app.get('party_center').matrixWorld
  const emit = (opts, at, seconds) => {
    const node = app.create('particles', { loop: false, rate: 0, blending: 'additive', ...opts })
    node.position.copy(at)
    app.add(node)
    setTimeout(() => app.remove(node), seconds * 1000)
  }
  const launch = (slot, finale) => {
    const r = k => rand(slot, k)
    // behind the stage as seen from the dance floor (-V is +Z here), wider in the finale
    const from = new Vector3((r(1) - 0.5) * (finale ? 110 : 70), 0, 42 + r(2) * 30).applyMatrix4(skyMatrix)
    const height = 34 + r(3) * 24
    const color = PARTY_COLORS[Math.floor(r(4) * PARTY_COLORS.length)]
    const inner = PARTY_COLORS[Math.floor(r(5) * PARTY_COLORS.length)]
    const rise = 1.1
    emit({
      shape: ['cone', 0.05, 1, 0], bursts: [{ time: 0, count: 10 }], max: 10, duration: rise,
      speed: `${(height / rise * 0.86).toFixed(1)}~${(height / rise).toFixed(1)}`, life: String(rise), size: '1.4',
      color: '#ffe2a0', alphaOverLife: '0,0.9|0.8,0.7|1,0',
    }, from, rise + 0.3)
    setTimeout(() => {
      const at = new Vector3(from.x, from.y + height, from.z)
      const big = 15 + r(6) * 9
      emit({
        shape: ['sphere', 0.3, 0], bursts: [{ time: 0, count: 120 }], max: 120, duration: 2.4,
        speed: `${(big * 0.94).toFixed(1)}~${big.toFixed(1)}`, life: '1.5~2.2', size: '3', color, emissive: '2',
        force: new Vector3(0, -5, 0), alphaOverLife: '0,1|0.6,0.9|1,0', sizeOverLife: '0,1|1,0.35',
      }, at, 2.6)
      emit({
        shape: ['sphere', 0.3, 0], bursts: [{ time: 0, count: 40 }], max: 40, duration: 2,
        speed: (big * 0.5).toFixed(1), life: '1.1~1.7', size: '2.4', color: inner, emissive: '2',
        force: new Vector3(0, -5, 0), alphaOverLife: '0,1|0.6,0.9|1,0', sizeOverLife: '0,1|1,0.35',
      }, at, 2.2)
      if (props.boom?.url && (atParty || finale)) {
        world.playSound(props.boom.url, { volume: atParty ? 0.22 : 0.08, playbackRate: 0.85 + r(7) * 0.4 })
      }
    }, rise * 1000)
  }
  let lastSlot = null
  const updateFireworks = () => {
    const t = now()
    const since = t - NEW_YEAR
    const finale = since >= 0 && since < FINALE
    const slot = Math.floor(t / (finale ? 0.7 : 4))
    if (slot === lastSlot) return
    lastSlot = slot
    if (!night || (since < 0 && since > -HUSH)) return
    launch(slot, finale)
  }

  // confetti over the dance floor during the finale
  const confetti = PARTY_COLORS.slice(0, 4).map(color => {
    const node = app.create('particles', {
      emitting: false, shape: ['box', 16, 0.5, 16, 1, 'volume', false], direction: 1, rate: 14, max: 90, life: '5', speed: '0.3',
      size: '0.16', color, rotate: '0~360', rotateOverLife: '0,0|1,540', force: new Vector3(0, -0.35, 0),
      velocityLinear: new Vector3(0, -0.6, 0), alphaOverLife: '0,1|0.9,1|1,0',
    })
    node.position.set(partyCenter.x, partyCenter.y + 9, partyCenter.z)
    app.add(node)
    return node
  })

  // lights on the beat
  const discoMats = [mats.Disco1, mats.Disco2, mats.Disco3, mats.Disco4]
  let lastBeat = null
  const updateLights = () => {
    const t = now()
    const beat = Math.floor(t / BEAT)
    if (beat === lastBeat) return
    lastBeat = beat
    const finale = t >= NEW_YEAR && t < NEW_YEAR + FINALE
    discoMats.forEach((list, i) => {
      for (const mat of list) mat.color.set(PARTY_COLORS[(beat + i) % PARTY_COLORS.length]).multiplyScalar((beat + i) % 2 ? 0.75 : 0.32)
    })
    for (const mat of mats.Neon) mat.color.set(finale ? PARTY_COLORS[beat % PARTY_COLORS.length] : beat % 2 ? '#ffd45c' : '#ffbe3a')
    for (const node of confetti) if (node.emitting !== (finale && atParty)) node.emitting = finale && atParty
  }

  const boats = ['boat_main', 'boat_party'].map(id => {
    const node = app.get(id)
    return { node, y: node.position.y, rest: node.quaternion.clone() }
  })
  const discoBall = app.get('disco_ball')
  const zAxis = new Vector3(0, 0, 1)
  const qRoll = new Quaternion()

  // swing motion (synced by network time) + recheck day/night once a minute
  const swingSeat = app.get('swing_seat')
  const swingRest = swingSeat.quaternion.clone()
  const xAxis = new Vector3(1, 0, 0)
  const qSwing = new Quaternion()
  let amp = 0
  let clock = 0
  let placeClock = 0
  app.on('update', dt => {
    if (crossing) updateCrossing(dt)
    placeClock += dt
    if (placeClock > 0.2) {
      placeClock = 0
      checkPlace()
      updateCountdown()
    }
    updateLights()
    updateFireworks()
    const time = world.getTime()
    boats.forEach((boat, i) => {
      boat.node.position.y = boat.y + 0.07 * Math.sin(time * 1.1 + i * 2)
      boat.node.quaternion.copy(boat.rest).multiply(qRoll.setFromAxisAngle(zAxis, 0.035 * Math.sin(time * 0.9 + i)))
    })
    if (atParty) discoBall.rotation.y = time * 0.5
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
