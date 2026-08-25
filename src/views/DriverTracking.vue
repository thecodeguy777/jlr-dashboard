<template>
  <div class="fleet min-h-screen text-white pb-8">
    <!-- ───────────────────────── Sticky header ───────────────────────── -->
    <header class="fleet-header sticky top-0 z-30">
      <div class="flex flex-wrap items-center gap-3 px-4 pt-3.5 pb-3">
        <div class="flex flex-col gap-0.5 mr-auto min-w-[150px]">
          <div class="text-[11px] font-semibold tracking-[.14em] uppercase text-white/40">JLR · Fleet</div>
          <h1 class="text-[18px] font-bold tracking-[-.01em] leading-tight">Driver Tracking</h1>
        </div>

        <!-- Health pill -->
        <div class="health-pill" :style="{ background: health.bg, borderColor: health.border }" role="status"
          :aria-label="`${health.title}. ${health.sub}`">
          <span class="health-dot" aria-hidden="true">
            <span class="health-dot__core" :style="{ background: health.dot }"></span>
            <span class="health-dot__ring" :style="{ background: health.dot }"></span>
          </span>
          <span class="flex flex-col gap-px">
            <span class="text-[12.5px] font-bold whitespace-nowrap" :style="{ color: health.color }">
              {{ health.title }}
            </span>
            <span class="text-[11px] text-white/40 whitespace-nowrap">{{ health.sub }}</span>
          </span>
        </div>

        <button type="button" class="ghost-btn" :disabled="loading" @click="handleRefresh">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M23 4v6h-6M1 20v-6h6" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          {{ refreshLabel }}
        </button>

        <button type="button" class="cta-green" @click="exportCsv">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
          </svg>
          Export CSV
        </button>
      </div>

      <!-- Tab pills -->
      <nav class="nb flex items-center gap-2 px-4 pb-3 overflow-x-auto" aria-label="Driver tracking sections">
        <button v-for="tab in tabs" :key="tab.key" type="button" class="tab-pill"
          :class="selectedTab === tab.key ? 'is-on' : ''" :aria-pressed="selectedTab === tab.key"
          @click="selectTab(tab.key)">
          {{ tab.label }}
          <span class="tab-count mono" :class="[selectedTab === tab.key ? 'is-on' : '', tab.count ? '' : 'is-zero']">
            {{ tab.count }}
          </span>
        </button>
      </nav>
    </header>

    <div class="flex flex-col gap-3.5 p-4">

      <!-- ───────────────────────── Alert strip ───────────────────────── -->
      <section v-if="activeAlerts.length" class="alert-strip" aria-label="Fleet alerts">
        <div class="alert-strip__head">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#f87171" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <div class="text-[13.5px] font-bold text-[#fca5a5] mr-auto">
            {{ activeAlerts.length }} issue{{ activeAlerts.length === 1 ? '' : 's' }} to resolve
          </div>
          <div class="text-[11.5px] text-white/40">Oldest {{ alertOldest }}</div>
        </div>

        <div v-for="alert in visibleAlerts" :key="alert.key" class="alert-row">
          <div class="flex flex-col gap-0.5 min-w-[190px] mr-auto">
            <div class="text-[13px] font-semibold text-white">{{ alert.title }}</div>
            <div class="mono text-[11.5px] text-white/45">{{ alert.detail }}</div>
          </div>
          <div class="who-chip">
            <span class="w-1.5 h-1.5 rounded-full flex-none" :style="{ background: alert.dot }"></span>
            <span class="text-[11.5px] font-semibold text-white/70">{{ alert.who }}</span>
          </div>
          <div class="mono text-[11.5px] text-white/35 whitespace-nowrap">{{ alert.when }}</div>
          <button type="button" class="mini-btn" @click="focusDriver(alert.driverId)">Show on map</button>
          <button type="button" class="mini-btn is-quiet" @click="dismissAlert(alert.key)">Dismiss</button>
        </div>

        <div v-if="hiddenAlertCount" class="alert-more">
          +{{ hiddenAlertCount }} more issue{{ hiddenAlertCount === 1 ? '' : 's' }} not shown
        </div>
      </section>

      <!-- ───────────────────────── KPI grid ───────────────────────── -->
      <div class="grid gap-3" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
        <div v-for="kpi in kpis" :key="kpi.label" class="card flex flex-col gap-2 p-3.5 min-h-[94px]"
          :style="kpi.border ? { borderColor: kpi.border } : null">
          <div class="text-[10.5px] font-semibold tracking-[.11em] uppercase text-white/40 leading-[1.3]">
            {{ kpi.label }}
          </div>
          <div class="flex items-baseline gap-1.5 flex-wrap">
            <div class="mono text-[22px] font-bold leading-none" :style="{ color: kpi.color }">{{ kpi.value }}</div>
            <div v-if="kpi.unit" class="text-[12px] font-semibold text-white/30">{{ kpi.unit }}</div>
          </div>
          <div class="mt-auto text-[11.5px] text-white/40 leading-[1.35]">{{ kpi.sub }}</div>
        </div>
      </div>

      <!-- ───────────────── Live map + driver column ───────────────── -->
      <div v-if="selectedTab === 'live'" class="flex flex-wrap gap-3.5 items-stretch">

        <!-- Map card -->
        <section class="card map-card">
          <div class="map-card__head">
            <div class="flex flex-col gap-0.5 mr-auto min-w-0">
              <h2 class="text-[14.5px] font-bold">Live positions</h2>
              <div class="mono text-[11.5px] text-white/40">{{ mapMeta }}</div>
            </div>
            <button type="button" class="mini-btn" :class="showTrails ? 'is-on' : ''" :aria-pressed="showTrails"
              @click="showTrails = !showTrails">
              Trails {{ showTrails ? 'on' : 'off' }}
            </button>
            <button type="button" class="mini-btn" @click="fitAll">Fit all</button>
          </div>
          <div class="map-canvas">
            <LiveDriverMap ref="mapRef" :drivers="mapDrivers" :selected-driver-id="selectedDriverId"
              :trails="showTrails" @select="selectDriver" />
          </div>
        </section>

        <!-- Drivers column -->
        <section class="drivers-col">
          <div class="flex items-baseline justify-between gap-2.5 px-0.5">
            <h2 class="text-[14.5px] font-bold">Drivers</h2>
            <div class="text-[11.5px] text-white/35">Sorted by attention needed</div>
          </div>

          <div v-if="!fleet.length" class="card p-4 text-[12.5px] text-white/40">
            No driver has reported in yet today.
          </div>

          <div v-for="driver in fleet" :key="driver.id" class="driver-card"
            :style="{ background: driver.cardBg, borderColor: driver.cardBorder }">
            <button type="button" class="driver-card__head" :aria-expanded="selectedDriverId === driver.id"
              @click="selectDriver(driver.id)">
              <span class="w-[9px] h-[9px] rounded-full flex-none" :style="{ background: driver.color }"></span>
              <span class="flex flex-col gap-0.5 mr-auto min-w-0 text-left">
                <span class="text-[14.5px] font-bold text-white truncate">{{ driver.name }}</span>
                <span class="mono text-[11.5px] text-white/40 truncate">{{ driver.line }}</span>
              </span>
              <span class="flex flex-col items-end gap-[3px] flex-none">
                <span class="text-[11px] font-bold uppercase" :style="{ color: driver.color }">{{ driver.stateLabel
                  }}</span>
                <span class="mono text-[11px] text-white/30">{{ driver.ago }}</span>
              </span>
            </button>

            <div v-if="selectedDriverId === driver.id" class="flex flex-col gap-3 px-3.5 pb-3.5">
              <div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(94px,1fr))">
                <div v-for="vital in driver.vitals" :key="vital.label" class="vital"
                  :style="vital.border ? { borderColor: vital.border } : null">
                  <div class="text-[10px] font-semibold uppercase text-white/35">{{ vital.label }}</div>
                  <div class="mono text-[13px] font-bold" :style="{ color: vital.color }">{{ vital.value }}</div>
                </div>
              </div>

              <div class="today-row">
                <span class="text-[11.5px] text-white/45 mr-auto">Today</span>
                <span class="mono text-[12.5px] font-semibold text-white/80">{{ driver.today }}</span>
              </div>

              <div class="flex flex-wrap gap-2">
                <button type="button" class="mini-btn flex-1 min-w-[104px] justify-center"
                  @click="focusDriver(driver.id)">Center on map</button>
                <button type="button" class="mini-btn flex-1 min-w-[104px] justify-center"
                  @click="viewDriverRoute(driver.id, 'today')">Route</button>
                <button type="button" class="cta-green flex-1 min-w-[104px] justify-center"
                  @click="openComposer(driver.id)">Message</button>
              </div>

              <!-- Inline message composer (replaces the old prompt()) -->
              <div v-if="composerDriverId === driver.id" class="composer">
                <label class="text-[11px] font-semibold uppercase tracking-[.08em] text-white/40"
                  :for="`msg-${driver.id}`">Message to {{ driver.name }}</label>
                <input :id="`msg-${driver.id}`" v-model="composerText" type="text" class="composer__input"
                  placeholder="Type a message…" maxlength="240" @keyup.enter="submitComposer(driver.id)" />
                <div class="flex gap-2">
                  <button type="button" class="cta-green flex-1 justify-center" :disabled="!composerText.trim() || sendingMessage"
                    @click="submitComposer(driver.id)">
                    {{ sendingMessage ? 'Sending…' : 'Send' }}
                  </button>
                  <button type="button" class="mini-btn" @click="closeComposer">Cancel</button>
                </div>
                <p v-if="composerNotice" class="text-[11.5px]" :style="{ color: composerNoticeColor }">
                  {{ composerNotice }}
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- ───────────────────────── Data tables ───────────────────────── -->
      <div v-else class="card overflow-hidden">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-4 border-b"
          style="border-color:rgba(255,255,255,.07)">
          <h2 class="text-[14.5px] font-bold">
            <span v-if="selectedTab === 'logs'">Recent action logs</span>
            <span v-else-if="selectedTab === 'breadcrumbs'">GPS breadcrumbs · 30s intervals</span>
            <span v-else-if="selectedTab === 'geofences'">Geofence entry / exit events</span>
          </h2>
          <div v-if="stats.unsyncedLogs > 0" class="sync-badge mono">
            {{ stats.unsyncedLogs }} pending sync
          </div>
        </div>

        <!-- Action logs -->
        <div v-if="selectedTab === 'logs'">
          <!-- Mobile: cards -->
          <div class="md:hidden flex flex-col gap-3 p-4">
            <div v-for="log in visibleLogCards" :key="log.id" class="log-card">
              <div class="flex items-start justify-between gap-3 mb-3">
                <div class="flex flex-col gap-0.5 min-w-0">
                  <div class="text-[14px] font-semibold text-white truncate">
                    {{ log.drivers?.name || 'Unknown driver' }}
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="w-1.5 h-1.5 rounded-full flex-none"
                      :style="{ background: actionColor(log.action_type) }"></span>
                    <span class="text-[12.5px] font-semibold" :style="{ color: actionColor(log.action_type) }">
                      {{ getActionTitle(log.action_type) }}
                    </span>
                  </div>
                </div>
                <div class="flex flex-col items-end gap-1.5 flex-none">
                  <div class="mono text-[11px] text-white/35">{{ formatDateTime(log.timestamp) }}</div>
                  <div class="w-2 h-2 rounded-full"
                    :style="{ background: log.synced ? '#4ade80' : '#fbbf24' }"
                    :title="log.synced ? 'Synced' : 'Pending sync'"></div>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div class="flex flex-col gap-1">
                  <div class="cell-label">Location</div>
                  <div v-if="log.latitude && log.longitude" class="mono text-[11.5px] text-white/80">
                    {{ log.latitude.toFixed(4) }}, {{ log.longitude.toFixed(4) }}
                  </div>
                  <div v-else class="text-[11.5px] text-[#f87171]">No GPS data</div>
                  <button v-if="log.latitude && log.longitude" type="button" class="link-btn" @click="showOnMap(log)">
                    View on map
                  </button>
                </div>

                <div class="flex flex-col gap-1">
                  <div class="cell-label">Accuracy</div>
                  <span v-if="log.gps_accuracy" class="chip mono" :style="accuracyTint(log.gps_accuracy)">
                    {{ Math.round(log.gps_accuracy) }}m
                  </span>
                  <span v-else class="text-[11.5px] text-white/30">No GPS</span>
                </div>

                <div class="flex flex-col gap-1">
                  <div class="cell-label">Device</div>
                  <div class="mono text-[11.5px] text-white/75">Battery {{ log.battery_level ?? '—' }}%</div>
                  <div class="text-[11.5px] text-white/50">Signal {{ log.signal_status || 'Unknown' }}</div>
                </div>

                <div class="flex flex-col gap-1">
                  <div class="cell-label">Status</div>
                  <div v-if="getLogWarnings(log).length" class="flex flex-col gap-1">
                    <div v-for="warning in getLogWarnings(log)" :key="warning" class="text-[11.5px] text-[#fca5a5]">
                      {{ warning }}
                    </div>
                  </div>
                  <span v-else class="text-[11.5px] text-[#86efac]">OK</span>
                </div>
              </div>

              <div v-if="log.note" class="mt-3 pt-3 border-t" style="border-color:rgba(255,255,255,.07)">
                <div class="cell-label mb-1">Note</div>
                <div class="text-[12.5px] text-white/80">{{ log.note }}</div>
              </div>
            </div>

            <div v-if="deliveryLogs.length > 20" class="text-center pt-1">
              <button type="button" class="ghost-btn justify-center" @click="showAllLogs = !showAllLogs">
                {{ showAllLogs ? 'Show less' : `Show all ${deliveryLogs.length} logs` }}
              </button>
            </div>
          </div>

          <!-- Desktop: table -->
          <div class="hidden md:block overflow-x-auto nb">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="th-left">Driver</th>
                  <th class="th-left">Action</th>
                  <th class="th-left">Timestamp</th>
                  <th class="th-left">Location</th>
                  <th class="th-left">GPS accuracy</th>
                  <th class="th-left">Status</th>
                  <th class="th-left">Flags</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="log in deliveryLogs.slice(0, 50)" :key="log.id">
                  <td>
                    <div class="text-[13px] font-semibold text-white">{{ log.drivers?.name || 'Unknown' }}</div>
                    <div class="mono text-[11px] text-white/35">{{ log.drivers?.phone || '' }}</div>
                  </td>
                  <td>
                    <div class="flex items-center gap-2">
                      <span class="w-1.5 h-1.5 rounded-full flex-none"
                        :style="{ background: actionColor(log.action_type) }"></span>
                      <span class="text-[13px]">{{ getActionTitle(log.action_type) }}</span>
                    </div>
                    <div v-if="log.note" class="text-[11px] text-white/35 mt-1 max-w-[240px] truncate">{{ log.note }}
                    </div>
                  </td>
                  <td class="mono text-[12px] text-white/70">{{ formatDateTime(log.timestamp) }}</td>
                  <td>
                    <div class="mono text-[11px] text-white/70">
                      {{ log.latitude?.toFixed(6) || 'N/A' }}<br />
                      {{ log.longitude?.toFixed(6) || 'N/A' }}
                    </div>
                    <button v-if="log.latitude && log.longitude" type="button" class="link-btn mt-1"
                      @click="showOnMap(log)">View on map</button>
                  </td>
                  <td>
                    <span v-if="log.gps_accuracy" class="chip mono" :style="accuracyTint(log.gps_accuracy)">
                      {{ Math.round(log.gps_accuracy) }}m
                    </span>
                    <span v-else class="text-[11.5px] text-white/30">No GPS</span>
                  </td>
                  <td>
                    <div class="flex items-center gap-2.5">
                      <div class="w-2 h-2 rounded-full flex-none"
                        :style="{ background: log.synced ? '#4ade80' : '#fbbf24' }"
                        :title="log.synced ? 'Synced' : 'Pending sync'"></div>
                      <div class="mono text-[11px] text-white/60 leading-[1.5]">
                        <div>Battery {{ log.battery_level ?? '—' }}%</div>
                        <div>Signal {{ log.signal_status || 'Unknown' }}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div v-if="getLogWarnings(log).length" class="flex flex-col gap-1">
                      <div v-for="warning in getLogWarnings(log)" :key="warning" class="text-[11.5px] text-[#fca5a5]">
                        {{ warning }}
                      </div>
                    </div>
                    <span v-else class="text-[11.5px] text-[#86efac]">OK</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Breadcrumbs -->
        <div v-else-if="selectedTab === 'breadcrumbs'" class="overflow-x-auto nb">
          <table class="data-table">
            <thead>
              <tr>
                <th class="th-left">Driver</th>
                <th class="th-left">Timestamp</th>
                <th class="th-left">Location</th>
                <th class="th-left">Speed</th>
                <th class="th-left">Distance</th>
                <th class="th-left">GPS accuracy</th>
                <th class="th-left">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="breadcrumb in breadcrumbs.slice(0, 100)" :key="breadcrumb.id">
                <td class="text-[13px] font-semibold text-white">{{ breadcrumb.drivers?.name || 'Unknown' }}</td>
                <td class="mono text-[12px] text-white/70">{{ formatDateTime(breadcrumb.timestamp) }}</td>
                <td>
                  <div class="mono text-[11px] text-white/70">
                    {{ breadcrumb.latitude?.toFixed(6) || 'N/A' }}<br />
                    {{ breadcrumb.longitude?.toFixed(6) || 'N/A' }}
                  </div>
                  <button v-if="breadcrumb.latitude && breadcrumb.longitude" type="button" class="link-btn mt-1"
                    @click="showOnMap(breadcrumb)">View on map</button>
                </td>
                <td>
                  <span v-if="breadcrumb.speed_kmh" class="chip mono" :style="speedTint(breadcrumb.speed_kmh)">
                    {{ Math.round(breadcrumb.speed_kmh) }} km/h
                  </span>
                  <span v-else class="text-[11.5px] text-white/30">—</span>
                </td>
                <td class="mono text-[12px] text-white/70">
                  <span v-if="breadcrumb.distance_from_last">{{ Math.round(breadcrumb.distance_from_last) }}m</span>
                  <span v-else class="text-white/30">—</span>
                </td>
                <td>
                  <span v-if="breadcrumb.gps_accuracy" class="chip mono" :style="accuracyTint(breadcrumb.gps_accuracy)">
                    {{ Math.round(breadcrumb.gps_accuracy) }}m
                  </span>
                  <span v-else class="text-[11.5px] text-white/30">—</span>
                </td>
                <td>
                  <div class="flex items-center gap-2">
                    <div class="w-2 h-2 rounded-full"
                      :style="{ background: breadcrumb.synced ? '#4ade80' : '#fbbf24' }"
                      :title="breadcrumb.synced ? 'Synced' : 'Pending sync'"></div>
                    <div class="w-2 h-2 rounded-full"
                      :style="{ background: breadcrumb.is_active_route ? '#60a5fa' : 'rgba(255,255,255,.25)' }"
                      :title="breadcrumb.is_active_route ? 'Active route' : 'Route ended'"></div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Geofence events -->
        <div v-else-if="selectedTab === 'geofences'" class="overflow-x-auto nb">
          <table class="data-table">
            <thead>
              <tr>
                <th class="th-left">Driver</th>
                <th class="th-left">Client</th>
                <th class="th-left">Event</th>
                <th class="th-left">Timestamp</th>
                <th class="th-left">Location</th>
                <th class="th-left">Distance from center</th>
                <th class="th-left">Radius</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="event in geofenceEvents.slice(0, 50)" :key="event.id">
                <td class="text-[13px] font-semibold text-white">{{ event.drivers?.name || 'Unknown' }}</td>
                <td>
                  <div class="text-[13px] font-semibold text-white">{{ event.clients?.name || 'Unknown client' }}</div>
                  <div class="text-[11px] text-white/35 max-w-[220px] truncate">{{ event.clients?.address || '' }}</div>
                </td>
                <td>
                  <span class="chip" :style="event.event_type === 'entered' ? TINT.green : TINT.violet">
                    {{ event.event_type === 'entered' ? 'Entered' : 'Exited' }}
                  </span>
                </td>
                <td class="mono text-[12px] text-white/70">{{ formatDateTime(event.timestamp) }}</td>
                <td>
                  <div class="mono text-[11px] text-white/70">
                    {{ event.latitude?.toFixed(6) || 'N/A' }}<br />
                    {{ event.longitude?.toFixed(6) || 'N/A' }}
                  </div>
                  <button v-if="event.latitude && event.longitude" type="button" class="link-btn mt-1"
                    @click="showOnMap(event)">View on map</button>
                </td>
                <td class="mono text-[12px] text-white/70">{{ Math.round(event.distance_from_center || 0) }}m</td>
                <td class="mono text-[12px] text-white/70">{{ event.geofence_radius }}m</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ─────────────── Full driver routes (logs tab) ─────────────── -->
      <section v-if="selectedTab === 'logs'" class="card flex flex-col gap-3.5 p-[18px]">
        <h2 class="text-[11px] font-semibold tracking-[.13em] uppercase text-white/40">View full driver routes</h2>
        <div v-if="!uniqueDrivers.length" class="text-[12.5px] text-white/35">
          No driver activity in the loaded logs.
        </div>
        <div v-else class="grid gap-2.5" style="grid-template-columns:repeat(auto-fit,minmax(272px,1fr))">
          <div v-for="driver in uniqueDrivers" :key="driver.id" class="route-card">
            <div class="flex justify-between items-start gap-2.5">
              <div class="flex flex-col gap-0.5 min-w-0">
                <div class="text-[14px] font-semibold text-white truncate">{{ driver.name }}</div>
                <div class="mono text-[11px] text-white/35">{{ driver.phone || 'No phone' }}</div>
                <div class="text-[11px] text-white/35 mt-1">
                  Last active {{ formatDateTime(driver.lastActivity) }}
                </div>
              </div>
              <div class="flex flex-col items-end gap-0.5 flex-none">
                <div class="mono text-[12.5px] font-semibold text-[#60a5fa]">{{ driver.todayLogs }} logs</div>
                <div class="mono text-[11px] text-white/40">{{ driver.todayBreadcrumbs }} GPS pts</div>
              </div>
            </div>
            <div class="flex gap-2">
              <button type="button" class="mini-btn flex-1 justify-center" @click="viewDriverRoute(driver.id, 'today')">
                Today's route
              </button>
              <button type="button" class="mini-btn flex-1 justify-center" @click="selectDateForDriver(driver.id)">
                Pick date
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- ───────────────────────── Date picker modal ───────────────────────── -->
    <div v-if="showDatePicker" class="modal-veil" role="dialog" aria-modal="true" aria-label="Select route date">
      <div class="modal-box">
        <h3 class="text-[16px] font-bold text-white">Select date for route view</h3>
        <div class="flex flex-col gap-1">
          <span class="text-[11px] font-semibold uppercase tracking-[.08em] text-white/40">Driver</span>
          <span class="text-[14px] font-semibold text-white">
            {{ selectedDriverForDate?.name || 'Unknown driver' }}
          </span>
        </div>
        <div class="flex flex-col gap-1.5">
          <label class="text-[11px] font-semibold uppercase tracking-[.08em] text-white/40" for="route-date">Date</label>
          <input id="route-date" v-model="selectedDate" type="date" :max="todayKey()" class="date-input mono" />
        </div>
        <div class="flex gap-2.5 pt-1">
          <button type="button" class="cta-green flex-1 justify-center" @click="confirmDateSelection">View route</button>
          <button type="button" class="ghost-btn flex-1 justify-center" @click="showDatePicker = false">Cancel</button>
        </div>
      </div>
    </div>

    <!-- ───────────────────────── Route viewer ───────────────────────── -->
    <RouteViewer v-if="showRouteViewer" :driver-id="routeViewerDriverId" :date="routeViewerDate"
      @close="closeRouteViewer" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { supabase } from '@/lib/supabase'
