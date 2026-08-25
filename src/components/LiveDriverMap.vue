<!--
  LiveDriverMap — presentational Leaflet map for the admin Driver Tracking page.

  CONTRACT
  ────────
  props
    drivers          Array<{ id, name, state, lat, lng, ago, trail }>
                     · state  : 'moving' | 'idle' | 'stale' | 'offline'
                     · lat/lng: Number | null  (rows without coords are skipped on the map)
                     · ago    : String  — pre-formatted "5m ago" text for the tooltip
                     · trail  : Array<[lat, lng]> — oldest → newest, optional
    selectedDriverId String | null — the page owns selection; the map only reflects it
    trails           Boolean — draw breadcrumb polylines

  emits
    select(driverId) — a marker was clicked

  exposed methods (call via a template ref)
    fitAll()          — fitBounds over every driver with coordinates (padding 46, maxZoom 12)
    focusDriver(id)   — setView on that driver at zoom 13
    invalidate()      — invalidateSize(), e.g. after the container resizes or a tab flip

  The component fetches nothing: the page already loads driver_presence and
  gps_breadcrumbs, so all state lives there and this stays a pure renderer.
-->
<template>
  <div class="jlr-fleet-map">
    <div ref="mapContainer" class="jlr-fleet-map__canvas"></div>

    <!-- Loading / empty overlays -->
    <div v-if="!mapReady" class="jlr-fleet-map__veil">
      <div class="jlr-fleet-map__veil-text">Loading map…</div>
    </div>
    <div v-else-if="!plottable.length" class="jlr-fleet-map__veil">
      <div class="jlr-fleet-map__veil-text">
        No driver is reporting a GPS position right now.
      </div>
    </div>

    <!-- Legend -->
    <div class="jlr-fleet-map__legend">
      <div v-for="item in legend" :key="item.state" class="jlr-fleet-map__legend-row">
        <span class="jlr-fleet-map__legend-dot" :style="{ background: item.color }"></span>
        <span>{{ item.label }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'

const props = defineProps({
  drivers: { type: Array, default: () => [] },
  selectedDriverId: { type: String, default: null },
  trails: { type: Boolean, default: true }
})

const emit = defineEmits(['select'])

/* Shared state palette — kept in sync with DriverTracking.vue */
const STATE_COLOR = {
  moving: '#4ade80',
  idle: '#60a5fa',
  stale: '#fbbf24',
  offline: '#f87171'
}
const STATE_SHORT = {
  moving: 'Moving',
  idle: 'Idle',
  stale: 'Stale',
  offline: 'Offline'
}
const legend = [
  { state: 'moving', label: 'Moving', color: STATE_COLOR.moving },
  { state: 'idle', label: 'Idle at stop', color: STATE_COLOR.idle },
  { state: 'stale', label: 'Stale GPS', color: STATE_COLOR.stale },
  { state: 'offline', label: 'Offline', color: STATE_COLOR.offline }
]

const mapContainer = ref(null)
const mapReady = ref(false)

let map = null
let layer = null
let resizeObserver = null
let pendingFocusId = null // focusDriver() called before Leaflet finished loading
let didInitialFit = false // frame the fleet once, the first time positions land

const plottable = computed(() =>
  props.drivers.filter(d => Number.isFinite(d?.lat) && Number.isFinite(d?.lng))
)

const reduceMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const colorFor = (state) => STATE_COLOR[state] || STATE_COLOR.offline

/* -- Road snapping (OSRM match) ------------------------------------------
   Breadcrumbs are 30s GPS samples, so raw trails cut straight across
   blocks. OSRM's public match service snaps the trace to the road network
   and also gives us a road-snapped position for the pin. Results are
   cached per trail signature; any failure (offline, rate limit, no match)
   falls back silently to the raw straight-line trail. */
const OSRM_BASE = 'https://router.project-osrm.org/match/v1/driving/'
const MAX_MATCH_POINTS = 60
const roadTrails = ref({})            // driverId -> { key, line, snappedPos } | { key, line: null }
const matchInFlight = new Set()

const trailKey = (driver) => {
  const t = driver.trail || []
  if (t.length < 2) return null
  const a = t[0], z = t[t.length - 1]
  return `${driver.id}|${t.length}|${a[0]},${a[1]}|${z[0]},${z[1]}`
}

const snapTrailToRoads = async (driver) => {
  const key = trailKey(driver)
  if (!key) return
  const existing = roadTrails.value[driver.id]
  if (existing && existing.key === key) return
  if (matchInFlight.has(key)) return
  matchInFlight.add(key)

  try {
    const pts = (driver.trail || []).slice(-MAX_MATCH_POINTS)
    const coords = pts.map(([lat, lng]) => `${lng},${lat}`).join(';')
    const radiuses = pts.map(() => '30').join(';')
    const url = `${OSRM_BASE}${coords}?overview=full&geometries=geojson&radiuses=${radiuses}&tidy=true`

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) throw new Error(`OSRM ${res.status}`)

    const data = await res.json()
    if (data.code !== 'Ok' || !data.matchings?.length) throw new Error(data.code || 'NoMatch')

    const line = data.matchings.flatMap(m =>
      (m.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng])
    )
    const lastSnapped = [...(data.tracepoints || [])].reverse().find(tp => tp?.location)
    const snappedPos = lastSnapped ? [lastSnapped.location[1], lastSnapped.location[0]] : null

    roadTrails.value = {
      ...roadTrails.value,
      [driver.id]: { key, line: line.length > 1 ? line : null, snappedPos }
    }
  } catch (err) {
    // Negative-cache this exact trail so we don't hammer OSRM; the key
    // changes as new breadcrumbs arrive, which retries naturally.
    roadTrails.value = { ...roadTrails.value, [driver.id]: { key, line: null, snappedPos: null } }
  } finally {
    matchInFlight.delete(key)
  }
}

