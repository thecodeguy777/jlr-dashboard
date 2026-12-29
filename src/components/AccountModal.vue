<template>
    <Dialog :open="userStore.isAccountModalOpen" @close="userStore.closeAccountModal" as="div"
        class="fixed inset-0 z-[80] flex items-end justify-center md:items-center">
        <DialogOverlay class="fixed inset-0 bg-black/70" />
        <div class="touch-targets relative max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-[#0d1214] p-5
            pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-white shadow-2xl md:rounded-3xl md:pb-5">
            <div class="mb-3 flex items-center justify-between">
                <DialogTitle class="text-[18px] font-bold">More</DialogTitle>
                <button type="button" @click="userStore.closeAccountModal" aria-label="Close"
                    class="flex h-11 w-11 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white">
                    <X class="h-5 w-5" />
                </button>
            </div>
            <div class="flex flex-col gap-1">
                <button v-for="link in links" :key="link.to" type="button" @click="goTo(link.to)"
                    class="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold hover:bg-white/[.07] active:bg-white/10"
                    :class="route.path === link.to ? 'text-[#4ade80]' : 'text-white/90'">
                    <component :is="link.icon" class="h-5 w-5 shrink-0 opacity-70" aria-hidden="true" />
                    {{ link.label }}
                </button>
                <button type="button" @click="logout"
                    class="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold text-red-300 hover:bg-red-500/10 active:bg-red-500/20"
                    :class="links.length ? 'mt-2 border-t border-white/10' : ''">
                    <LogOut class="h-5 w-5 shrink-0 opacity-80" aria-hidden="true" />
                    Log out
                </button>
            </div>
        </div>
    </Dialog>
</template>

<script setup>
import { computed } from 'vue'
import { Dialog, DialogOverlay, DialogTitle } from '@headlessui/vue'
import { useRoute, useRouter } from 'vue-router'
import { BarChart3, FileText, HandCoins, PiggyBank, PackagePlus, MapPin, Settings, LogOut, X } from 'lucide-vue-next'
import { useUserStore } from '@/stores/useUserStore'
import { supabase } from '@/lib/supabase'

const userStore = useUserStore()
const route = useRoute()
const router = useRouter()

// Driver tracking and tasks are not in use, so they are left out on purpose.
const ADMIN_LINKS = [
    { label: 'Summary', to: '/summary', icon: BarChart3 },
    { label: 'Executive report', to: '/executive', icon: FileText },
    { label: 'Loans', to: '/loan', icon: HandCoins },
    { label: 'Savings', to: '/company-savings', icon: PiggyBank },
    { label: 'Quick pickup', to: '/quick-pickup', icon: PackagePlus },
    { label: 'Client locations', to: '/clients', icon: MapPin },
    { label: 'Settings', to: '/settings', icon: Settings }
]
const links = computed(() => (userStore.role === 'admin' ? ADMIN_LINKS : []))

function goTo(path) {
    router.push(path)
    userStore.closeAccountModal()
}

async function logout() {
    console.log('🔄 AccountModal logout triggered')
    
    // Check if this is a driver and handle presence cleanup
    if (userStore.role === 'driver') {
        console.log('👤 Driver logout detected - performing presence cleanup')
        
        try {
            // Get driver ID from user
            const { data: { user } } = await supabase.auth.getUser()
            if (user) {
                const { data: driver } = await supabase
                    .from('drivers')
                    .select('id')
                    .eq('user_id', user.id)
                    .single()
                
                if (driver) {
                    console.log('👋 Marking driver offline before logout:', driver.id)
                    
                    // Mark driver as offline
                    const { error: presenceError } = await supabase
                        .from('driver_presence')
                        .update({
                            is_online: false,
                            last_seen: new Date().toISOString(),
                            updated_at: new Date().toISOString()
                        })
                        .eq('driver_id', driver.id)
                    
                    if (presenceError) {
                        console.warn('⚠️ Failed to update presence, using fallback:', presenceError)
                        
                        // Fallback: Log logout activity
                        await supabase
                            .from('delivery_logs')
                            .insert({
                                driver_id: driver.id,
                                action_type: 'logout_account_modal',
                                timestamp: new Date().toISOString(),
                                note: 'Driver logged out via account modal'
                            })
                    } else {
                        console.log('✅ Driver marked as offline successfully')
                    }
                }
            }
        } catch (error) {
            console.warn('⚠️ Error during driver logout cleanup:', error)
        }
    }
    
    userStore.logout()
    router.push('/login')
    userStore.closeAccountModal()
}
</script>