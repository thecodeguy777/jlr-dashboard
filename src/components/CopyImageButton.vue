<template>
  <!-- Clicks stop here: the button also sits inside <summary>, which would toggle -->
  <span class="relative inline-flex flex-shrink-0" data-html2canvas-ignore @click.stop.prevent>
    <button ref="button" type="button" aria-label="Copy image" title="Copy image" :disabled="state === 'busy'"
      class="w-10 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center bg-white/5 border border-white/10 text-white/60 hover:bg-white/10 hover:text-white transition-colors disabled:cursor-wait"
      @click="copy">
      <Loader2 v-if="state === 'busy'" class="w-4 h-4 animate-spin" />
      <Check v-else-if="isDone" class="w-4 h-4 text-green-400" />
      <X v-else-if="state === 'Failed'" class="w-4 h-4 text-red-400" />
      <ImageDown v-else class="w-4 h-4" />
    </button>
    <span role="status"
      class="absolute right-0 top-full z-10 mt-1 rounded bg-gray-900 text-xs font-medium text-white pointer-events-none">
      <span v-if="isDone || state === 'Failed'" class="block px-2 py-1">{{ state }}</span>
    </span>
  </span>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import { Check, ImageDown, Loader2, X } from 'lucide-vue-next'
import { copyAsImage } from '@/lib/copyAsImage'

const props = defineProps({
  caption: { type: String, default: '' },
  filename: { type: String, required: true }
})

const LABELS = { copied: 'Copied', shared: 'Shared', downloaded: 'Saved', cancelled: '' }

const button = ref(null)
const state = ref('') // '', 'busy', or the label on show
const isDone = computed(() => ['Copied', 'Shared', 'Saved'].includes(state.value))
let resetTimer = null

async function copy() {
  clearTimeout(resetTimer)
  state.value = 'busy'
  try {
    const target = button.value.closest('[data-copy-image]')
    state.value = LABELS[await copyAsImage(target, props.caption, props.filename)]
  } catch (err) {
    console.error('Copy image failed:', err)
    state.value = 'Failed'
  }
  resetTimer = setTimeout(() => { state.value = '' }, 2000)
}

onBeforeUnmount(() => clearTimeout(resetTimer))
</script>