const refreshRoadTrails = () => {
  props.drivers.forEach(d => { snapTrailToRoads(d) })
}

/* ── Map lifecycle ───────────────────────────────────────────────────────── */
const initializeMap = () => {
  if (!mapContainer.value || map) return

  map = window.L.map(mapContainer.value, {
    zoomControl: true,
    preferCanvas: true
  }).setView([14.5995, 120.9842], 11)

  window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd',
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap &copy; CARTO'
  }).addTo(map)

  layer = window.L.layerGroup().addTo(map)
  mapReady.value = true

  render()

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => map && map.invalidateSize())
    resizeObserver.observe(mapContainer.value)
  }
}

const loadLeaflet = () => {
  if (window.L) {
    initializeMap()
    return
  }

  if (!document.querySelector('link[data-leaflet-css]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
    link.setAttribute('data-leaflet-css', '')
    document.head.appendChild(link)
  }

  let script = document.querySelector('script[data-leaflet-js]')
  if (script) {
    script.addEventListener('load', initializeMap)
    return
  }

  script = document.createElement('script')
  script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
  script.setAttribute('data-leaflet-js', '')
  script.onload = initializeMap
  script.onerror = () => console.error('Failed to load Leaflet from unpkg')
  document.head.appendChild(script)
}

/* ── Drawing ─────────────────────────────────────────────────────────────── */
const render = () => {
  if (!map || !layer) return
  layer.clearLayers()

  const L = window.L

  props.drivers.forEach(driver => {
    const selected = driver.id === props.selectedDriverId
    const color = colorFor(driver.state)

    // Breadcrumb trail - road-matched when OSRM gave us one, raw otherwise
    const matched = roadTrails.value[driver.id]
    const trailLine = (matched && matched.line) || driver.trail
    if (props.trails && Array.isArray(trailLine) && trailLine.length > 1) {
      L.polyline(trailLine, {
        color,
        weight: selected ? 3 : 2,
        opacity: selected ? 0.75 : 0.3,
        dashArray: driver.state === 'offline' ? '4 6' : undefined
      }).addTo(layer)
    }

    if (!Number.isFinite(driver.lat) || !Number.isFinite(driver.lng)) return
    // Pin sits on the road when the matcher snapped the latest point
    const pos = (matched && matched.snappedPos) || [driver.lat, driver.lng]

    // Halo behind the selected driver
    if (selected) {
      L.circleMarker(pos, {
        radius: 17,
        color,
        weight: 1,
        opacity: 0.35,
        fillColor: color,
        fillOpacity: 0.12,
        interactive: false
      }).addTo(layer)
    }

    const marker = L.circleMarker(pos, {
      radius: selected ? 9 : 7,
      color: '#07090b',
      weight: 2.5,
      opacity: 1,
      fillColor: color,
      fillOpacity: selected ? 1 : 0.82
    }).addTo(layer)

    const label = STATE_SHORT[driver.state] || 'Offline'
    marker.bindTooltip(`${driver.name} · ${label} · ${driver.ago || 'unknown'}`, {
      direction: 'top',
      offset: [0, -10]
    })

    marker.on('click', () => emit('select', driver.id))
  })

  if (pendingFocusId) {
    const queued = pendingFocusId
    pendingFocusId = null
    didInitialFit = true
    focusDriver(queued)
  } else if (!didInitialFit && plottable.value.length) {
    didInitialFit = true
    fitAll()
  }
}

/* ── Exposed controls ────────────────────────────────────────────────────── */
const fitAll = () => {
  if (!map || !plottable.value.length) return
  const bounds = window.L.latLngBounds(plottable.value.map(d => [d.lat, d.lng]))
  map.fitBounds(bounds, { padding: [46, 46], maxZoom: 12 })
}

const focusDriver = (driverId) => {
  if (!map) {
    pendingFocusId = driverId
    return
  }
  const driver = plottable.value.find(d => d.id === driverId)
  if (!driver) return
  map.setView([driver.lat, driver.lng], 13, { animate: !reduceMotion() })
}

const invalidate = () => {
  if (!map) return
  nextTick(() => map.invalidateSize())
}

defineExpose({ fitAll, focusDriver, invalidate })

/* ── Reactivity ──────────────────────────────────────────────────────────── */
watch(() => props.drivers, () => { refreshRoadTrails(); render() }, { deep: true })
watch(roadTrails, render)
watch(() => props.selectedDriverId, render)
watch(() => props.trails, render)

onMounted(() => { loadLeaflet(); refreshRoadTrails() })

onUnmounted(() => {
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  if (map) {
    map.remove()
    map = null
    layer = null
  }
})
</script>

<style scoped>
.jlr-fleet-map {
  position: absolute;
  inset: 0;
  font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.jlr-fleet-map__canvas {
  position: absolute;
  inset: 0;
  background: #0d1117;
}

.jlr-fleet-map__veil {
  position: absolute;
  inset: 0;
  z-index: 450;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  pointer-events: none;
  background: rgba(13, 17, 23, .55);
}

.jlr-fleet-map__veil-text {
  max-width: 260px;
  text-align: center;
  font-size: 12.5px;
  color: rgba(255, 255, 255, .5);
}

.jlr-fleet-map__legend {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 500;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 13px;
  border-radius: 12px;
  background: rgba(7, 9, 11, .82);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, .1);
}

.jlr-fleet-map__legend-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: rgba(255, 255, 255, .68);
  white-space: nowrap;
}