import RouteViewer from '../components/RouteViewer.vue'
import LiveDriverMap from '../components/LiveDriverMap.vue'

/* ─────────────────────────── State ─────────────────────────── */
const loading = ref(false)
const deliveryLogs = ref([])
const breadcrumbs = ref([])
const geofenceEvents = ref([])
const onlineDrivers = ref([]) // driver_presence rows where is_online = true
const selectedTab = ref('live') // 'live' | 'logs' | 'breadcrumbs' | 'geofences'
const showAllLogs = ref(false)

// Presentation state owned by the page
const selectedDriverId = ref(null)
const showTrails = ref(true)
const dismissedAlerts = ref([]) // session-only; keys are `${driverId}|${title}`
const refreshedFlag = ref(false)
const mapRef = ref(null)
const nowTick = ref(Date.now()) // bumped on a timer so "x ago" text stays honest

// Inline ghost-message composer (replaces the old window.prompt)
const composerDriverId = ref(null)
const composerText = ref('')
const composerNotice = ref('')
const composerNoticeColor = ref('#86efac')
const sendingMessage = ref(false)

// Route Viewer state
const showRouteViewer = ref(false)
const routeViewerDriverId = ref(null)
const routeViewerDate = ref(null)
const showDatePicker = ref(false)
const selectedDriverForDate = ref(null)

