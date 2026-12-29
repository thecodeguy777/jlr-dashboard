<template>
    <!-- Bottom bar on phones, side rail from iPad up (labels sit beside the icons on wide screens) -->
    <nav aria-label="Main" class="app-nav fixed inset-x-0 bottom-0 z-50 flex items-stretch border-t border-white/10 bg-[#0d1214]
        pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]
        md:static md:shrink-0 md:w-[calc(80px+env(safe-area-inset-left))] md:flex-col md:gap-1 md:border-t-0 md:border-r md:px-2 md:pt-3
        md:pl-[calc(0.5rem+env(safe-area-inset-left))] xl:w-[208px] xl:px-3">
        <component :is="item.to ? 'router-link' : 'button'" v-for="item in items" :key="item.label"
            :to="item.to" :type="item.to ? undefined : 'button'" @click="item.action?.()"
            :aria-current="isActive(item) ? 'page' : undefined"
            :aria-haspopup="item.to ? undefined : 'dialog'"
            class="nav-item flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[12px] font-semibold
                md:flex-none md:rounded-xl xl:min-h-[48px] xl:flex-row xl:justify-start xl:gap-3 xl:px-3 xl:text-[14px]
                focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-400"
            :class="isActive(item) ? 'text-[#4ade80] md:bg-[#4ade80]/10' : 'text-white/65 hover:text-white'">
            <component :is="item.icon" class="h-[22px] w-[22px] shrink-0" aria-hidden="true" />
            <span>{{ item.label }}</span>
        </component>
    </nav>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useUserStore } from '@/stores/useUserStore'
import { Home, Truck, Wallet, Banknote, Menu } from 'lucide-vue-next'

const route = useRoute()
const userStore = useUserStore()

const HOME_BY_ROLE = {
    admin: '/admin',
    employee_admin: '/input',
    executive: '/executive',
    employee: '/employee',
    driver: '/driver'
}

const items = computed(() => {
    const role = userStore.role
    const list = [{ label: 'Home', icon: Home, to: HOME_BY_ROLE[role] || '/login' }]

    if (['admin', 'employee_admin'].includes(role)) {
        list.push({ label: 'Deliveries', icon: Truck, to: '/deliveries' })
    }
    if (role === 'admin') {
        list.push(
            { label: 'Payroll', icon: Wallet, to: '/payroll' },
            { label: 'Cash', icon: Banknote, to: '/cashtracker' }
        )
    }
    list.push({ label: 'More', icon: Menu, action: userStore.openAccountModal })
    return list
})

// Screens opened from the More menu light up More, so it is clear where you are.
function isActive(item) {
    if (item.to) return route.path === item.to || route.path.startsWith(item.to + '/')
    return !items.value.some(i => i.to && isActive(i))
}
</script>
