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
const DANCE = ['seat_dance_1', 'seat_dance_2'] // two places facing each other on the pavilion's turning pivot
const SEATS = [
  'seat_bench_1', 'seat_bench_2', 'seat_bench_3', 'seat_bench_4', 'seat_swing',
  'seat_party_1', 'seat_party_2', 'seat_party_3', 'seat_party_4', 'seat_party_5', 'seat_party_6', // tables for two
  'seat_party_7', 'seat_party_8', 'seat_party_9', 'seat_party_10', // the log by the campfire, then the sea-view
  'seat_party_11', 'seat_party_12', // benches
  ...DANCE,
]
const DANCE_EXIT = [0, 0.05, 0.5] // a step back from the partner
const SWING_LOCAL = new Vector3(0, -1.965, 0) // board top, below the pivot (see island_build.py)
const SWING_AMP = 0.38
const SWING_PERIOD = 3.2

// The party is by invitation: chill6.space/lounge/?undangan=<code>. Only this hash of the code is public; the server
// checks it. null opens the party to everyone.
const INVITE_HASH = '1pjp65ebrr6'
const inviteHash = text => {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let r = 0; r < 500; r++) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i) + r
      a = Math.imul(a ^ c, 2654435761)
      b = Math.imul(b ^ c, 1597334677)
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

// New Year party island (party_build.py): reached by teleport from the boat at the main dock
const NEW_YEAR = 1798736400 // 2027-01-01 00:00 WIB, unix seconds
const FINALE = 600 // seconds of fireworks and sky lanterns after midnight
const HUSH = 12 // no fireworks in the last seconds before midnight
const PARTY_RADIUS = 60 // a player this close to the party centre is at the party
const SONG = (128 * 60) / 72 // party.mp3: 32 bars at 72 BPM
const PARTY_COLORS = ['#ffd9a0', '#ff8fb4', '#ffc2d4', '#ffb45c', '#fff0dc']
const PARTY_TOON = [0.5, 0.38, 0.52] // a warmer dusk than NIGHT_TOON, for players on the party island

