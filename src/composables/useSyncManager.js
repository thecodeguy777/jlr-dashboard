import { ref, computed } from 'vue'
import { supabase } from '@/lib/supabase'

// Local-first offline queue.
//
// Every driver action is written to localStorage FIRST (synchronous, instant,
// works with no signal) and only then pushed to Supabase in the background.
// The old `sync_queue` table round-trip is gone: it made every offline action
// wait on a network timeout, and it is no longer written to or read from here.
const STORAGE_KEY = 'offline_sync_queue'
const MAX_RETRIES = 50
const DRAIN_INTERVAL_MS = 60000

// Shared across every useSyncManager() call so the driver UI's badges reflect
// items queued by other composables (useTaskManagement) too.
const isOnline = ref(navigator.onLine)
const syncingStatus = ref(false)
const pendingSyncCount = ref(0)
const lastSyncTime = ref(null)
const syncErrors = ref([])

let initialized = false
let drainTimer = null

// ---------------------------------------------------------------------------
// Local queue storage
// ---------------------------------------------------------------------------

// Migrate any item written by the previous implementation into the shape the
// drain loop expects (older entries may be missing retry bookkeeping).
const normalizeItem = (item) => ({
  id: item.id || `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
  driver_id: item.driver_id ?? null,
  table_name: item.table_name,
  action: item.action || 'insert',
  data: item.data,
  synced: false,
  created_at: item.created_at || new Date().toISOString(),
  retry_count: item.retry_count || 0,
  last_error: item.last_error || null
})

const readQueue = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter(item => item && item.table_name && item.data)
      .map(normalizeItem)
  } catch (error) {
    console.error('❌ Corrupt offline queue, starting empty:', error)
    return []
  }
}

const writeQueue = (queue) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue))
    pendingSyncCount.value = queue.length
    return true
  } catch (error) {
    console.error('❌ Failed to persist offline queue:', error)
    return false
  }
}

const removeFromQueue = (itemId) => {
  writeQueue(readQueue().filter(item => item.id !== itemId))
}

const updateQueueItem = (itemId, patch) => {
  writeQueue(readQueue().map(item => (item.id === itemId ? { ...item, ...patch } : item)))
}

export function useSyncManager() {
  // Computed
  const canSync = computed(() => isOnline.value && !syncingStatus.value)

  // Online/Offline event listeners
  const setupNetworkListeners = () => {
    window.addEventListener('online', () => {
      isOnline.value = true
      console.log('🌐 Network online - starting sync')
      triggerSync()
    })

    window.addEventListener('offline', () => {
      isOnline.value = false
      console.log('📱 Network offline - queuing data locally')
    })
  }

  // Add data to sync queue (offline-first: local write always wins)
  const queueForSync = async (driverId, tableName, action, data, localId = null) => {
    const queueItem = normalizeItem({
      id: localId,
      driver_id: driverId,
      table_name: tableName,
      action, // 'insert', 'update', 'delete'
      data
    })

    const queue = readQueue()
    queue.push(queueItem)
    writeQueue(queue)
    console.log(`💾 Queued ${action} for ${tableName} locally (${queue.length} pending)`)

    // Fire and forget: never make the caller wait on the network.
    if (navigator.onLine) {
      isOnline.value = true
      drainQueue().catch(error => console.warn('⚠️ Background drain failed:', error.message))
    }

    scheduleDrain()

    return { success: true, data: queueItem.data, synced: false, queued: true, queueId: queueItem.id }
  }

  // Direct sync attempt (when online)
  const performDirectSync = async (queueItem) => {
    const { table_name, action, data } = queueItem

    switch (action) {
      case 'insert':
        const { data: insertData, error: insertError } = await supabase
          .from(table_name)
          .insert(data)
          .select()
          .single()

        if (insertError) throw insertError
        return { success: true, data: insertData }

      case 'update':
        const { id, ...updateData } = data
        const { data: updatedData, error: updateError } = await supabase
          .from(table_name)
          .update(updateData)
          .eq('id', id)
          .select()
          .single()

        if (updateError) throw updateError
        return { success: true, data: updatedData }

      case 'delete':
        const { error: deleteError } = await supabase
          .from(table_name)
          .delete()
          .eq('id', data.id)

        if (deleteError) throw deleteError
        return { success: true, data: null }

      default:
        throw new Error(`Unknown sync action: ${action}`)
    }
  }

  // Drain the local queue, one item at a time, keeping failures queued.
  const drainQueue = async () => {
    if (!canSync.value) {
      console.log('⏸️ Sync not available (offline or already syncing)')
      return
    }

    const queue = readQueue()
    pendingSyncCount.value = queue.length
    if (queue.length === 0) {
      stopDrainTimer()
      return
    }

    syncingStatus.value = true
    console.log(`📤 Draining ${queue.length} queued item(s)...`)

    try {
      for (const item of queue) {
        // Bail out the moment connectivity drops - the rest stays queued.
        if (!navigator.onLine) {
          isOnline.value = false
          break
        }

        try {
          await performDirectSync(item)
          removeFromQueue(item.id)
          syncErrors.value = syncErrors.value.filter(e => e.id !== item.id)
          console.log(`✅ Synced ${item.table_name} ${item.action} (${item.id})`)
        } catch (syncError) {
          const retryCount = (item.retry_count || 0) + 1
          updateQueueItem(item.id, {
            retry_count: retryCount,
            last_error: syncError.message
          })

          if (retryCount >= MAX_RETRIES) {
            // Never silently drop data: keep it queued, surface it instead.
            console.error(`❌ Max retries exceeded for ${item.id}:`, syncError.message)
          } else {
            console.warn(`⚠️ Retry ${retryCount}/${MAX_RETRIES} for ${item.id}:`, syncError.message)
          }

          syncErrors.value = [
            ...syncErrors.value.filter(e => e.id !== item.id),
            {
              id: item.id,
              table: item.table_name,
              action: item.action,
              error: syncError.message,
              retryCount,
              permanent: retryCount >= MAX_RETRIES,
              timestamp: new Date().toISOString()
            }
          ]
        }
      }

      lastSyncTime.value = new Date().toISOString()
      updatePendingCount()

    } catch (error) {
      console.error('❌ Sync process failed:', error)
      syncErrors.value.push({
        timestamp: new Date().toISOString(),
        error: error.message
      })
    } finally {
      syncingStatus.value = false
    }

    if (pendingSyncCount.value > 0) {
      scheduleDrain()
    } else {
      stopDrainTimer()
      console.log('✅ Sync completed successfully')
    }
  }

  // Public name kept for DriverDashboard / existing callers
  const triggerSync = drainQueue

  // Modest retry timer, only alive while items remain
  const scheduleDrain = () => {
    if (drainTimer) return
    drainTimer = setInterval(() => {
      if (pendingSyncCount.value === 0) {
        stopDrainTimer()
        return
      }
      if (canSync.value) drainQueue()
    }, DRAIN_INTERVAL_MS)
  }

  const stopDrainTimer = () => {
    if (drainTimer) {
      clearInterval(drainTimer)
      drainTimer = null
    }
  }

  // Update pending sync count (local queue is the only source of truth now)
  const updatePendingCount = () => {
    pendingSyncCount.value = readQueue().length
    return pendingSyncCount.value
  }

  // Auto-sync setup - idempotent, safe to call from every mounted view
  const setupAutoSync = () => {
    if (initialized) {
      updatePendingCount()
      if (canSync.value && pendingSyncCount.value > 0) drainQueue()
      return
    }
    initialized = true

    setupNetworkListeners()

    // Sync on page visibility change (when user returns to app)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && canSync.value && pendingSyncCount.value > 0) {
        setTimeout(triggerSync, 1000) // Delay to allow network to settle
      }
    })

    updatePendingCount()

    // App start: covers "app was killed while offline, relaunched online"
    if (pendingSyncCount.value > 0) {
      scheduleDrain()
      if (canSync.value) drainQueue()
    }
  }

  // Clean up permanently-failed items that are older than a week
  const cleanupSyncQueue = () => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
    const queue = readQueue()
    const kept = queue.filter(item => {
      const expired = item.retry_count >= MAX_RETRIES && new Date(item.created_at).getTime() < cutoff
      if (expired) console.warn(`🧹 Dropping permanently failed queue item ${item.id} (${item.table_name})`)
      return !expired
    })

    if (kept.length !== queue.length) writeQueue(kept)
    console.log('🧹 Cleaned up old sync queue items')
  }

  // Force sync specific item
  const forceSyncItem = async (queueId) => {
    const item = readQueue().find(i => i.id === queueId)
    if (!item) throw new Error(`Queue item ${queueId} not found`)

    try {
      await performDirectSync(item)
      removeFromQueue(queueId)
      syncErrors.value = syncErrors.value.filter(e => e.id !== queueId)
      console.log(`✅ Force synced item ${queueId}`)
    } catch (error) {
      console.error(`❌ Failed to force sync item ${queueId}:`, error)
      throw error
    }
  }

  // Get sync status for debugging
  const getSyncStatus = async () => {
    const localQueue = readQueue()

    return {
      online: isOnline.value,
      syncing: syncingStatus.value,
      pendingCount: pendingSyncCount.value,
      lastSync: lastSyncTime.value,
      errors: syncErrors.value,
      localQueue
    }
  }

  // Make sure the queue drains even if a view forgets to call setupAutoSync()
  if (!initialized) setupAutoSync()

  return {
    // State
    isOnline,
    syncingStatus,
    pendingSyncCount,
    lastSyncTime,
    syncErrors,

    // Computed
    canSync,

    // Methods
    queueForSync,
    triggerSync,
    setupAutoSync,
    cleanupSyncQueue,
    forceSyncItem,
    getSyncStatus,
    updatePendingCount
  }
}
