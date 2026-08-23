<template>
    <div v-if="canViewAs" class="fixed top-4 right-4 z-40">
        <div class="flex items-center gap-2">
            <!-- Viewing As Badge -->
            <div v-if="userStore.isViewingAsOther"
                 class="bg-yellow-600 text-white px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-2 shadow-lg">
                <span>👁️ Acting as {{ userStore.viewingAsUser.full_name }} — edits saved as them</span>
                <button @click="clearView" class="hover:bg-white/20 rounded-full p-1 transition">
                    <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </button>
            </div>

            <!-- Compact Selector -->
            <select
                v-model="selectedUserId"
                @change="handleViewAsChange"
                class="bg-white/10 backdrop-blur-sm text-white text-sm px-3 py-1.5 rounded-full border border-white/20 hover:bg-white/20 focus:border-green-500 focus:outline-none transition shadow-lg cursor-pointer"
            >
                <option value="">👁️ View As...</option>
                <option v-for="user in users" :key="user.id" :value="user.id">
                    {{ user.full_name || 'Unnamed user' }}
                </option>
            </select>
        </div>
    </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useUserStore } from '@/stores/useUserStore'
import { supabase } from '@/lib/supabase'

const userStore = useUserStore()
const users = ref([])
// Keep the select in sync with an impersonation already active in the store
// (the component remounts on every page that uses it).
const selectedUserId = ref(userStore.viewingAsUser?.id || '')

// Only show View As to main admin (not employee_admin)
const canViewAs = computed(() => userStore.role === 'admin')

async function fetchUsers() {
    try {
        const { data, error } = await supabase
            .from('user_profiles')
            .select('id, full_name, role')
            .order('full_name', { ascending: true })

        if (error) {
            console.error('[ViewAsSelector] Error fetching users:', error)
            return
        }

        // No point impersonating yourself
        users.value = (data || []).filter(u => u.id !== userStore.user?.id)
    } catch (err) {
        console.error('[ViewAsSelector] Unexpected error:', err)
    }
}

function handleViewAsChange() {
    if (!selectedUserId.value) {
        clearView()
        return
    }

    const selectedUser = users.value.find(u => u.id === selectedUserId.value)
    if (selectedUser) {
        userStore.setViewingAs(selectedUser)
        // Emit event to parent to refresh data
        emit('viewChanged')
    }
}

function clearView() {
    selectedUserId.value = ''
    userStore.clearViewingAs()
    emit('viewChanged')
}

const emit = defineEmits(['viewChanged'])

onMounted(() => {
    if (canViewAs.value) {
        fetchUsers()
    }
})


// The role can resolve after mount (profile fetch) - load the list then too
watch(canViewAs, (can) => {
    if (can && !users.value.length) {
        fetchUsers()
    }
})
</script>

<style scoped>
/* The select itself is styled dark with white text, but the native dropdown
   popup renders on a light background (Windows) - without this the option
   text is white-on-white and invisible. */
select option {
    background-color: #1f2937;
    color: #fff;
}
</style>
