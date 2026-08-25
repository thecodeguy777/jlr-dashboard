import { defineStore } from 'pinia'
import { supabase } from '@/lib/supabase'

// Role resolved from user_profiles is mirrored here so an offline cold start
// (driver PWA with no signal) can still authorize routes from a cached session.
const CACHED_ROLE_KEY = 'jlr_cached_role'
const CACHED_USER_KEY = 'jlr_cached_user'

// True while Supabase still has a persisted session on this device
// (`sb-<project-ref>-auth-token`); sign-out removes it.
const hasPersistedSupabaseSession = () => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) return true
    }
  } catch {
    return false
  }
  return false
}

// A profile lookup that failed because the device has no connectivity (as
// opposed to a real permission/missing-row error) should not clear the role.
const isOfflineError = (error) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const message = `${error?.message || ''} ${error?.name || ''}`.toLowerCase()
  return (
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed') ||
    message.includes('timeout') ||
    message.includes('typeerror')
  )
}

export const useUserStore = defineStore('user', {
  state: () => ({
    user: null,
    role: null,
    isAccountModalOpen: false,
    viewingAsUser: null, // For "View As" feature
  }),
  getters: {
    // Return the effective user ID (viewing as user or actual user)
    effectiveUserId: (state) => state.viewingAsUser?.id || state.user?.id,
    // Check if currently viewing as another user
    isViewingAsOther: (state) => !!state.viewingAsUser,
    // Check if user is admin
    isAdmin: (state) => state.role === 'admin' || state.role === 'employee_admin',
  },
  actions: {
    setUser(user) {
      this.user = user
      // The real role lives in user_profiles (loaded by fetchUser). Auth
      // metadata rarely carries one, so never let an auth event (token
      // refresh, tab refocus) clobber an already-resolved role with null.
      if (!this.role) {
        this.role = user?.user_metadata?.role || null
      }
    },
    async fetchUser() {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession()

        if (sessionError) {
          console.error('[UserStore] Session fetch error:', sessionError)
          if (this.restoreOfflineSession()) return true
          this.user = null
          this.role = null
          return false
        }

        const user = session?.user
        if (!user) {
          console.warn('[UserStore] No user in session')
          // An expired access token that cannot be refreshed offline reports
          // "no session" even though the device is still signed in. Restore
          // from cache only while offline AND a Supabase token is still on
          // disk (sign-out wipes both), never as a general bypass.
          if (this.restoreOfflineSession()) return true
          this.user = null
          this.role = null
          return false
        }

        this.user = user
        localStorage.setItem(CACHED_USER_KEY, JSON.stringify({ id: user.id, email: user.email }))

        const { data: profile, error: profileError } = await supabase
          .from('user_profiles')
          .select('role')
          .eq('id', user.id)
          .single()

        if (profileError) {
          console.warn('[UserStore] user_profiles fetch error:', profileError.message)
          // Offline (or flaky network) with a valid cached session: keep the
          // last known role instead of demoting the driver to 'guest', which
          // would bounce /driver to /unauthorized with no signal.
          const cachedRole = this.cachedRole()
          if (cachedRole && isOfflineError(profileError)) {
            this.role = cachedRole
            console.warn('[UserStore] Offline - using cached role:', cachedRole)
          } else {
            this.role = 'guest'
          }
        } else {
          this.role = profile?.role || 'guest'
          localStorage.setItem(CACHED_ROLE_KEY, this.role)
          console.log('[UserStore] Logged in as:', this.user.email)
          console.log('[UserStore] Role set to:', this.role)

        }

        return true
      } catch (err) {
        console.error('[UserStore] Unexpected error in fetchUser:', err)

        // Same offline tolerance for a thrown (rather than returned) failure:
        // only when a session user was already resolved.
        const cachedRole = this.cachedRole()
        if (this.user && cachedRole && isOfflineError(err)) {
          this.role = cachedRole
          console.warn('[UserStore] Offline - using cached role:', cachedRole)
          return true
        }

        this.user = null
        this.role = null
        return false
      }
    },

    // Last role successfully resolved from user_profiles
    cachedRole() {
      try {
        return localStorage.getItem(CACHED_ROLE_KEY)
      } catch {
        return null
      }
    },

    // Offline-only session restore: requires the device to be offline, a
    // Supabase auth token still persisted on disk (removed on sign-out) and a
    // previously cached user + role. Returns true when the store was hydrated.
    restoreOfflineSession() {
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) return false
      if (!hasPersistedSupabaseSession()) return false

      const cachedRole = this.cachedRole()
      if (!cachedRole) return false

      let cachedUser = null
      try {
        cachedUser = JSON.parse(localStorage.getItem(CACHED_USER_KEY) || 'null')
      } catch {
        cachedUser = null
      }
      if (!cachedUser?.id) return false

      this.user = cachedUser
      this.role = cachedRole
      console.warn('[UserStore] Offline - restored cached session for', cachedUser.email)
      return true
    },


    clearUser() {
      console.log('[Auth] clearUser() called')
      this.user = null
      this.role = null
      localStorage.removeItem('user')
      localStorage.removeItem('role')
      localStorage.removeItem(CACHED_ROLE_KEY)
      localStorage.removeItem(CACHED_USER_KEY)
    },

    logout() {
      console.log('[Auth] logout() called')
      supabase.auth.signOut()
      this.clearUser()
    },

    mockLogin(email, role) {
      this.user = { id: 'mock-user', email }
      this.role = role
      localStorage.setItem('user', JSON.stringify(this.user))
      localStorage.setItem('role', role)
    },

    openAccountModal() {
      this.isAccountModalOpen = true
    },
    closeAccountModal() {
      this.isAccountModalOpen = false
    },

    // View As functionality
    setViewingAs(user) {
      this.viewingAsUser = user
    },
    clearViewingAs() {
      this.viewingAsUser = null
    },
  }
})