/* ─────────────────────── Shared design tokens ─────────────────────── */
const STATE_META = {
  moving: { label: 'Moving', color: '#4ade80' },
  idle: { label: 'Idle', color: '#60a5fa' },
  stale: { label: 'Stale', color: '#fbbf24' },
  offline: { label: 'Offline', color: '#f87171' }
}
const STATE_ORDER = { offline: 0, stale: 1, idle: 2, moving: 3 }

const TINT = {
  green: { color: '#86efac', background: 'rgba(74,222,128,.14)', border: '1px solid rgba(74,222,128,.28)' },
  amber: { color: '#fcd34d', background: 'rgba(251,191,36,.14)', border: '1px solid rgba(251,191,36,.3)' },
  red: { color: '#fca5a5', background: 'rgba(248,113,113,.14)', border: '1px solid rgba(248,113,113,.3)' },
  violet: { color: '#d8b4fe', background: 'rgba(192,132,252,.14)', border: '1px solid rgba(192,132,252,.3)' }
}

const ACTION_COLOR = {
  start_route: '#4ade80',
  arrived: '#fbbf24',
  delivered: '#60a5fa',
  end_route: '#c084fc',
  break_start: 'rgba(255,255,255,.5)',
  break_end: 'rgba(255,255,255,.5)'
}
const actionColor = (actionType) => ACTION_COLOR[actionType] || 'rgba(255,255,255,.45)'

