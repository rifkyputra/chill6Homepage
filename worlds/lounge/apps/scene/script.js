// chill6 Lounge scene app (worldkit). Step 3: sky + colour headroom.
// Seats, swing, WIB day/night, door and mirror come in step 5.

// Must match HEADROOM in blender/lounge_colors.py: baked colours are stored divided by it.
const HEADROOM = 2

app.configure(() => [
  { key: 'skyDay', type: 'file', kind: 'texture', label: 'Sky (day)' },
  { key: 'skyNight', type: 'file', kind: 'texture', label: 'Sky (night)' },
])

const sky = app.create('sky')
sky.bg = app.config.skyDay?.url
sky.sunDirection = new Vector3(0.45, -0.7, -0.55).normalize()
sky.sunIntensity = 1.2
sky.fogNear = 260
sky.fogFar = 900
sky.fogColor = '#9fd3f7'
app.add(sky)

if (world.isClient) {
  app.traverse(node => {
    const color = node.material?.color
    if (color) color.setScalar(HEADROOM)
  })
}