app.configure(() => [
  { key: 'skyDay', type: 'file', kind: 'texture', label: 'Sky (day)' },
  { key: 'skyNight', type: 'file', kind: 'texture', label: 'Sky (night)' },
  { key: 'avatarCowok', type: 'file', kind: 'avatar', label: 'Avatar Cowok' },
  { key: 'avatarCewek', type: 'file', kind: 'avatar', label: 'Avatar Cewek' },
  { key: 'sit', type: 'file', kind: 'emote', label: 'Sit emote' },
  { key: 'dance', type: 'file', kind: 'emote', label: 'Slow dance emote' },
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

  // invitations: a guest stays invited until the server restarts
  const guests = {} // player id -> true
  const vec = id => new Vector3().setFromMatrixPosition(app.get(id).matrixWorld)
  const center = vec('party_center')
  const mainDock = vec('arrive_main')
  app.on('board', (code, networkId) => {
    const p = playerFor(networkId)
    if (!p) return
    if (INVITE_HASH === null || (typeof code === 'string' && code.length <= 64 && inviteHash(code) === INVITE_HASH)) guests[p.id] = true
    app.send(guests[p.id] ? 'welcome' : 'refused', p.id)
  })
  // anyone who gets there without an invitation is brought back to the main dock
  let guard = 0
  app.on('update', dt => {
    guard += dt
    if (guard < 1) return
    guard = 0
    if (INVITE_HASH === null) return
    for (const p of world.getPlayers()) {
      const at = p.position
      if (!guests[p.id] && Math.hypot(at.x - center.x, at.z - center.z) < PARTY_RADIUS) {
        if (free(p.id)) app.send('seats', seats)
        p.teleport(mainDock, new Euler().setFromRotationMatrix(app.get('arrive_main').matrixWorld, 'YXZ').y)
        app.send('refused', p.id)
      }
    }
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
  const mats = { Toon: [], Glow: [], Outline: [], Neon: [], HeartFx: [] }
  const seen = new Set()
  app.traverse(node => {
    const mat = node.material
    if (!mat || seen.has(mat.id)) return
    seen.add(mat.id)
    mats[mat.name]?.push(mat)
  })

  // Phones: worldkit draws every mesh each frame, on screen or not, so small things on the island you are not on are
  // hidden (what shows from afar stays). Runs after the materials are collected: a hidden mesh has none.
  const FAR = /^(Terrain|PartyTerrain|Sea|House|Torii|tree|pine|sakura|PartySakura|Palm|PavilionLights|RimLights|GateHeart|Big2027)/
  const OWN = /^(swing_seat|heart_fx|sky_lantern)/ // these carry seats or are switched on and off elsewhere
  const details = { main: [], party: [] }
  const middle = new Vector3().setFromMatrixPosition(app.get('party_center').matrixWorld)
  const at = new Vector3()
  app.traverse(node => {
    if (node.name !== 'mesh') return
    const top = /^(\$root|Island)$/.test(node.parent?.id) ? node : node.parent // one mesh per material under a group
    if (FAR.test(top.id) || OWN.test(top.id)) return
    at.setFromMatrixPosition(node.matrixWorld)
    details[Math.hypot(at.x - middle.x, at.z - middle.z) < PARTY_RADIUS ? 'party' : 'main'].push(node)
  })
  const showDetails = party => {
    for (const node of details.main) node.active = !party
    for (const node of details.party) node.active = party
  }
  showDetails(false)

  // WIB time; ?jam=0..23 overrides it for testing
  const wibHour = () => {
    const q = world.getQueryParam('jam')
    if (q !== null && q !== undefined && q !== '' && !isNaN(Number(q))) return Number(q) % 24
    return (Date.now() / 3600000 + 7) % 24
  }
  let night = null
  let look3d = null
  let atParty = false
  const applyLook = () => {
    const h = wibHour()
    const isNight = atParty || h < 6 || h >= 18 // the party island is always at night
    const next = atParty ? 'party' : isNight ? 'night' : 'day'
    if (next === look3d) return
    look3d = next
    night = isNight
    const t = atParty ? PARTY_TOON : night ? NIGHT_TOON : [1, 1, 1]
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
        emote: DANCE.includes(mine) ? props.dance?.url : props.sit?.url,
        cancellable: true,
        exit: DANCE.includes(mine) ? DANCE_EXIT : EXIT,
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
      label: DANCE.includes(id) ? 'Dansa berdua' : 'Duduk',
      distance: DANCE.includes(id) ? 3 : 2.2,
      duration: 0.3,
      onTrigger: () => app.send('sit', id),
    })
    action.position.y = DANCE.includes(id) ? 1.1 : 0.25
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

  const inviteCode = world.getQueryParam('undangan') || ''
  const invited = INVITE_HASH === null || inviteHash(inviteCode) === INVITE_HASH // for the texts only; the server decides

  // signs at the docks and the countdown sign behind the pavilion
  const mainSign = signUI('sign_main', 430, 116)
  mainSign.add(text('MALAM TAHUN BARU 2027', 30, '#ffc9a0', { margin: 4 }))
  const mainSignInfo = text('', 23, '#ffffff', { margin: 4 })
  mainSign.add(mainSignInfo)
  const partySign = signUI('sign_party', 430, 116)
  partySign.add(text('PULANG KE LOUNGE', 32, '#ffc9a0', { margin: 4 }))
  partySign.add(text('Naik perahu di dermaga', 23, '#ffffff', { margin: 4 }))
  for (const [id, value, color] of [
    ['sign_main', 'CHILL6 LOUNGE', '#ffc9a0'],
    ['sign_party', 'SELAMAT DATANG!', '#ff8ac0'],
  ]) {
    const back = signUI(id, 430, 116) // the side facing the sea
    back.position.z = -0.24
    back.rotation.y = Math.PI
    back.add(text(value, 40, color))
  }
  const board = signUI('party_board', 540, 196)
  const boardTitle = text('', 26, '#ff9fc0', { margin: 4 })
  const boardTime = text('', 78, '#ffd9a0', { margin: 9 })
  const boardNote = text('', 21, '#ffffff', { margin: 4 })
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
  const showCrossing = screenText(340, 70, 24, 0.38)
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
    const title = left > 0 ? 'MENUJU 2027, BERSAMAMU' : 'SELAMAT TAHUN BARU'
    if (boardTitle.value !== title) {
      boardTitle.value = title
      boardNote.value = left > 0 ? 'Tengah malam WIB' : 'Untuk kita, dan tahun yang hangat'
    }
    // each text change redraws a sign, so only the sign on this island ticks
    const time = left > 0 ? clockText(left) : '2027'
    if (atParty && boardTime.value !== time) boardTime.value = time
    if (atParty) return
    const info = !invited ? 'Khusus tamu undangan' : left > 0 ? `${clockText(left)} lagi · naik perahu` : 'Naik perahu di dermaga'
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
  const boatAction = (id, label, onTrigger) => {
    const action = app.create('action', { label, distance: 4.5, duration: 0.5, onTrigger })
    app.get(id).add(action)
  }
  boatAction('board_main', invited ? 'Berlayar ke pulau kita' : 'Khusus undangan', () => app.send('board', inviteCode))
  boatAction('board_party', 'Pulang ke Lounge', () => cross('arrive_main', 'Berlayar pulang...'))
  app.on('welcome', id => {
    if (id === world.getPlayer()?.id) cross('arrive_party', 'Berlayar berdua, menuju 2027...')
  })
  let noteTimer = 0
  app.on('refused', id => {
    if (id !== world.getPlayer()?.id) return
    showCrossing('Malam ini khusus tamu undangan')
    noteTimer = 3.5
  })

  // music: in step with the shared clock, only at the party
  const music = props.music?.url
    ? app.create('audio', { src: props.music.url, loop: true, spatial: false, group: 'music', volume: 0 })
    : null
  if (music) app.add(music)
  const setAtParty = value => {
    atParty = value
    applyLook()
    showDetails(value)
    if (!music) return
    if (value) {
      music.currentTime = now() % SONG
      music.play()
      music.fade(0.5, 3)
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
    // over the open sea behind the letters (-V is +Z here), wider in the finale
    const from = new Vector3((r(1) - 0.5) * (finale ? 100 : 60), 0, 50 + r(2) * 30).applyMatrix4(skyMatrix)
    const height = 26 + r(3) * 22
    const color = PARTY_COLORS[Math.floor(r(4) * PARTY_COLORS.length)]
    const rise = 1.3
    emit({
      shape: ['cone', 0.05, 1, 0], bursts: [{ time: 0, count: 8 }], max: 8, duration: rise,
      speed: `${(height / rise * 0.88).toFixed(1)}~${(height / rise).toFixed(1)}`, life: String(rise), size: '1.1',
      color: '#ffe2a0', alphaOverLife: '0,0.7|0.8,0.5|1,0',
    }, from, rise + 0.3)
    setTimeout(() => {
      const at = new Vector3(from.x, from.y + height, from.z)
      const big = 11 + r(6) * 6
      // a slow golden willow: long life, gentle fall
      emit({
        shape: ['sphere', 0.3, 0], bursts: [{ time: 0, count: 110 }], max: 110, duration: 3.4,
        speed: `${(big * 0.8).toFixed(1)}~${big.toFixed(1)}`, life: '2.2~3.2', size: '2.2', color, emissive: '1.8',
        force: new Vector3(0, -3.2, 0), alphaOverLife: '0,1|0.5,0.8|1,0', sizeOverLife: '0,1|1,0.3',
      }, at, 3.8)
      if (props.boom?.url && finale) {
        world.playSound(props.boom.url, { volume: atParty ? 0.1 : 0.04, playbackRate: 0.65 + r(7) * 0.2 })
      }
    }, rise * 1000)
  }
  let lastSlot = null
  const updateFireworks = () => {
    const t = now()
    const since = t - NEW_YEAR
    const finale = since >= 0 && since < FINALE
    const slot = Math.floor(t / (finale ? 1.6 : 11))
    if (slot === lastSlot) return
    lastSlot = slot
    if (!night || (since < 0 && since > -HUSH)) return
    launch(slot, finale)
  }

  // rose petals drifting over the pavilion, more of them in the finale
  const petals = ['#ff8fb4', '#ffc2d4', '#e0506e'].map(color => {
    const node = app.create('particles', {
      emitting: false, shape: ['box', 11, 0.5, 11, 1, 'volume', false], direction: 1, rate: 3, max: 80, life: '8', speed: '0.25',
      size: '0.13', color, rotate: '0~360', rotateOverLife: '0,0|1,300', velocityLinear: new Vector3(0.12, -0.75, 0),
      alphaOverLife: '0,0|0.1,1|0.85,1|1,0',
    })
    node.position.set(partyCenter.x, partyCenter.y + 6.2, partyCenter.z)
    app.add(node)
    return node
  })
  // campfire and fireflies, only while someone is here to see them
  const ambience = [
    app.create('particles', {
      emitting: false, shape: ['cone', 0.22, 1, 8], rate: 20, max: 40, life: '0.6~1.1', speed: '0.9~1.5', size: '0.34',
      color: '#ffb04a', blending: 'additive', emissive: '1.6', alphaOverLife: '0,0.9|0.6,0.6|1,0', sizeOverLife: '0,1|1,0.2',
    }),
    app.create('particles', {
      emitting: false, shape: ['box', 34, 2.4, 34, 1, 'volume', false], direction: 1, rate: 4, max: 32, life: '5~8', speed: '0.15~0.35',
      size: '0.17', color: '#ffe48f', blending: 'additive', emissive: '1.8', alphaOverLife: '0,0|0.2,1|0.45,0.15|0.7,1|1,0',
    }),
  ]
  ambience[0].position.copy(worldPos('campfire'))
  ambience[1].position.set(partyCenter.x, partyCenter.y + 1.6, partyCenter.z)
  for (const node of ambience) app.add(node)
  const isFinale = () => now() >= NEW_YEAR && now() < NEW_YEAR + FINALE

  // glow of the 2027 letters and the gate heart: a slow breath
  const updateLights = () => {
    const breath = 0.86 + 0.14 * Math.sin(now() * 1.3)
    for (const mat of mats.Neon) mat.color.set('#ffb3a7').multiplyScalar(breath * 1.15)
    const finale = isFinale()
    for (const node of ambience) if (node.emitting !== atParty) node.emitting = atParty
    for (const node of petals) {
      if (node.emitting !== atParty) node.emitting = atParty
      if (node.rate !== (finale ? 10 : 3)) node.rate = finale ? 10 : 3
    }
  }

  // sky lanterns rise from the sea behind the letters, deterministic like the fireworks
  const ease = x => 1 - (1 - x) * (1 - x)
  const lanterns = Array.from({ length: 12 }, (_, i) => app.get(`sky_lantern_${i + 1}`)).map((node, i) => ({
    node, i, x: node.position.x, z: node.position.z, y: node.position.y, on: null,
  }))
  const updateLanterns = () => {
    const t = now()
    const finale = isFinale()
    for (const l of lanterns) {
      const period = 64
      const phase = (t + (l.i * period) / 12) % period
      const on = !!night && (finale || l.i % 3 === 0)
      if (on !== l.on) {
        l.on = on
        l.node.active = on
      }
      if (!on) continue
      l.node.position.set(l.x + Math.sin(t * 0.21 + l.i) * 2.2, l.y + 6 + phase * 0.75, l.z + phase * 0.35 + Math.cos(t * 0.17 + l.i) * 1.5)
      l.node.scale.setScalar(Math.min(1, phase / 4, (period - phase) / 8))
    }
  }

  // the heart firework: every 45 s, every 12 s in the finale
  const heart = app.get('heart_fx')
  heart.active = false
  let heartOn = false
  const updateHeart = () => {
    const t = now()
    const left = NEW_YEAR - t
    const age = left <= 0 ? -left % (isFinale() ? 12 : 45) : (45 - (left % 45)) % 45
    const on = !!night && age < 4.2 && !(left > 0 && left < HUSH)
    if (on !== heartOn) {
      heartOn = on
      heart.active = on
      if (on && atParty && props.boom?.url) world.playSound(props.boom.url, { volume: 0.08, playbackRate: 0.6 })
    }
    if (!on) return
    heart.scale.setScalar(Math.max(0.02, 0.62 * ease(Math.min(1, age / 1.1)) + age * 0.015))
    const fade = age < 2.4 ? 1 : Math.max(0, 1 - (age - 2.4) / 1.8)
    for (const mat of mats.HeartFx) {
      mat.color.set('#ff9dbd').multiplyScalar(fade * 1.15)
      mat.color.r += 0.018 * (1 - fade) // towards the night sky, not black
      mat.color.g += 0.022 * (1 - fade)
      mat.color.b += 0.1 * (1 - fade)
    }
  }

  const boats = ['boat_main', 'boat_party'].map(id => {
    const node = app.get(id)
    return { node, y: node.position.y, rest: node.quaternion.clone() }
  })
  const dancePivot = app.get('dance_pivot')
  const yAxis = new Vector3(0, 1, 0)
  const pivotRest = dancePivot.quaternion.clone()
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
    if (noteTimer > 0 && (noteTimer -= dt) <= 0 && !crossing) showCrossing('')
    updateLights()
    updateFireworks()
    updateLanterns()
    updateHeart()
    const time = world.getTime()
    boats.forEach((boat, i) => {
      boat.node.position.y = boat.y + 0.07 * Math.sin(time * 1.1 + i * 2)
      boat.node.quaternion.copy(boat.rest).multiply(qRoll.setFromAxisAngle(zAxis, 0.035 * Math.sin(time * 0.9 + i)))
    })
    // the couple turns once every 40 s
    if (atParty) dancePivot.quaternion.copy(pivotRest).multiply(qRoll.setFromAxisAngle(yAxis, (time / 40) * Math.PI * 2))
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