const accuracyTint = (accuracy) =>
  accuracy <= 10 ? TINT.green : accuracy <= 50 ? TINT.amber : TINT.red

const speedTint = (speed) =>
  speed <= 30 ? TINT.green : speed <= 60 ? TINT.amber : TINT.red

/* ───────────────────────── Date helpers ─────────────────────────
   Everything "today" is measured against the browser's local day, not the
   UTC day the ISO string happens to start with — at UTC+8 the two disagree
   for the first eight hours of every working day. */
const localDayKey = (value) => {
  if (!value) return ''
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const todayKey = () => localDayKey(new Date())
const isToday = (timestamp) => !!timestamp && localDayKey(timestamp) === todayKey()

const selectedDate = ref(todayKey())

/** Coerce a Supabase numeric (number or numeric-as-string) to a finite number. */
const num = (value) => {
  const n = typeof value === 'string' ? parseFloat(value) : value
  return Number.isFinite(n) ? n : null
}

const minutesSince = (timestamp) => {
  if (!timestamp) return Infinity
  const t = new Date(timestamp).getTime()
  if (Number.isNaN(t)) return Infinity
  return (Date.now() - t) / 60000
}

/* ───────────────────────── Core stats ───────────────────────── */
const stats = computed(() => {
  const logsToday = deliveryLogs.value.filter(log => isToday(log.timestamp)).length

  // Includes driver_presence so drivers who are online but quiet still count
  const activeDrivers = new Set([
    ...deliveryLogs.value
      .filter(log => log.timestamp && new Date(log.timestamp) > new Date(Date.now() - 24 * 60 * 60 * 1000))
      .map(log => log.driver_id),
    ...breadcrumbs.value
      .filter(b => b.timestamp && new Date(b.timestamp) > new Date(Date.now() - 60 * 60 * 1000))
      .map(b => b.driver_id),
    ...onlineDrivers.value.map(d => d.driver_id)
  ]).size

  const unsyncedLogs = deliveryLogs.value.filter(log => !log.synced).length +
    breadcrumbs.value.filter(b => !b.synced).length

  const breadcrumbsToday = breadcrumbs.value.filter(b => isToday(b.timestamp)).length
  const geofenceEventsToday = geofenceEvents.value.filter(e => isToday(e.timestamp)).length

  return {
    activeDrivers,
    logsToday,
    redFlags: redFlags.value.length,
    unsyncedLogs,
    breadcrumbsToday,
    geofenceEventsToday
  }
})

const redFlags = computed(() => {
  const flags = []
  deliveryLogs.value.forEach(log => {
    getLogWarnings(log).forEach(warning => {
      flags.push({
        id: `${log.id}-${warning}`,
        type: warning,
        description: getWarningDescription(warning, log),
        driver_name: log.drivers?.name || 'Unknown Driver',
        timestamp: log.timestamp
      })
    })
  })
  return flags
})

const uniqueDrivers = computed(() => {
  const driverMap = new Map()

  deliveryLogs.value.forEach(log => {
    if (!log.drivers || !log.driver_id) return

    const driver = driverMap.get(log.driver_id) || {
      id: log.driver_id,
      name: log.drivers.name,
      phone: log.drivers.phone,
      lastActivity: log.timestamp,
      todayLogs: 0,
      todayBreadcrumbs: 0
    }

    if (isToday(log.timestamp)) driver.todayLogs++
    if (new Date(log.timestamp) > new Date(driver.lastActivity)) driver.lastActivity = log.timestamp

    driverMap.set(log.driver_id, driver)
  })

  breadcrumbs.value.forEach(breadcrumb => {
    if (!breadcrumb.drivers || !breadcrumb.driver_id) return
    const driver = driverMap.get(breadcrumb.driver_id)
    if (driver && isToday(breadcrumb.timestamp)) driver.todayBreadcrumbs++
  })

  return Array.from(driverMap.values())
    .sort((a, b) => new Date(b.lastActivity) - new Date(a.lastActivity))
})

/* ─────────────────── Driver state derivation ───────────────────
   Tiers reuse the thresholds already baked into the page's helpers
   (getConnectionStatusText / getDriverWarnings use 2 / 5 / 15 minutes):

     offline  presence row missing, or last_seen older than 15 min
     stale    last_seen 5–15 min old, OR gps_accuracy worse than ±100 m
     moving   breadcrumbs in the last 5 min averaging more than 5 km/h
              (the same test getActivityStatusText already uses)
     idle     fresh presence (< 5 min) that is not moving

   Order of evaluation is offline → stale → moving → idle, so a driver whose
   GPS has gone bad surfaces as "needs attention" even while the truck rolls. */
const recentBreadcrumbsFor = (driverId, minutes) =>
  breadcrumbs.value.filter(b => b.driver_id === driverId && minutesSince(b.timestamp) <= minutes)

const isMoving = (driverId) => {
  const recent = recentBreadcrumbsFor(driverId, 5)
  if (!recent.length) return false
  const avgSpeed = recent.reduce((sum, b) => sum + (b.speed_kmh || 0), 0) / recent.length
  return avgSpeed > 5
}

const deriveState = (presence, driverId) => {
  const mins = minutesSince(presence?.last_seen)
  if (!presence || mins > 15) return 'offline'
  const accuracy = num(presence.gps_accuracy)
  if (mins >= 5 || (accuracy != null && accuracy > 100)) return 'stale'
  if (isMoving(driverId)) return 'moving'
  return 'idle'
}

const latestBreadcrumbFor = (driverId) =>
  breadcrumbs.value.find(b => b.driver_id === driverId && b.latitude && b.longitude) || null

const latestLogFor = (driverId) =>
  deliveryLogs.value.find(log => log.driver_id === driverId) || null

const trailFor = (driverId) =>
  breadcrumbs.value
    .filter(b => b.driver_id === driverId && b.latitude && b.longitude && minutesSince(b.timestamp) <= 30)
    .slice()
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
    .map(b => [b.latitude, b.longitude])

const placeLineFor = (driverId, lat, lng, lastSeen) => {
  // geofenceEvents arrive newest-first, so the first match is the latest event
  const event = geofenceEvents.value.find(e => e.driver_id === driverId && isToday(e.timestamp))
  if (event) {
    const client = event.clients?.name || 'client site'
    return event.event_type === 'entered' ? `At ${client}` : `Left ${client}`
  }
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`
  return lastSeen ? `Last seen ${formatTimeAgo(lastSeen)}` : 'No location yet'
}

const buildFleetEntry = (id, name, phone, presence, fallbackLastSeen) => {
  const lastSeen = presence?.last_seen || fallbackLastSeen || null
  const state = deriveState(presence, id)
  const meta = STATE_META[state]

  const crumb = latestBreadcrumbFor(id)
  const lat = num(presence?.location_lat) ?? num(crumb?.latitude)
  const lng = num(presence?.location_lng) ?? num(crumb?.longitude)

  const accuracy = num(presence?.gps_accuracy)
  const battery = num(presence?.battery_level)

  // The presence row is what every existing driver-level helper expects
  const presenceLike = presence || {
    driver_id: id,
    last_seen: lastSeen,
    location_lat: lat,
    location_lng: lng,
    gps_accuracy: accuracy,
    battery_level: battery
  }

  const connection = presence ? getConnectionStatusText(presenceLike) : 'None'
  const mins = minutesSince(lastSeen)

  const vitals = [
    {
      label: 'Signal',
      value: connection,
      color: !presence ? '#f87171' : mins < 5 ? '#4ade80' : mins < 15 ? '#fbbf24' : '#f87171'
    },
    {
      label: 'GPS',
      value: accuracy != null ? `±${Math.round(accuracy)}m` : '—',
      color: accuracy == null ? 'rgba(255,255,255,.35)' : accuracy > 100 ? '#fbbf24' : 'rgba(255,255,255,.8)'
    },
    {
      label: 'Battery',
      value: getBatteryStatusText(presenceLike),
      color: battery == null ? 'rgba(255,255,255,.35)' : battery < 20 ? '#f87171' : 'rgba(255,255,255,.8)',
      border: battery != null && battery < 20 ? 'rgba(248,113,113,.35)' : null
    },
    {
      label: 'Activity',
      value: getActivityStatusText(presenceLike),
      color: 'rgba(255,255,255,.8)'
    }
  ]

  return {
    id,
    name: name || 'Unknown driver',
    phone: phone || null,
    presence,
    state,
    stateLabel: meta.label,
    color: meta.color,
    lastSeen,
    lat,
    lng,
    accuracy,
    battery,
    ago: formatTimeAgo(lastSeen),
    line: placeLineFor(id, lat, lng, lastSeen),
    today: getDriverActivitySummary(presenceLike),
    trail: trailFor(id),
    vitals,
    cardBg: selectedDriverId.value === id ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.035)',
    cardBorder: state === 'offline' ? 'rgba(248,113,113,.28)' : 'rgba(255,255,255,.08)',
    warnings: collectWarnings(presence, presenceLike, id, state)
  }
}

const collectWarnings = (presence, presenceLike, driverId, state) => {
  const set = new Set()
  if (state === 'offline') set.add('Driver offline')
  if (presence) {
    getDriverWarnings(presenceLike).forEach(w => {
      // "Poor connection" is the same fact as "Driver offline" — don't say it twice
      if (state === 'offline' && w === 'Poor connection') return
      set.add(w)
    })
  }
  const log = latestLogFor(driverId)
  if (log) getLogWarnings(log).forEach(w => set.add(w))
  return Array.from(set)
}

const fleet = computed(() => {
  // Touch the ticker so relative times refresh on their own
  void nowTick.value

  const byId = new Map()

  onlineDrivers.value.forEach(presence => {
    if (!presence.driver_id) return
    byId.set(
      presence.driver_id,
      buildFleetEntry(presence.driver_id, presence.drivers?.name, presence.drivers?.phone, presence, null)
    )
  })

  // Drivers with today's activity but no live presence row: the old
  // `offlineDrivers` computed was a stub returning [] — this replaces it.
  uniqueDrivers.value.forEach(driver => {
    if (byId.has(driver.id)) return
    if (!driver.todayLogs && !driver.todayBreadcrumbs) return
    byId.set(driver.id, buildFleetEntry(driver.id, driver.name, driver.phone, null, driver.lastActivity))
  })

  return Array.from(byId.values()).sort(
    (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.name.localeCompare(b.name)
  )
})

const stateCounts = computed(() => {
  const counts = { moving: 0, idle: 0, stale: 0, offline: 0 }
  fleet.value.forEach(d => { counts[d.state]++ })
  return counts
})

const mapDrivers = computed(() =>
  fleet.value.map(d => ({
    id: d.id,
    name: d.name,
    state: d.state,
    lat: d.lat,
    lng: d.lng,
    ago: d.ago,
    trail: d.trail
  }))
)

/* ───────────────────────── Alerts ───────────────────────── */
const ALERT_RANK = {
  'Driver offline': 0,
  'Missing GPS': 1,
  'Missing GPS coordinates': 1,
  'Weak connection': 2,
  'Poor connection': 2,
  'Poor GPS accuracy': 3,
  'Poor GPS Accuracy': 3,
  'Potential GPS Spoofing': 4,
  'Low battery': 5,
  'Low Battery': 5,
  'Online but inactive': 6
}

const ALERT_TITLE = {
  'Driver offline': 'Driver offline',
  'Poor connection': 'Weak connection',
  'Missing GPS coordinates': 'Missing GPS',
  'Missing GPS': 'Missing GPS',
  'Poor GPS accuracy': 'Poor GPS accuracy',
  'Poor GPS Accuracy': 'Poor GPS accuracy',
  'Potential GPS Spoofing': 'Potential GPS spoofing',
  'Low battery': 'Low battery',
  'Low Battery': 'Low battery',
  'Online but inactive': 'Online but inactive'
}

/** "6h 02m" style gap, for alert details that read as a duration not a clock. */
const formatDuration = (minutes) => {
  if (!Number.isFinite(minutes)) return 'an unknown time'
  const mins = Math.max(0, Math.round(minutes))
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ${String(mins % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

const alertFragment = (warning, driver) => {
  switch (ALERT_TITLE[warning] || warning) {
    case 'Driver offline':
      return `no GPS ping for ${formatDuration(minutesSince(driver.lastSeen))}`
    case 'Weak connection':
      return `last ping ${formatDuration(minutesSince(driver.lastSeen))} ago`
    case 'Missing GPS':
      return 'no coordinates on last report'
    case 'Poor GPS accuracy':
      return `accuracy ±${Math.round(driver.accuracy || 0)}m`
    case 'Potential GPS spoofing':
      return 'implausibly precise fix'
    case 'Low battery':
      return `battery ${driver.battery ?? '?'}%`
    case 'Online but inactive':
      return 'no action logged in 2h'
    default:
      return warning.toLowerCase()
  }
}

const allAlerts = computed(() =>
  fleet.value
    .filter(driver => driver.warnings.length)
    .map(driver => {
      const ranked = driver.warnings
        .slice()
        .sort((a, b) => (ALERT_RANK[a] ?? 9) - (ALERT_RANK[b] ?? 9))
      const title = ALERT_TITLE[ranked[0]] || ranked[0]
      const detail = ranked.map(w => alertFragment(w, driver)).join(' · ')
      return {
        key: `${driver.id}|${title}`,
        driverId: driver.id,
        title,
        detail,
        who: driver.name,
        dot: driver.color,
        when: formatTimeAgo(driver.lastSeen),
        minutes: minutesSince(driver.lastSeen),
        rank: ALERT_RANK[ranked[0]] ?? 9
      }
    })
    .sort((a, b) => a.rank - b.rank || b.minutes - a.minutes)
)

const activeAlerts = computed(() => allAlerts.value.filter(a => !dismissedAlerts.value.includes(a.key)))
const visibleAlerts = computed(() => activeAlerts.value.slice(0, 5))
const hiddenAlertCount = computed(() => Math.max(0, activeAlerts.value.length - visibleAlerts.value.length))

const alertOldest = computed(() => {
  if (!activeAlerts.value.length) return '—'
  const oldest = activeAlerts.value.reduce(
    (worst, a) => (a.minutes > worst.minutes ? a : worst),
    activeAlerts.value[0]
  )
  return oldest.when
})

const dismissAlert = (key) => {
  if (!dismissedAlerts.value.includes(key)) dismissedAlerts.value = [...dismissedAlerts.value, key]
}

/* ───────────────────────── Header health ───────────────────────── */
const health = computed(() => {
  const needing = activeAlerts.value.length
  const c = stateCounts.value
  // Spec sub is "X moving · Y idle · Z offline"; stale is folded in only when it
  // exists, so the three numbers always account for the whole fleet.
  const sub = c.stale
    ? `${c.moving} moving · ${c.idle} idle · ${c.stale} stale · ${c.offline} offline`
    : `${c.moving} moving · ${c.idle} idle · ${c.offline} offline`

  if (!needing) {
    return {
      title: 'All systems normal',
      sub,
      dot: '#4ade80',
      color: '#86efac',
      bg: 'rgba(74,222,128,.1)',
      border: 'rgba(74,222,128,.3)'
    }
  }
  return {
    title: `${needing} driver${needing === 1 ? '' : 's'} need attention`,
    sub,
    dot: '#fbbf24',
    color: '#fcd34d',
    bg: 'rgba(251,191,36,.1)',
    border: 'rgba(251,191,36,.32)'
  }
})

/* ───────────────────────── Tabs + KPIs ───────────────────────── */
const tabs = computed(() => [
  { key: 'live', label: 'Live map', count: fleet.value.length },
  { key: 'logs', label: 'Action logs', count: stats.value.logsToday },
  { key: 'breadcrumbs', label: 'Breadcrumbs', count: stats.value.breadcrumbsToday },
  { key: 'geofences', label: 'Geofence', count: stats.value.geofenceEventsToday }
])

const geofenceSplit = computed(() => {
  const today = geofenceEvents.value.filter(e => isToday(e.timestamp))
  const arrivals = today.filter(e => e.event_type === 'entered').length
  return { arrivals, departures: today.length - arrivals }
})

const attention = computed(() => {
  const lowBattery = fleet.value.filter(d => d.battery != null && d.battery < 20).length
  return {
    count: activeAlerts.value.length,
    offline: stateCounts.value.offline,
    staleGps: stateCounts.value.stale,
    lowBattery
  }
})

const kpis = computed(() => {
  const a = attention.value
  const g = geofenceSplit.value
  return [
    {
      label: 'Drivers moving',
      value: stateCounts.value.moving,
      unit: `of ${fleet.value.length}`,
      color: '#4ade80',
      sub: stateCounts.value.moving ? 'Sending GPS right now' : 'Nobody on the road'
    },
    {
      label: 'Action logs today',
      value: stats.value.logsToday,
      unit: '',
      color: '#fff',
      sub: 'Deliveries, stops and notes'
    },
    {
      label: 'Breadcrumbs today',
      value: stats.value.breadcrumbsToday,
      unit: 'pts',
      color: '#fff',
      sub: 'Across all active routes'
    },
    {
      label: 'Geofence events',
      value: stats.value.geofenceEventsToday,
      unit: '',
      color: '#c084fc',
      sub: `${g.arrivals} arrival${g.arrivals === 1 ? '' : 's'} · ${g.departures} departure${g.departures === 1 ? '' : 's'}`
    },
    {
      label: 'Needs attention',
      value: a.count,
      unit: '',
      color: a.count ? '#f87171' : '#4ade80',
      border: a.count ? 'rgba(248,113,113,.3)' : null,
      sub: a.count
        ? `${a.offline} offline · ${a.staleGps} stale GPS · ${a.lowBattery} low battery`
        : 'Everything reporting cleanly'
    }
  ]
})

const lastPingAgo = computed(() => {
  void nowTick.value
  const stamps = onlineDrivers.value.map(d => d.last_seen).filter(Boolean)
  if (!stamps.length) return 'no ping yet'
  const newest = stamps.reduce((best, s) => (new Date(s) > new Date(best) ? s : best), stamps[0])
  return formatTimeAgo(newest).toLowerCase()
})

const mapMeta = computed(
  () => `Updated every 30s · last ping ${lastPingAgo.value} · ${stats.value.breadcrumbsToday} points today`
)

const visibleLogCards = computed(() =>
  showAllLogs.value ? deliveryLogs.value : deliveryLogs.value.slice(0, 20)
)

const refreshLabel = computed(() => {
  if (loading.value) return 'Refreshing…'
  return refreshedFlag.value ? 'Updated just now' : 'Refresh'
})

/* ───────────────────────── Map + selection ───────────────────────── */
const selectDriver = (driverId) => {
  selectedDriverId.value = selectedDriverId.value === driverId ? null : driverId
  closeComposer()
}

const focusDriver = (driverId) => {
  selectedDriverId.value = driverId
  if (selectedTab.value !== 'live') {
    selectedTab.value = 'live'
    nextTick(() => {
      mapRef.value?.invalidate()
      mapRef.value?.focusDriver(driverId)
    })
    return
  }
  mapRef.value?.focusDriver(driverId)
}

const fitAll = () => mapRef.value?.fitAll()

const selectTab = (key) => {
  selectedTab.value = key
  if (key === 'live') nextTick(() => mapRef.value?.invalidate())
}

/* ───────────────────────── Warning helpers ───────────────────────── */
const getLogWarnings = (log) => {
  const warnings = []
  if (!log.latitude || !log.longitude) warnings.push('Missing GPS')
  if (log.gps_accuracy && log.gps_accuracy > 100) warnings.push('Poor GPS Accuracy')
  if (log.battery_level && log.battery_level < 10) warnings.push('Low Battery')
  if (log.gps_accuracy && log.gps_accuracy < 1) warnings.push('Potential GPS Spoofing')
  return warnings
}

const getWarningDescription = (warning, log) => {
  const descriptions = {
    'Missing GPS': 'Log recorded without GPS coordinates',
    'Poor GPS Accuracy': `GPS accuracy: ${Math.round(log.gps_accuracy || 0)}m (>100m)`,
    'Low Battery': `Battery level: ${log.battery_level}%`,
    'Potential GPS Spoofing': `Unusually precise GPS accuracy: ${log.gps_accuracy}m`
  }
  return descriptions[warning] || warning
}

const getActionTitle = (actionType) => {
  const titles = {
    start_route: 'Started route',
    arrived: 'Arrived at drop-off',
    delivered: 'Delivered',
    end_route: 'Ended route',
    break_start: 'Break started',
    break_end: 'Break ended'
  }
  return titles[actionType] || actionType
}

const formatDateTime = (timestamp) => {
  if (!timestamp) return 'N/A'
  return new Date(timestamp).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const formatTimeAgo = (timestamp) => {
  if (!timestamp) return 'Never'
  const diffMins = Math.floor((Date.now() - new Date(timestamp).getTime()) / (1000 * 60))
  if (Number.isNaN(diffMins)) return 'Never'
  const diffHours = Math.floor(diffMins / 60)
  const diffDays = Math.floor(diffHours / 24)

  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  return `${diffDays}d ago`
}

const showOnMap = (log) => {
  window.open(`https://www.google.com/maps?q=${log.latitude},${log.longitude}`, '_blank')
}

/* ───────────────────────── Data fetching ───────────────────────── */
const refreshData = async () => {
  loading.value = true
  try {
    await Promise.all([
      fetchDeliveryLogs(),
      fetchBreadcrumbs(),
      fetchGeofenceEvents(),
      fetchOnlineDrivers()
    ])
  } finally {
    loading.value = false
  }
}

const handleRefresh = async () => {
  await refreshData()
  refreshedFlag.value = true
  setTimeout(() => { refreshedFlag.value = false }, 2500)
}

const fetchDeliveryLogs = async () => {
  try {
    const { data, error } = await supabase
      .from('delivery_logs')
      .select(`
        *,
        drivers (
          id,
          name,
          phone
        )
      `)
      .order('timestamp', { ascending: false })
      .limit(200)

    if (error) throw error
    deliveryLogs.value = data || []
  } catch (error) {
    console.error('Error fetching delivery logs:', error)
  }
}

const fetchBreadcrumbs = async () => {
  try {
    const { data, error } = await supabase
      .from('gps_breadcrumbs')
      .select(`
        *,
        drivers (
          id,
          name,
          phone
        )
      `)
      .order('timestamp', { ascending: false })
      .limit(500)

    if (error) throw error
    breadcrumbs.value = data || []
  } catch (error) {
    console.error('Error fetching breadcrumbs:', error)
  }
}

const fetchGeofenceEvents = async () => {
  try {
    const { data, error } = await supabase
      .from('geofence_events')
      .select(`
        *,
        drivers (
          id,
          name,
          phone
        ),
        clients (
          id,
          name,
          address
        )
      `)
      .order('timestamp', { ascending: false })
      .limit(200)

    if (error) throw error
    geofenceEvents.value = data || []
  } catch (error) {
    console.error('Error fetching geofence events:', error)
  }
}

const fetchOnlineDrivers = async () => {
  try {
    const { data, error } = await supabase
      .from('driver_presence')
      .select(`
        *,
        drivers (
          id,
          name,
          phone
        )
      `)
      .eq('is_online', true)
      .order('last_seen', { ascending: false })

    if (error) throw error
    onlineDrivers.value = data || []
  } catch (error) {
    console.error('Error fetching online drivers:', error)
  }
}

/* ───────────────────────── CSV export ───────────────────────── */
const exportCsv = () => {
  const headers = [
    'Driver Name',
    'Action Type',
    'Timestamp',
    'Latitude',
    'Longitude',
    'GPS Accuracy',
    'Note',
    'Battery Level',
    'Signal Status',
    'Synced',
    'Warnings'
  ]

  const csvData = deliveryLogs.value.map(log => [
    log.drivers?.name || 'Unknown',
    log.action_type,
    log.timestamp,
    log.latitude || '',
    log.longitude || '',
    log.gps_accuracy || '',
    log.note || '',
    log.battery_level || '',
    log.signal_status || '',
    log.synced ? 'Yes' : 'No',
    getLogWarnings(log).join('; ')
  ])

  const csvContent = [headers, ...csvData]
    .map(row => row.map(field => `"${field}"`).join(','))
    .join('\n')

  const blob = new Blob([csvContent], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `driver-logs-${todayKey()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/* ───────────────────────── Route viewer ───────────────────────── */
const viewDriverRoute = (driverId, dateOption) => {
  routeViewerDriverId.value = driverId
  routeViewerDate.value = dateOption === 'today' ? todayKey() : dateOption
  showRouteViewer.value = true
}

const selectDateForDriver = (driverId) => {
  selectedDriverForDate.value = uniqueDrivers.value.find(d => d.id === driverId) || null
  showDatePicker.value = true
}

const confirmDateSelection = () => {
  if (selectedDriverForDate.value && selectedDate.value) {
    viewDriverRoute(selectedDriverForDate.value.id, selectedDate.value)
    showDatePicker.value = false
  }
}

const closeRouteViewer = () => {
  showRouteViewer.value = false
  routeViewerDriverId.value = null
  routeViewerDate.value = null
}

/* ─────────────────── Presence-level status helpers ─────────────────── */
const getConnectionStatusText = (driver) => {
  const minutesAgo = minutesSince(driver.last_seen)
  if (minutesAgo < 1) return 'Live'
  if (minutesAgo < 2) return 'Active'
  if (minutesAgo < 5) return 'Recent'
  if (minutesAgo < 15) return 'Delayed'
  return 'Stale'
}

const getBatteryStatusText = (driver) => {
  if (driver.battery_level == null) return 'Unknown'
  return `${driver.battery_level}%`
}

const getActivityStatusText = (driver) => {
  const recentLogs = deliveryLogs.value.filter(
    log => log.driver_id === driver.driver_id && minutesSince(log.timestamp) <= 30
  )
  if (recentLogs.length) return getActionTitle(recentLogs[0].action_type)

  const recentBreadcrumbs = recentBreadcrumbsFor(driver.driver_id, 5)
  if (recentBreadcrumbs.length) {
    const avgSpeed = recentBreadcrumbs.reduce((sum, b) => sum + (b.speed_kmh || 0), 0) / recentBreadcrumbs.length
    return avgSpeed > 5 ? 'Moving' : 'Stationary'
  }
  return 'Idle'
}

const getDriverActivitySummary = (driver) => {
  const todayLogs = deliveryLogs.value.filter(
    log => log.driver_id === driver.driver_id && isToday(log.timestamp)
  ).length
  const todayBreadcrumbs = breadcrumbs.value.filter(
    b => b.driver_id === driver.driver_id && isToday(b.timestamp)
  ).length
  return `${todayLogs} action${todayLogs === 1 ? '' : 's'} · ${todayBreadcrumbs} GPS points`
}

const getDriverWarnings = (driver) => {
  const warnings = []
  const minutesAgo = minutesSince(driver.last_seen)

  if (minutesAgo > 15) warnings.push('Poor connection')

  if (!driver.location_lat || !driver.location_lng) {
    warnings.push('Missing GPS coordinates')
  } else if (driver.gps_accuracy && driver.gps_accuracy > 100) {
    warnings.push('Poor GPS accuracy')
  }

  if (driver.battery_level && driver.battery_level < 20) warnings.push('Low battery')

  const recentActivity = deliveryLogs.value.filter(
    log => log.driver_id === driver.driver_id && minutesSince(log.timestamp) <= 120
  ).length

  if (recentActivity === 0 && minutesAgo < 30) warnings.push('Online but inactive')

  return warnings
}

/* ───────────────────── Ghost message composer ───────────────────── */
const openComposer = (driverId) => {
  composerDriverId.value = driverId
  composerText.value = ''
  composerNotice.value = ''
}

const closeComposer = () => {
  composerDriverId.value = null
  composerText.value = ''
  composerNotice.value = ''
}

const sendGhostMessage = async (driverId, message) => {
  const { error } = await supabase
    .from('ghost_commands')
    .insert({
      driver_id: driverId,
      action: 'SEND_MESSAGE',
      message,
      auto_triggered: false,
      created_at: new Date().toISOString()
    })
  if (error) throw error
}

const submitComposer = async (driverId) => {
  const message = composerText.value.trim()
  if (!message || sendingMessage.value) return

  sendingMessage.value = true
  try {
    await sendGhostMessage(driverId, message)
    composerText.value = ''
    composerNotice.value = 'Message sent to driver.'
    composerNoticeColor.value = '#86efac'
  } catch (error) {
    console.error('Error sending ghost message:', error)
    composerNotice.value = 'Failed to send message. Try again.'
    composerNoticeColor.value = '#fca5a5'
  } finally {
    sendingMessage.value = false
  }
}

/* ───────────────────────── Lifecycle ───────────────────────── */
let presenceInterval = null
let clockInterval = null

onMounted(() => {
  refreshData()

  // Live tab keeps presence warm every 30s, as before
  presenceInterval = setInterval(() => {
    if (selectedTab.value === 'live') fetchOnlineDrivers()
  }, 30000)

  // Keeps every "x ago" string honest without refetching
  clockInterval = setInterval(() => { nowTick.value = Date.now() }, 30000)
})

onUnmounted(() => {
  if (presenceInterval) clearInterval(presenceInterval)
  if (clockInterval) clearInterval(clockInterval)
})
</script>

<style scoped>
/* Page shell — IBM Plex Sans is scoped to this view so the global body font
   stays untouched, matching the AdminDashboard rebuild. */
.fleet {
  background: #07090b;
  font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  -webkit-font-smoothing: antialiased;
}

.mono {
  font-family: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}

.fleet-header {
  background: rgba(7, 9, 11, .92);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(255, 255, 255, .08);
}

.card {
  background: rgba(255, 255, 255, .035);
  border: 1px solid rgba(255, 255, 255, .08);
  border-radius: 16px;
}

/* Health pill --------------------------------------------------------------- */
.health-pill {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 13px;
  border-radius: 12px;
  border: 1px solid transparent;
}

.health-dot {
  position: relative;
  width: 8px;
  height: 8px;
  flex: none;
}

.health-dot__core,
.health-dot__ring {
  position: absolute;
  inset: 0;
  border-radius: 999px;
}

.health-dot__ring {
  animation: pulseRing 2s ease-out infinite;
}

@keyframes pulseRing {
  0% { transform: scale(.6); opacity: .9; }
  100% { transform: scale(2.4); opacity: 0; }
}

/* Buttons ------------------------------------------------------------------- */
.cta-green {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: none;
  border-radius: 11px;
  background: #16a34a;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  padding: 11px 15px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.cta-green:hover { background: #15803d; }
.cta-green:disabled { opacity: .5; cursor: default; }

.ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid rgba(255, 255, 255, .14);
  background: rgba(255, 255, 255, .04);
  color: rgba(255, 255, 255, .82);
  font-size: 13px;
  font-weight: 600;
  border-radius: 11px;
  padding: 11px 14px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.ghost-btn:hover { background: rgba(255, 255, 255, .1); color: #fff; }
.ghost-btn:disabled { opacity: .5; cursor: default; }

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255, 255, 255, .14);
  background: rgba(255, 255, 255, .04);
  color: rgba(255, 255, 255, .8);
  font-size: 12px;
  font-weight: 600;
  border-radius: 10px;
  padding: 8px 12px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.mini-btn:hover { background: rgba(255, 255, 255, .1); color: #fff; }

.mini-btn.is-on {
  background: rgba(74, 222, 128, .14);
  border-color: rgba(74, 222, 128, .35);
  color: #86efac;
}

.mini-btn.is-quiet {
  border-color: transparent;
  background: transparent;
  color: rgba(255, 255, 255, .35);
}

.mini-btn.is-quiet:hover { color: rgba(255, 255, 255, .7); background: rgba(255, 255, 255, .05); }

.link-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 4px 0;
  min-height: 24px;
  font-size: 11.5px;
  font-weight: 600;
  color: #60a5fa;
  cursor: pointer;
}

.link-btn:hover { color: #93c5fd; }

/* Tab pills ----------------------------------------------------------------- */
.tab-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid rgba(255, 255, 255, .1);
  background: rgba(255, 255, 255, .03);
  color: rgba(255, 255, 255, .6);
  font-size: 12.5px;
  font-weight: 600;
  border-radius: 999px;
  padding: 8px 14px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.tab-pill:hover { background: rgba(255, 255, 255, .07); color: rgba(255, 255, 255, .85); }

.tab-pill.is-on {
  background: rgba(74, 222, 128, .14);
  border-color: rgba(74, 222, 128, .35);
  color: #fff;
}

.tab-count {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, .07);
  color: rgba(255, 255, 255, .6);
}

.tab-count.is-on { background: rgba(74, 222, 128, .22); color: #86efac; }
.tab-count.is-zero { color: rgba(255, 255, 255, .3); }
.tab-count.is-on.is-zero { color: rgba(134, 239, 172, .55); }

/* Alert strip --------------------------------------------------------------- */
.alert-strip {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border-radius: 14px;
  background: rgba(248, 113, 113, .06);
  border: 1px solid rgba(248, 113, 113, .22);
  overflow: hidden;
}

.alert-strip__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 13px 16px;
  border-bottom: 1px solid rgba(248, 113, 113, .16);
}

.alert-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: rgba(0, 0, 0, .16);
}

.alert-more {
  padding: 10px 16px;
  font-size: 11.5px;
  color: rgba(255, 255, 255, .35);
  background: rgba(0, 0, 0, .16);
}

.who-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, .05);
  border: 1px solid rgba(255, 255, 255, .1);
}

/* Map + drivers ------------------------------------------------------------- */
.map-card {
  flex: 2 1 460px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.map-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, .07);
}

.map-canvas {
  position: relative;
  flex: 1;
  min-height: 560px;
}

.drivers-col {
  flex: 1 1 300px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.driver-card {
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, .08);
  overflow: hidden;
}

.driver-card__head {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 13px 14px;
  min-height: 52px;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.driver-card__head:hover { background: rgba(255, 255, 255, .03); }

.vital {
  padding: 9px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .07);
}

.today-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .07);
}

.composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .1);
}

.composer__input,
.date-input {
  width: 100%;
  border: 1px solid rgba(255, 255, 255, .14);
  background: rgba(255, 255, 255, .05);
  color: #fff;
  border-radius: 10px;
  padding: 11px 12px;
  min-height: 44px;
  font-size: 13px;
  font-family: inherit;
}

.composer__input::placeholder { color: rgba(255, 255, 255, .3); }

/* Tables -------------------------------------------------------------------- */
.data-table {
  width: 100%;
  min-width: 760px;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.data-table thead th {
  height: 40px;
  padding: 0 14px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, .4);
  background: rgba(255, 255, 255, .03);
  border-bottom: 1px solid rgba(255, 255, 255, .1);
  white-space: nowrap;
}

.data-table .th-left { text-align: left; }

.data-table tbody td {
  padding: 12px 14px;
  font-size: 13px;
  color: rgba(255, 255, 255, .75);
  border-bottom: 1px solid rgba(255, 255, 255, .05);
  vertical-align: top;
}

.data-table tbody tr:hover { background: rgba(255, 255, 255, .03); }

.chip {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.cell-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, .35);
}

.sync-badge {
  align-self: flex-start;
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 999px;
  color: #fcd34d;
  background: rgba(251, 191, 36, .14);
  border: 1px solid rgba(251, 191, 36, .3);
}

.log-card {
  padding: 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .07);
}

.route-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .07);
}

.route-card:hover { background: rgba(255, 255, 255, .05); }

/* Modal --------------------------------------------------------------------- */
.modal-veil {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, .75);
  backdrop-filter: blur(4px);
}

.modal-box {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 420px;
  padding: 20px;
  border-radius: 16px;
  background: #0d1117;
  border: 1px solid rgba(255, 255, 255, .1);
}

/* Focus + motion ------------------------------------------------------------ */
.fleet :is(button, a, input, select):focus-visible {
  outline: 2px solid #4ade80;
  outline-offset: -2px;
  border-radius: 8px;
}

.fleet :is(button, a, tr) {
  transition: background-color .15s ease, color .15s ease, opacity .15s ease, border-color .15s ease;
}

@media (prefers-reduced-motion: reduce) {
  .fleet * {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}

/* Thin scrollbars for the tab row and the wide tables */
.nb::-webkit-scrollbar { height: 8px; width: 8px; }
.nb::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, .14); border-radius: 8px; }
.nb::-webkit-scrollbar-track { background: transparent; }

/* Mobile -------------------------------------------------------------------- */
@media (max-width: 768px) {
  .map-canvas { min-height: 380px; }
  .alert-row { align-items: flex-start; }
}
</style>