.jlr-fleet-map__legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: none;
}
</style>

<!-- Leaflet chrome. Not scoped (Leaflet builds these nodes itself), but every
     selector is namespaced under .jlr-fleet-map so RouteViewer's map is untouched. -->
<style>
.jlr-fleet-map .leaflet-container {
  width: 100%;
  height: 100%;
  background: #0d1117;
  font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.jlr-fleet-map .leaflet-control-zoom a {
  background: #151b21 !important;
  color: #e5e7eb !important;
  border-color: rgba(255, 255, 255, .12) !important;
}

.jlr-fleet-map .leaflet-control-zoom a:hover {
  background: #1f272e !important;
}

.jlr-fleet-map .leaflet-control-attribution {
  background: rgba(7, 9, 11, .7) !important;
  color: rgba(255, 255, 255, .35) !important;
  font-size: 10px !important;
}

.jlr-fleet-map .leaflet-control-attribution a {
  color: rgba(255, 255, 255, .5) !important;
}

.jlr-fleet-map .leaflet-tooltip {
  background: rgba(7, 9, 11, .92);
  border: 1px solid rgba(255, 255, 255, .14);
  border-radius: 8px;
  color: #fff;
  font-size: 11.5px;
  font-weight: 600;
  box-shadow: none;
  padding: 5px 9px;
}

.jlr-fleet-map .leaflet-tooltip-top::before {
  border-top-color: rgba(255, 255, 255, .14);
}

@media (prefers-reduced-motion: reduce) {
  .jlr-fleet-map .leaflet-fade-anim .leaflet-tile,
  .jlr-fleet-map .leaflet-zoom-anim .leaflet-zoom-animated {
    transition: none !important;
  }
}
</style>
