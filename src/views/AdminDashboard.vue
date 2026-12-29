<template>
  <div class="admin-dash min-h-screen text-white pb-8">
    <!-- ───────────────────────── Sticky header ───────────────────────── -->
    <header class="dash-header sticky top-0 z-30">
      <div class="flex flex-wrap items-center gap-3 px-4 pt-3.5 pb-3">
        <div class="flex flex-col gap-0.5 mr-auto min-w-[150px]">
          <div class="text-[11px] font-semibold tracking-[.14em] uppercase text-white/40">JLR · Operations</div>
          <h1 class="text-[18px] font-bold tracking-[-.01em] leading-tight">
            {{ viewType === 'weekly' ? 'Weekly Dashboard' : 'Monthly Dashboard' }}
          </h1>
        </div>

        <!-- Period stepper -->
        <div class="seg flex items-center gap-0.5 p-[3px]">
          <button type="button" class="step-btn" :aria-label="viewType === 'weekly' ? 'Previous week' : 'Previous month'"
            @click="stepPeriod(-1)">‹</button>

          <div
            class="relative flex flex-col items-center gap-px px-3 min-w-[136px] rounded-[9px] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-green-400">
            <span class="mono text-[13.5px] font-semibold whitespace-nowrap">{{ rangeLabel }}</span>
            <span class="text-[10px] font-semibold tracking-[.08em] uppercase" :style="{ color: periodTagColor }">{{
              periodTag }}</span>
            <input v-if="viewType === 'weekly'" id="week-ending" type="date" v-model="selectedDate"
              aria-label="Select a date in the payroll period"
              class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            <input v-else id="month-select" type="month" v-model="selectedMonth" aria-label="Select month"
              class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
          </div>

          <button type="button" class="step-btn" :class="canGoNext ? '' : 'is-disabled'" :disabled="!canGoNext"
            :aria-label="viewType === 'weekly' ? 'Next week' : 'Next month'" @click="stepPeriod(1)">›</button>
        </div>

        <!-- Weekly | Monthly -->
        <div class="seg flex items-center gap-0.5 p-[3px]">
          <button v-for="tab in ['weekly', 'monthly']" :key="tab" type="button" class="seg-btn"
            :class="viewType === tab ? 'is-on' : ''" :aria-pressed="viewType === tab" @click="viewType = tab">
            {{ tab === 'weekly' ? 'Weekly' : 'Monthly' }}
          </button>
        </div>

        <button type="button" class="cta-green" @click="router.push('/payroll')">Review payout</button>
      </div>

      <!-- Nav pills -->
      <nav class="nb flex gap-2 px-4 pb-3 overflow-x-auto" aria-label="Dashboard sections">
        <router-link v-for="link in navLinks" :key="link.to" :to="link.to" class="pill">{{ link.label }}</router-link>
      </nav>
    </header>

    <div class="flex flex-col gap-3.5 p-4">

      <!-- ──────────────── Profit hero + payroll card ──────────────── -->
      <div class="flex flex-wrap gap-3.5">
        <!-- Profit hero -->
        <section class="card flex-[2_1_380px] flex flex-col gap-3.5 p-[18px]">
          <div class="flex items-start justify-between gap-3 flex-wrap">
            <div class="flex flex-col gap-1.5">
              <h2 class="text-[11px] font-semibold tracking-[.13em] uppercase text-white/40">
                Profit this {{ periodWord }}
              </h2>
              <div class="flex items-baseline gap-2.5 flex-wrap">
                <div class="mono font-bold tracking-[-.03em] leading-none"
                  :class="displayProfit >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'"
                  style="font-size:clamp(30px,5vw,42px)">
                  {{ peso(displayProfit) }}
                </div>
                <div class="mono text-[12.5px] font-semibold" :style="{ color: profitDelta.color }">
                  {{ profitDelta.text }}
                </div>
              </div>
            </div>

            <div class="seg flex gap-0.5 p-[3px]">
              <button v-for="type in ['all', 'inhouse', 'subcon']" :key="type" type="button" class="seg-btn seg-btn-sm"
                :class="salesView === type ? 'is-on' : ''" :aria-pressed="salesView === type" @click="salesView = type">
                {{ type === 'all' ? 'All' : type === 'inhouse' ? 'In-House' : 'Subcon' }}
              </button>
            </div>
          </div>

          <div class="flex h-2.5 rounded-full overflow-hidden gap-0.5" style="background:rgba(255,255,255,.06)"
            role="img" :aria-label="`Profit ${marginPct}% of sales, cost ${costPct}% of sales`">
            <div style="background:#4ade80" :style="{ width: profitBarWidth }"></div>
            <div style="background:rgba(248,113,113,.75)" :style="{ width: costBarWidth }"></div>
          </div>

          <div class="grid gap-3" style="grid-template-columns:repeat(auto-fit,minmax(112px,1fr))">
            <div class="flex flex-col gap-[3px]">
              <div class="text-[11px] font-semibold tracking-[.1em] uppercase text-white/35">Sales</div>
              <div class="mono text-[17px] font-semibold text-white">{{ peso(displaySales) }}</div>
            </div>
            <div class="flex flex-col gap-[3px]">
              <div class="text-[11px] font-semibold tracking-[.1em] uppercase text-white/35">Cost</div>
              <div class="mono text-[17px] font-semibold text-[#f87171]">{{ peso(displayCost) }}</div>
            </div>
            <div class="flex flex-col gap-[3px]">
              <div class="text-[11px] font-semibold tracking-[.1em] uppercase text-white/35">Margin</div>
              <div class="mono text-[17px] font-semibold text-white">{{ marginPct }}%</div>
            </div>
          </div>

          <div class="h-px" style="background:rgba(255,255,255,.07)"></div>

          <div class="grid gap-y-2 gap-x-5" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
            <div v-for="row in ledgerRows" :key="row.label" class="flex items-baseline justify-between gap-2.5">
              <div class="text-[12.5px] text-white/50">{{ row.label }}</div>
              <div class="mono text-[12.5px] font-semibold" :style="{ color: row.color }">{{ row.value }}</div>
            </div>
          </div>
          <p v-if="salesView !== 'all'" class="text-[11px] text-white/30 -mt-1">
            Cost lines are company-wide · sales above reflect the
            {{ salesView === 'inhouse' ? 'in-house' : 'subcon' }} view
          </p>
        </section>

        <!-- Payroll card -->
        <section class="payroll-card flex-[1_1_290px] flex flex-col gap-3.5 p-[18px]">
          <div class="flex items-center justify-between gap-2.5">
            <h2 class="text-[11px] font-semibold tracking-[.13em] uppercase" style="color:rgba(134,239,172,.75)">
              Payroll to be paid
            </h2>
            <div class="text-[10px] font-bold tracking-[.08em] px-2 py-1 rounded-full"
              style="color:#052e13;background:#4ade80">{{ payrollTag }}</div>
          </div>
          <div class="flex flex-col gap-1">
            <div class="mono font-bold tracking-[-.03em] leading-none text-white"
              style="font-size:clamp(28px,4.6vw,38px)">
              {{ peso(computedTotalPayroll, true) }}
            </div>
            <div class="text-[12.5px] text-white/50">
              {{ filteredPayoutBreakdown.length }} employee{{ filteredPayoutBreakdown.length === 1 ? '' : 's' }} ·
              {{ peso(computedGrossPayroll, true) }} gross
            </div>
          </div>
          <div class="flex flex-col gap-[7px]">
            <div v-for="bit in payrollBits" :key="bit.label" class="flex items-baseline justify-between gap-2.5">
              <div class="text-[12.5px] text-white/55">{{ bit.label }}</div>
              <div class="mono text-[12.5px] font-semibold" :style="{ color: bit.color }">{{ bit.value }}</div>
            </div>
          </div>
          <button type="button" class="ghost-btn mt-auto" @click="scrollToPayout">Open payout breakdown</button>
        </section>
      </div>

      <!-- ──────────────────────── KPI grid ──────────────────────── -->
      <div class="grid gap-3" style="grid-template-columns:repeat(auto-fit,minmax(158px,1fr))">
        <div v-for="kpi in kpis" :key="kpi.label" class="card flex flex-col gap-[9px] p-3.5 min-h-[104px]">
          <div class="text-[10.5px] font-semibold tracking-[.11em] uppercase text-white/40 leading-[1.3]">
            {{ kpi.label }}
          </div>
          <div class="flex items-baseline gap-[7px] flex-wrap">
            <div class="mono text-[22px] font-bold tracking-[-.02em] leading-none" :style="{ color: kpi.color }">
              {{ kpi.value }}
            </div>
            <div v-if="kpi.delta" class="mono text-[11.5px] font-semibold" :style="{ color: kpi.deltaColor }">
              {{ kpi.delta }}
            </div>
          </div>
          <div class="mt-auto flex flex-col gap-[5px]">
            <div v-if="kpi.hasBar" class="flex h-[5px] rounded-full overflow-hidden gap-0.5"
              style="background:rgba(255,255,255,.07)">
              <div style="background:#4ade80" :style="{ width: kpi.barA }"></div>
              <div style="background:#60a5fa" :style="{ width: kpi.barB }"></div>
            </div>
            <div class="text-[11.5px] text-white/40 leading-[1.35]">{{ kpi.sub }}</div>
          </div>
        </div>
      </div>

      <!-- ─────────────────── Operational expenses ─────────────────── -->
      <section class="card flex flex-col gap-3.5 p-[18px]">
        <div class="flex items-end justify-between gap-3 flex-wrap">
          <div class="flex flex-col gap-1">
            <h2 class="text-[11px] font-semibold tracking-[.13em] uppercase text-white/40">Operational expenses</h2>
            <div class="flex items-baseline gap-2.5">
              <div class="mono text-[26px] font-bold tracking-[-.02em] text-[#f87171]">
                {{ peso(operationalExpenses) }}
              </div>
              <div class="text-[12px] text-white/40">
                from petty cash · {{ operationalTxCount }} transaction{{ operationalTxCount === 1 ? '' : 's' }}
              </div>
            </div>
          </div>
          <div v-if="operationalCategories.length" class="text-[11.5px] text-white/35">
            Tap a category for its transactions
          </div>
        </div>

        <div v-if="operationalCategories.length" class="flex h-3 rounded-full overflow-hidden gap-0.5"
          style="background:rgba(255,255,255,.06)">
          <button v-for="cat in operationalCategories" :key="'bar-' + cat.name" type="button" class="cat-slice"
            :style="{ background: cat.color, width: cat.pct, opacity: cat.barOpacity }" :aria-expanded="cat.open"
            :aria-label="`${cat.name}: ${cat.amount}, ${cat.share}`" @click="toggleCategoryExpansion(cat.name)"></button>
        </div>

        <div v-if="operationalCategories.length" class="grid gap-2.5"
          style="grid-template-columns:repeat(auto-fit,minmax(252px,1fr))">
          <div v-for="cat in operationalCategories" :key="cat.name" class="flex flex-col rounded-xl overflow-hidden"
            :style="{ background: cat.cardBg, border: '1px solid ' + cat.cardBorder }">
            <button type="button" class="cat-head" :aria-expanded="cat.open" @click="toggleCategoryExpansion(cat.name)">
              <span class="w-2 h-2 rounded-full flex-none" :style="{ background: cat.color }"></span>
              <span class="flex flex-col gap-0.5 mr-auto text-left min-w-0">
                <span class="text-[13.5px] font-semibold text-white truncate">{{ cat.name }}</span>
                <span class="text-[11px] text-white/40">{{ cat.txLabel }} · {{ cat.share }}</span>
              </span>
              <span class="mono text-[14.5px] font-bold text-[#f87171]">{{ cat.amount }}</span>
              <span class="text-[11px] text-white/35 w-3 text-center" aria-hidden="true">{{ cat.open ? '–' : '+' }}</span>
            </button>
            <div v-if="cat.open" class="flex flex-col gap-0.5 px-3.5 pb-3">
              <div v-for="item in cat.items" :key="item.id"
                class="flex items-center justify-between gap-2.5 py-2 border-t"
                style="border-color:rgba(255,255,255,.06)">
                <div class="flex flex-col gap-px min-w-0">
                  <div class="text-[12.5px] text-white/80 truncate">{{ item.note || 'No description' }}</div>
                  <div class="text-[10.5px] text-white/35">{{ formatExpenseDate(item.date) }}</div>
                </div>
                <div class="mono text-[12.5px] font-semibold text-white/65 whitespace-nowrap">
                  {{ peso(parseFloat(item.amount) || 0) }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-else class="text-[12.5px] text-white/35 py-2">
          No operational expenses recorded this {{ periodWord }}.
        </div>
      </section>

      <!-- ──────────────────── Payout breakdown ──────────────────── -->
      <section ref="payoutSection" class="card flex flex-col gap-3.5 p-[18px]">
        <div class="flex items-end justify-between gap-3 flex-wrap">
          <div class="flex flex-col gap-1">
            <h2 class="text-[11px] font-semibold tracking-[.13em] uppercase text-white/40">Payout breakdown</h2>
            <div class="text-[12.5px] text-white/45">{{ payoutSub }}</div>
          </div>
          <div class="seg flex gap-0.5 p-[3px]">
            <button v-for="v in payoutViews" :key="v.key" type="button" class="seg-btn seg-btn-md"
              :class="payoutView === v.key ? 'is-on' : ''" :aria-pressed="payoutView === v.key"
              @click="payoutView = v.key">{{ v.label }}</button>
          </div>
        </div>

        <!-- Cards -->
        <div v-if="payoutView === 'cards'">
          <div v-if="payoutCards.length" class="grid gap-2.5"
            style="grid-template-columns:repeat(auto-fit,minmax(292px,1fr))">
            <router-link v-for="person in payoutCards" :key="person.id"
              :to="payoutLink(person.id)" class="payout-card">
              <div class="flex items-baseline justify-between gap-2.5">
                <div class="flex items-baseline gap-2 min-w-0">
                  <div class="text-[15px] font-semibold text-white truncate">{{ person.name }}</div>
                  <div class="mono text-[11.5px] text-white/35 whitespace-nowrap">gross {{ person.gross }}</div>
                </div>
                <div class="mono text-[18px] font-bold text-[#4ade80] whitespace-nowrap">{{ person.net }}</div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <div v-for="chip in person.chips" :key="chip.label"
                  class="flex items-center gap-1.5 px-2.5 py-[5px] rounded-lg"
                  :style="{ background: chip.bg, border: '1px solid ' + chip.border }">
                  <span class="text-[11px] text-white/55">{{ chip.label }}</span>
                  <span class="mono text-[11.5px] font-semibold" :style="{ color: chip.color }">{{ chip.value }}</span>
                </div>
                <div v-if="!person.chips.length" class="text-[11.5px] text-white/30 py-[5px]">
                  No deductions this {{ periodWord }}
                </div>
              </div>
            </router-link>
          </div>
          <p v-else class="text-[12.5px] text-white/35 py-2">No confirmed payouts for this {{ periodWord }}.</p>
        </div>

        <!-- Table -->
        <div v-else-if="payoutView === 'table'" data-copy-image>
          <div class="flex justify-end mb-2" data-html2canvas-ignore>
            <CopyImageButton :caption="`Payout breakdown · ${rangeLabel}`" :filename="imageName('payout')" />
          </div>
          <div class="nb overflow-x-auto pb-1">
          <table class="payout-table">
            <thead>
              <tr>
                <th scope="col" class="th-name">Name</th>
                <th scope="col">Gross</th>
                <th scope="col" v-for="col in tableCols" :key="col">{{ col }}</th>
                <th scope="col">Net</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="person in filteredPayoutBreakdown" :key="person.id" tabindex="0"
                @click="$router.push(payoutLink(person.id))"
                @keydown.enter="$router.push(payoutLink(person.id))">
                <td class="th-name font-semibold text-white">
                  <router-link :to="payoutLink(person.id)" class="hover:underline"
                    @click.stop>{{ person.name }}</router-link>
                </td>
                <td class="mono">{{ cell(person.gross) }}</td>
                <td class="mono neg">{{ cell(person.cashAdvance) }}</td>
                <td class="mono neg">{{ cell(person.savings) }}</td>
                <td class="mono neg">{{ cell(person.contributions) }}</td>
                <td class="mono neg">{{ cell(person.deductibles) }}</td>
                <td class="mono pos">{{ cell(person.commission) }}</td>
                <td class="mono pos">{{ cell(person.allowance) }}</td>
                <td class="mono pos">{{ cell(person.refund) }}</td>
                <td class="mono net">{{ cell(person.total) }}</td>
              </tr>
              <tr v-if="!filteredPayoutBreakdown.length">
                <td colspan="10" class="text-white/35 text-center">
                  No confirmed payouts for this {{ periodWord }}.
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" class="th-name">Total ({{ filteredPayoutBreakdown.length }})</th>
                <td class="mono">₱{{ totalColumn('gross') }}</td>
                <td class="mono neg">₱{{ totalColumn('cashAdvance') }}</td>
                <td class="mono neg">₱{{ totalColumn('savings') }}</td>
                <td class="mono neg">₱{{ totalColumn('contributions') }}</td>
                <td class="mono neg">₱{{ totalColumn('deductibles') }}</td>
                <td class="mono pos">₱{{ totalColumn('commission') }}</td>
                <td class="mono pos">₱{{ totalColumn('allowance') }}</td>
                <td class="mono pos">₱{{ totalColumn('refund') }}</td>
                <td class="mono net">₱{{ totalColumn('total') }}</td>
              </tr>
            </tfoot>
          </table>
          </div>
        </div>

        <!-- Split (Group A / Group B) — preserved feature, restyled -->
        <div v-else class="flex flex-col gap-3.5">
          <div class="grid gap-3" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
            <div class="group-box group-a">
              <div class="flex items-center justify-between mb-2 gap-2">
                <input v-model="groupAName" type="text" placeholder="Group A Name" aria-label="Group A name"
                  class="bg-transparent text-[#93c5fd] font-semibold text-sm border-none w-full focus:outline-none" />
                <span class="text-[11px] text-blue-300/80 whitespace-nowrap">{{ groupAEmployees.length }} selected</span>
              </div>
              <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                <label v-for="emp in availableEmployees" :key="'a-' + emp.id" class="chip-toggle"
                  :class="groupAEmployees.includes(emp.id) ? 'chip-on-a' : ''">
                  <input type="checkbox" class="sr-only" :checked="groupAEmployees.includes(emp.id)"
                    @change="toggleGroupA(emp.id)" />
                  {{ emp.name }}
                </label>
              </div>
            </div>

            <div class="group-box group-b">
              <div class="flex items-center justify-between mb-2 gap-2">
                <input v-model="groupBName" type="text" placeholder="Group B Name" aria-label="Group B name"
                  class="bg-transparent text-[#d8b4fe] font-semibold text-sm border-none w-full focus:outline-none" />
                <span class="text-[11px] text-purple-300/80 whitespace-nowrap">
                  {{ groupBEmployees.length }} selected
                </span>
              </div>
              <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                <label v-for="emp in availableEmployees" :key="'b-' + emp.id" class="chip-toggle"
                  :class="groupBEmployees.includes(emp.id) ? 'chip-on-b' : ''">
                  <input type="checkbox" class="sr-only" :checked="groupBEmployees.includes(emp.id)"
                    @change="toggleGroupB(emp.id)" />
                  {{ emp.name }}
                </label>
              </div>
            </div>
          </div>

          <template v-for="grp in splitGroups" :key="grp.key">
            <div v-if="grp.rows.length" data-copy-image class="flex flex-col gap-2.5">
              <div class="flex items-center justify-between gap-3">
                <h3 class="text-[13px] font-semibold" :style="{ color: grp.accent }">{{ grp.name }}</h3>
                <CopyImageButton :caption="rangeLabel" :filename="imageName(grp.name)" />
              </div>
              <div class="nb overflow-x-auto pb-1">
                <table class="payout-table">
                  <thead>
                    <tr>
                      <th scope="col" class="th-name">Name</th>
                      <th scope="col">Gross</th>
                      <th scope="col" v-for="col in tableCols" :key="grp.key + col">{{ col }}</th>
                      <th scope="col">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="person in grp.rows" :key="grp.key + '-' + person.id" tabindex="0"
                      @click="$router.push(payoutLink(person.id))"
                      @keydown.enter="$router.push(payoutLink(person.id))">
                      <td class="th-name font-semibold text-white">
                        <router-link :to="payoutLink(person.id)" class="hover:underline"
                          @click.stop>{{ person.name }}</router-link>
                      </td>
                      <td class="mono">{{ cell(person.gross) }}</td>
                      <td class="mono neg">{{ cell(person.cashAdvance) }}</td>
                      <td class="mono neg">{{ cell(person.savings) }}</td>
                      <td class="mono neg">{{ cell(person.contributions) }}</td>
                      <td class="mono neg">{{ cell(person.deductibles) }}</td>
                      <td class="mono pos">{{ cell(person.commission) }}</td>
                      <td class="mono pos">{{ cell(person.allowance) }}</td>
                      <td class="mono pos">{{ cell(person.refund) }}</td>
                      <td class="mono net">{{ cell(person.total) }}</td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" class="th-name">Total ({{ grp.rows.length }})</th>
                      <td class="mono">₱{{ totalColumnForGroup(grp.rows, 'gross') }}</td>
                      <td class="mono neg">₱{{ totalColumnForGroup(grp.rows, 'cashAdvance') }}</td>
                      <td class="mono neg">₱{{ totalColumnForGroup(grp.rows, 'savings') }}</td>
                      <td class="mono neg">₱{{ totalColumnForGroup(grp.rows, 'contributions') }}</td>
                      <td class="mono neg">₱{{ totalColumnForGroup(grp.rows, 'deductibles') }}</td>
                      <td class="mono pos">₱{{ totalColumnForGroup(grp.rows, 'commission') }}</td>
                      <td class="mono pos">₱{{ totalColumnForGroup(grp.rows, 'allowance') }}</td>
                      <td class="mono pos">₱{{ totalColumnForGroup(grp.rows, 'refund') }}</td>
                      <td class="mono net">₱{{ totalColumnForGroup(grp.rows, 'total') }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </template>

          <p v-if="!groupAEmployees.length && !groupBEmployees.length"
            class="text-center py-6 text-[12.5px] text-white/40">
            Tap employee names above to add them to each group
          </p>
        </div>

        <!-- Footer -->
        <div class="flex flex-wrap items-center gap-3 pt-3 border-t" style="border-color:rgba(255,255,255,.07)">
          <div class="flex flex-col gap-0.5 mr-auto">
            <div class="text-[11px] font-semibold tracking-[.1em] uppercase text-white/35">Net to release</div>
            <div class="mono text-[20px] font-bold text-white">{{ peso(computedTotalPayroll, true) }}</div>
          </div>
          <button type="button" class="ghost-btn" @click="exportPayoutSheet">Export sheet</button>
          <button type="button" class="cta-green" @click="router.push('/payroll')">Mark as paid</button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { localToday, weekRange, monthRange, addDaysStr } from '@/lib/dateRanges'
import { resolveReportPeriod } from '@/lib/payrollPeriod'
import CopyImageButton from '@/components/CopyImageButton.vue'

const route = useRoute()
const router = useRouter()

const selectedDate = ref(localToday()) // Any date inside the weekly period
// Weekly payroll period on screen, between two stock counts. fetchKPIs() sets
// it; the plain Sat-Fri week only stands in until the first load.
const period = ref({ ...weekRange(localToday()), count: weekRange(localToday()).saturday, days: 7 })
const selectedMonth = ref(localToday().slice(0, 7)) // YYYY-MM format
const viewType = ref('weekly') // 'weekly' or 'monthly'
const loading = ref(false)
const deliveriesCount = ref(0)
const totalEmployeeSavings = ref(0) // All-time accumulated savings across all employees
const totalSalaries = ref(0)
const deliveriesByCategory = ref({ singleWall: 0, doubleWall: 0 })
const deliveriesPercentChange = ref(0)
const payoutBreakdown = ref([])
const selectedEmployees = ref([]) // For filtering payout table by employee
const showEmployeeFilter = ref(false) // Toggle filter dropdown
const payoutView = ref('cards') // 'cards' | 'table' | 'split' (was splitTableEnabled)
const groupAEmployees = ref([]) // Employees in Group A
const groupBEmployees = ref([]) // Employees in Group B
const groupAName = ref('Bodega 1') // Customizable group name
const groupBName = ref('Bodega 2') // Customizable group name
const grossSalesTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const grossCostTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const profitTotal = ref({ all: 0, inhouse: 0, subcon: 0 })
const salesView = ref('all') // 'all', 'inhouse', 'subcon'
const inhouseLaborCost = ref(0) // Labor cost from in-house deliveries (qty × price_per_unit)

// Previous-period figures — used only for the hero's profit delta.
const lastPeriodSales = ref({ all: 0, inhouse: 0, subcon: 0 })
const lastPeriodCost = ref({ all: 0, inhouse: 0, subcon: 0 })
const lastPeriodLaborCost = ref(0)
const lastPeriodPayroll = ref(0)

const payoutSection = ref(null)

// --- Shareable URL state -----------------------------------------------------
// ?view=weekly|monthly, ?week=yyyy-MM-dd, ?month=yyyy-MM, ?sales=all|inhouse|subcon
// Params matching the defaults are omitted to keep URLs clean.
const VIEW_TYPES = ['weekly', 'monthly']
const SALES_VIEWS = ['all', 'inhouse', 'subcon']
const DEFAULT_VIEW_TYPE = 'weekly'
const DEFAULT_SALES_VIEW = 'all'
const defaultMonth = localToday().slice(0, 7)

// Read once at setup — the refs drive all state from here on, so no route watcher.
function initFromQuery() {
  const q = route.query
  const view = Array.isArray(q.view) ? q.view[0] : q.view
  const week = Array.isArray(q.week) ? q.week[0] : q.week
  const month = Array.isArray(q.month) ? q.month[0] : q.month
  const sales = Array.isArray(q.sales) ? q.sales[0] : q.sales

  if (VIEW_TYPES.includes(view)) viewType.value = view
  if (typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week)) {
    selectedDate.value = week
  }
  if (typeof month === 'string' && /^\d{4}-\d{2}$/.test(month)) {
    selectedMonth.value = month
  }
  if (SALES_VIEWS.includes(sales)) salesView.value = sales
}

function syncQuery() {
  const query = { ...route.query }

  if (viewType.value === DEFAULT_VIEW_TYPE) delete query.view
  else query.view = viewType.value

  if (viewType.value === 'weekly' && selectedDate.value !== localToday()) {
    query.week = selectedDate.value
  } else {
    delete query.week
  }

  if (viewType.value === 'monthly' && selectedMonth.value !== defaultMonth) {
    query.month = selectedMonth.value
  } else {
    delete query.month
  }

  if (salesView.value === DEFAULT_SALES_VIEW) delete query.sales
  else query.sales = salesView.value

  // Skip no-op navigations (Vue Router rejects duplicate locations).
  const norm = (q) => JSON.stringify(Object.keys(q).sort().map(k => [k, q[k]]))
  if (norm(query) === norm(route.query)) return
  router.replace({ query }).catch(() => {})
}

initFromQuery()

// Computed: Total payroll from breakdown (net - what workers receive)
const computedTotalPayroll = computed(() => {
  return payoutBreakdown.value.reduce((sum, person) => {
    const total = parseFloat(person.total) || 0
    return sum + total
  }, 0)
})

// Computed: Total gross payroll (before deductions - actual labor cost)
const computedGrossPayroll = computed(() => {
  return payoutBreakdown.value.reduce((sum, person) => {
    const gross = parseFloat(person.gross) || 0
    return sum + gross
  }, 0)
})

// Computed: Payroll adjustments (net payroll minus gross payroll)
// This is commissions + allowances - deductions (CA, savings, SSS, loans)
const payrollAdjustments = computed(() => {
  return computedTotalPayroll.value - computedGrossPayroll.value
})

// Computed: Separate operational and raw materials expenses
const operationalExpenses = computed(() => {
  return weeklyExpenses.value
    .filter(e => e.category !== 'Raw Materials')
    .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
})

const rawMaterialsExpenses = computed(() => {
  return weeklyExpenses.value
    .filter(e => e.category === 'Raw Materials')
    .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
})

const operationalByCategory = computed(() => {
  const categoryMap = {}
  weeklyExpenses.value
    .filter(e => e.category !== 'Raw Materials')
    .forEach(expense => {
      const category = expense.category || 'Uncategorized'
      if (!categoryMap[category]) {
        categoryMap[category] = { total: 0, count: 0, items: [] }
      }
      categoryMap[category].total += parseFloat(expense.amount) || 0
      categoryMap[category].count += 1
      categoryMap[category].items.push(expense)
    })
  return categoryMap
})

const rawMaterialsByCategory = computed(() => {
  const descriptionMap = {}
  weeklyExpenses.value
    .filter(e => e.category === 'Raw Materials')
    .forEach(expense => {
      const description = expense.note || 'No description'
      if (!descriptionMap[description]) {
        descriptionMap[description] = { total: 0, count: 0, items: [] }
      }
      descriptionMap[description].total += parseFloat(expense.amount) || 0
      descriptionMap[description].count += 1
      descriptionMap[description].items.push(expense)
    })
  return descriptionMap
})

// CashTracker integration
const weeklyExpenses = ref([])
const weeklyScrapRevenue = ref(0)
const totalWeeklyExpenses = ref(0)
const expensesByCategory = ref({})

// Last week comparisons
const lastWeekExpenses = ref(0)
const lastWeekScrapRevenue = ref(0)
const expensesPercentChange = ref(0)
const scrapPercentChange = ref(0)

// Expense card expansion
const expandedCategories = ref(new Set())

// Filtered payout breakdown based on selected employees
const filteredPayoutBreakdown = computed(() => {
  if (selectedEmployees.value.length === 0) {
    return payoutBreakdown.value
  }
  return payoutBreakdown.value.filter(p => selectedEmployees.value.includes(p.id))
})

// Get all employee names for the filter dropdown
const availableEmployees = computed(() => {
  return payoutBreakdown.value.map(p => ({ id: p.id, name: p.name }))
})

// Toggle employee selection
function toggleEmployeeSelection(employeeId) {
  const index = selectedEmployees.value.indexOf(employeeId)
  if (index === -1) {
    selectedEmployees.value.push(employeeId)
  } else {
    selectedEmployees.value.splice(index, 1)
  }
}

// Select all employees
function selectAllEmployees() {
  selectedEmployees.value = payoutBreakdown.value.map(p => p.id)
}

// Clear employee selection
function clearEmployeeSelection() {
  selectedEmployees.value = []
}

// Toggle employee in Group A
function toggleGroupA(employeeId) {
  const index = groupAEmployees.value.indexOf(employeeId)
  if (index === -1) {
    groupAEmployees.value.push(employeeId)
    // Remove from Group B if present
    const bIndex = groupBEmployees.value.indexOf(employeeId)
    if (bIndex !== -1) groupBEmployees.value.splice(bIndex, 1)
  } else {
    groupAEmployees.value.splice(index, 1)
  }
}

// Toggle employee in Group B
function toggleGroupB(employeeId) {
  const index = groupBEmployees.value.indexOf(employeeId)
  if (index === -1) {
    groupBEmployees.value.push(employeeId)
    // Remove from Group A if present
    const aIndex = groupAEmployees.value.indexOf(employeeId)
    if (aIndex !== -1) groupAEmployees.value.splice(aIndex, 1)
  } else {
    groupBEmployees.value.splice(index, 1)
  }
}

// Computed: Group A payout breakdown
const groupAPayoutBreakdown = computed(() => {
  return payoutBreakdown.value.filter(p => groupAEmployees.value.includes(p.id))
})

// Computed: Group B payout breakdown
const groupBPayoutBreakdown = computed(() => {
  return payoutBreakdown.value.filter(p => groupBEmployees.value.includes(p.id))
})

// Helper function to calculate totals for a specific group
function totalColumnForGroup(group, key) {
  const sum = group.reduce((total, p) => {
    const num = parseFloat(p[key])
    return total + (isNaN(num) ? 0 : num)
  }, 0)
  return sum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// The payslip page looks payouts up by week_start, the period's first day.
function payoutLink(id) {
  const week = viewType.value === 'weekly' ? period.value.start : selectedDate.value
  return `/payout/${id}?week=${week}`
}

async function getRange() {
  if (viewType.value === 'monthly') {
    const { start, end, prevStart, prevEnd } = monthRange(selectedMonth.value)
    return { start, end, lastStart: prevStart, lastEnd: prevEnd }
  }

  // Weekly: the payroll period runs between two stock counts
  period.value = await resolveReportPeriod(supabase, selectedDate.value)
  const { start, end, prevStart, prevEnd } = period.value
  return { start, end, lastStart: prevStart, lastEnd: prevEnd }
}

function totalColumn(key) {
  const sum = filteredPayoutBreakdown.value.reduce((total, p) => {
    const num = parseFloat(p[key])
    return total + (isNaN(num) ? 0 : num)
  }, 0)
  return sum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// Numeric counterpart of totalColumn() — for the payroll card / KPI subtitles.
function sumColumn(key) {
  return filteredPayoutBreakdown.value.reduce((total, p) => {
    const num = parseFloat(p[key])
    return total + (isNaN(num) ? 0 : num)
  }, 0)
}

function toggleCategoryExpansion(categoryName) {
  const expanded = expandedCategories.value
  if (expanded.has(categoryName)) {
    expanded.delete(categoryName)
  } else {
    expanded.add(categoryName)
  }
  expandedCategories.value = new Set(expanded)
}

function formatExpenseDate(dateStr) {
  if (!dateStr) return 'Unknown date'

  // Parse 'yyyy-MM-dd' as LOCAL midnight. `new Date('yyyy-MM-dd')` is UTC midnight,
  // which in UTC+8 compares as the previous local day before 8 AM.
  const date = new Date(String(dateStr).slice(0, 10) + 'T00:00:00')
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  // Check if it's today
  if (date.toDateString() === today.toDateString()) {
    return 'Today'
  }

  // Check if it's yesterday
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Yesterday'
  }

  // Check if it's within this week (Sunday to Saturday)
  const startOfWeek = new Date(today)
  startOfWeek.setDate(today.getDate() - today.getDay())

  if (date >= startOfWeek && date < today) {
    return date.toLocaleDateString('en-US', { weekday: 'long' })
  }

  // For older dates, show month and day
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// --- Presentation helpers ----------------------------------------------------

function peso(n, dec = false) {
  const num = Number(n) || 0
  const v = Math.abs(num)
  const s = dec
    ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Math.round(v).toLocaleString('en-US')
  return (num < 0 ? '−₱' : '₱') + s
}

function pctOf(a, b) {
  if (!b) return 0
  return Math.round((a / b) * 100)
}

function clampPct(n) {
  return Math.max(0, Math.min(100, n))
}

// Integer percent-change refs (deliveries / scrap / expenses) -> arrow + colour.
// `invert` marks metrics where a drop is the good outcome (expenses).
function pctDelta(n, invert = false) {
  if (!n) return { text: '', color: 'rgba(255,255,255,.3)' }
  const good = invert ? n < 0 : n > 0
  return {
    text: (n > 0 ? '↑' : '↓') + Math.abs(n) + '%',
    color: good ? 'rgba(74,222,128,.8)' : 'rgba(248,113,113,.8)'
  }
}

// Empty payout cells render as the design's dot rather than a blank.
function cell(value) {
  const num = parseFloat(value)
  return num
    ? '₱' + num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '·'
}

// 'yyyy-MM-dd' -> Date at LOCAL midnight (never UTC — see formatExpenseDate).
function localDate(dateStr) {
  return new Date(String(dateStr).slice(0, 10) + 'T00:00:00')
}

const periodWord = computed(() => {
  if (viewType.value === 'monthly') return 'month'
  return period.value.days === 7 ? 'week' : 'period'
})

const rangeLabel = computed(() => {
  if (viewType.value === 'monthly') {
    return localDate(selectedMonth.value + '-01').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
  }
  const { start, end, days } = period.value
  const s = localDate(start)
  const e = localDate(end)
  const sameYear = s.getFullYear() === e.getFullYear()
  const sameMonth = sameYear && s.getMonth() === e.getMonth()
  const left = sameYear
    ? s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : s.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const right = sameMonth
    ? String(e.getDate())
    : e.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const note = days === 7 ? '' : ` · ${days} ${days === 1 ? 'day' : 'days'}`
  return `${left} – ${right}, ${e.getFullYear()}${note}`
})

const isCurrentPeriod = computed(() => {
  if (viewType.value === 'monthly') return selectedMonth.value === localToday().slice(0, 7)
  return localToday() <= period.value.count
})

// No future periods.
const canGoNext = computed(() => !isCurrentPeriod.value)

// CUTOFF (+ TODAY on the Saturday itself) for the live period; past periods read
// from payoutBreakdown, which only ever holds confirmed payouts.
const periodTag = computed(() => {
  if (isCurrentPeriod.value) {
    if (viewType.value === 'weekly' && period.value.count === localToday()) return 'CUTOFF TODAY'
    return 'CUTOFF'
  }
  return payoutBreakdown.value.length ? 'PAID' : 'NO PAYROLL'
})

const periodTagColor = computed(() => (isCurrentPeriod.value ? '#4ade80' : 'rgba(255,255,255,.35)'))

const payrollTag = computed(() => {
  if (isCurrentPeriod.value) return 'DUE TODAY'
  return payoutBreakdown.value.length ? 'SETTLED' : 'NONE'
})

function stepPeriod(dir) {
  if (dir > 0 && !canGoNext.value) return
  if (viewType.value === 'monthly') {
    const [y, m] = selectedMonth.value.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + dir, 1))
    selectedMonth.value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  } else {
    // A period's first day is the count that closed the one before it
    selectedDate.value = dir < 0 ? period.value.start : addDaysStr(period.value.count, 1)
  }
  expandedCategories.value = new Set()
}

const navLinks = [
  { to: '/summary', label: 'View Summary' },
  { to: '/deliveries', label: 'Manage Deliveries' },
  { to: '/driver-tracking', label: 'Driver Tracking' },
  { to: '/task-management', label: 'Task Management' },
  { to: '/clients', label: 'Client Locations' }
]

// --- Hero figures ------------------------------------------------------------
// Exactly the formula the previous template displayed:
// Cost = gross cost − in-house labour + net payroll; Profit = Sales − Cost.
const displaySales = computed(() => grossSalesTotal.value[salesView.value] || 0)
const displayCost = computed(
  () => (grossCostTotal.value[salesView.value] || 0) - inhouseLaborCost.value + computedTotalPayroll.value
)
const displayProfit = computed(() => displaySales.value - displayCost.value)

const lastDisplaySales = computed(() => lastPeriodSales.value[salesView.value] || 0)
const lastDisplayCost = computed(
  () => (lastPeriodCost.value[salesView.value] || 0) - lastPeriodLaborCost.value + lastPeriodPayroll.value
)
const lastDisplayProfit = computed(() => lastDisplaySales.value - lastDisplayCost.value)

const marginPct = computed(() => pctOf(displayProfit.value, displaySales.value))
const costPct = computed(() => pctOf(displayCost.value, displaySales.value))
const profitBarWidth = computed(() => clampPct(marginPct.value) + '%')
const costBarWidth = computed(() => clampPct(costPct.value) + '%')

const profitDelta = computed(() => {
  const prev = lastDisplayProfit.value
  if (!prev) return { text: `first tracked ${periodWord.value}`, color: 'rgba(255,255,255,.3)' }
  const d = ((displayProfit.value - prev) / Math.abs(prev)) * 100
  const up = d >= 0
  return {
    text: `${up ? '↑' : '↓'}${Math.abs(d).toFixed(1)}% vs last ${periodWord.value}`,
    color: up ? 'rgba(74,222,128,.8)' : 'rgba(248,113,113,.8)'
  }
})

// Company-wide decomposition (the old "Sales Breakdown" block, always visible).
const ledgerRows = computed(() => {
  const scrap = weeklyScrapRevenue.value || 0
  const rows = [
    { label: 'Product Sales', value: Math.max(0, (grossSalesTotal.value.all || 0) - scrap), kind: 'in' },
    { label: 'Scrap Revenue', value: scrap, kind: 'in' },
    { label: 'Payroll', value: computedTotalPayroll.value, kind: 'out' },
    { label: 'Raw Materials', value: rawMaterialsExpenses.value, kind: 'out' },
    { label: 'Operational', value: operationalExpenses.value, kind: 'out' },
    { label: 'Subcon Expense', value: grossCostTotal.value.subcon || 0, kind: 'out' }
  ]
  return rows.map(r => ({
    label: r.label,
    value: peso(r.value, r.value % 1 !== 0),
    color: r.kind === 'in'
      ? 'rgba(255,255,255,.85)'
      : r.value === 0 ? 'rgba(255,255,255,.28)' : 'rgba(248,113,113,.85)'
  }))
})

const payrollBits = computed(() => {
  const ca = sumColumn('cashAdvance')
  const contrib = sumColumn('contributions') + sumColumn('deductibles')
  const allowance = sumColumn('allowance')
  return [
    { label: 'Gross', value: peso(computedGrossPayroll.value, true), color: 'rgba(255,255,255,.85)' },
    { label: 'Cash advance', value: peso(-ca, true), color: 'rgba(248,113,113,.85)' },
    { label: 'Contributions + loans', value: peso(-contrib, true), color: 'rgba(248,113,113,.85)' },
    { label: 'Allowance', value: '+' + peso(allowance, true), color: 'rgba(74,222,128,.85)' }
  ]
})

const operationalTxCount = computed(() =>
  Object.values(operationalByCategory.value).reduce((sum, c) => sum + (c.count || 0), 0)
)

const CATEGORY_COLORS = {
  'Others': '#60a5fa',
  'Fuel': '#fbbf24',
  'Toll Fees': '#c084fc',
  'Materials': '#4ade80',
  'Cash Advance': '#f87171',
  'Repairs': '#22d3ee'
}

const operationalCategories = computed(() => {
  const total = operationalExpenses.value
  const anyOpen = expandedCategories.value.size > 0
  return Object.entries(operationalByCategory.value)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([name, cat]) => {
      const open = expandedCategories.value.has(name)
      const share = pctOf(cat.total, total)
      return {
        name,
        open,
        items: cat.items,
        amount: peso(cat.total),
        color: CATEGORY_COLORS[name] || '#94a3b8',
        pct: clampPct(share) + '%',
        share: share + '% of total',
        txLabel: cat.count + (cat.count === 1 ? ' transaction' : ' transactions'),
        barOpacity: !anyOpen || open ? '1' : '.45',
        cardBg: open ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.02)',
        cardBorder: open ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.07)'
      }
    })
})

const kpis = computed(() => {
  const pcs = deliveriesCount.value || 0
  const single = deliveriesByCategory.value.singleWall || 0
  const double = deliveriesByCategory.value.doubleWall || 0
  const dDel = pctDelta(deliveriesPercentChange.value)
  const dScrap = pctDelta(scrapPercentChange.value)
  const dOps = pctDelta(expensesPercentChange.value, true)
  const savedThisPeriod = sumColumn('savings')
  const raw = rawMaterialsExpenses.value || 0
  const subcon = grossCostTotal.value.subcon || 0

  return [
    {
      label: 'Deliveries',
      value: pcs.toLocaleString('en-US'),
      delta: dDel.text, deltaColor: dDel.color, color: '#fff',
      sub: `Single ${single.toLocaleString('en-US')} · Double ${double.toLocaleString('en-US')}`,
      hasBar: true,
      barA: clampPct(pctOf(single, pcs)) + '%',
      barB: clampPct(pctOf(double, pcs)) + '%'
    },
    {
      label: 'Scrap revenue',
      value: peso(weeklyScrapRevenue.value || 0),
      delta: dScrap.text, deltaColor: dScrap.color, color: '#4ade80',
      sub: 'Added to in-house sales', hasBar: false
    },
    {
      label: 'Employee savings',
      value: peso(totalEmployeeSavings.value || 0),
      delta: '', deltaColor: 'rgba(255,255,255,.3)', color: '#60a5fa',
      sub: `+${peso(savedThisPeriod)} added this ${periodWord.value}`, hasBar: false
    },
    {
      label: 'Operational',
      value: peso(operationalExpenses.value),
      delta: dOps.text, deltaColor: dOps.color, color: '#f87171',
      sub: `${operationalTxCount.value} petty-cash transaction${operationalTxCount.value === 1 ? '' : 's'}`,
      hasBar: false
    },
    {
      label: 'Raw materials',
      value: peso(raw),
      delta: '', deltaColor: 'rgba(255,255,255,.3)',
      color: raw ? '#f87171' : 'rgba(255,255,255,.3)',
      sub: raw ? `Purchased this ${periodWord.value}` : 'Nothing recorded', hasBar: false
    },
    {
      label: 'Subcon expense',
      value: peso(subcon),
      delta: '', deltaColor: 'rgba(255,255,255,.3)',
      color: subcon ? '#fbbf24' : 'rgba(255,255,255,.3)',
      sub: subcon ? 'Paid to subcontractors' : 'No subcon deliveries', hasBar: false
    }
  ]
})

const payoutViews = [
  { key: 'cards', label: 'Cards' },
  { key: 'table', label: 'Table' },
  { key: 'split', label: 'Split' }
]

const tableCols = ['Cash Advance', 'Savings', 'Contributions', 'Deductibles (Loan)', 'Commission', 'Allowance', 'Refund']

const payoutSub = computed(() => {
  const n = filteredPayoutBreakdown.value.length
  if (!n) return `No confirmed payouts for this ${periodWord.value}`
  return `${n} employee${n === 1 ? '' : 's'} · net ${peso(computedTotalPayroll.value, true)} · ` +
    (isCurrentPeriod.value ? 'not yet released' : 'released')
})

const CHIP_DEFS = [
  ['cashAdvance', 'Cash adv', -1],
  ['savings', 'Savings', -1],
  ['contributions', 'Contrib', -1],
  ['deductibles', 'Loan', -1],
  ['commission', 'Commission', 1],
  ['allowance', 'Allowance', 1],
  ['refund', 'Refund', 1]
]

const payoutCards = computed(() =>
  filteredPayoutBreakdown.value.map(p => ({
    id: p.id,
    name: p.name,
    gross: peso(parseFloat(p.gross) || 0, true),
    net: peso(parseFloat(p.total) || 0, true),
    chips: CHIP_DEFS
      .filter(([key]) => parseFloat(p[key]) > 0)
      .map(([key, label, sign]) => ({
        label,
        value: (sign > 0 ? '+' : '−') + peso(parseFloat(p[key]) || 0, true),
        color: sign > 0 ? 'rgba(74,222,128,.9)' : 'rgba(248,113,113,.9)',
        bg: sign > 0 ? 'rgba(74,222,128,.08)' : 'rgba(248,113,113,.08)',
        border: sign > 0 ? 'rgba(74,222,128,.2)' : 'rgba(248,113,113,.2)'
      }))
  }))
)

const splitGroups = computed(() => [
  { key: 'a', name: groupAName.value || 'Group A', accent: '#93c5fd', rows: groupAPayoutBreakdown.value },
  { key: 'b', name: groupBName.value || 'Group B', accent: '#d8b4fe', rows: groupBPayoutBreakdown.value }
])

function imageName(name) {
  const dates = viewType.value === 'monthly'
    ? selectedMonth.value
    : `${period.value.start}-to-${period.value.end}`
  return `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${dates}`
}

function scrollToPayout() {
  payoutSection.value?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start'
  })
}

// Print-window export (same pattern as CompanySavings.vue's downloadPDF).
function exportPayoutSheet() {
  const rows = filteredPayoutBreakdown.value
  if (!rows.length) {
    alert(`No confirmed payouts to export for this ${periodWord.value}.`)
    return
  }

  const money = (v) => {
    const n = parseFloat(v)
    return n ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'
  }
  const generatedDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  })

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>JLR Payout Sheet — ${rangeLabel.value}</title>
      <style>
        @page { size: A4 landscape; margin: 0.5in; }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Arial, sans-serif; line-height: 1.4; color: #333; background: #fff; font-size: 11px; padding: 20px; }
        @media print { body { padding: 15px; } .no-print { display: none !important; } }
        .header { text-align: center; border-bottom: 3px solid #22c55e; padding-bottom: 15px; margin-bottom: 20px; }
        .company-name { font-size: 24px; font-weight: bold; color: #22c55e; margin-bottom: 5px; }
        .document-title { font-size: 18px; color: #374151; font-weight: 600; }
        .document-date { font-size: 12px; color: #6b7280; margin-top: 5px; }
        .summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 25px; }
        .summary-box { padding: 15px; border-radius: 8px; text-align: center; background: #f9fafb; border: 1px solid #d1d5db; }
        .summary-label { font-size: 11px; color: #6b7280; margin-bottom: 5px; }
        .summary-value { font-size: 20px; font-weight: bold; color: #16a34a; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 10px; }
        th, td { border: 1px solid #d1d5db; padding: 7px 6px; text-align: right; }
        th { background: #22c55e; color: #fff; font-weight: 600; font-size: 9px; }
        th:first-child, td:first-child { text-align: left; font-weight: 600; }
        tr:nth-child(even) td { background: #f9fafb; }
        tr.total-row td { background: #22c55e; color: #fff; font-weight: bold; border-color: #16a34a; }
        .footer { margin-top: 20px; padding-top: 15px; border-top: 1px solid #e5e7eb; text-align: center; color: #6b7280; font-size: 10px; }
        .no-print { margin-top: 30px; text-align: center; }
        .no-print button { padding: 12px 24px; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; margin: 0 5px; }
        .btn-print { background: #22c55e; color: #fff; }
        .btn-close { background: #6b7280; color: #fff; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company-name">JLR</div>
        <div class="document-title">Payout Sheet &mdash; ${rangeLabel.value}</div>
        <div class="document-date">Generated: ${generatedDate}</div>
      </div>

      <div class="summary-grid">
        <div class="summary-box">
          <div class="summary-label">Employees</div>
          <div class="summary-value">${rows.length}</div>
        </div>
        <div class="summary-box">
          <div class="summary-label">Gross</div>
          <div class="summary-value">&#8369;${totalColumn('gross')}</div>
        </div>
        <div class="summary-box">
          <div class="summary-label">Net to release</div>
          <div class="summary-value">&#8369;${totalColumn('total')}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Name</th><th>Gross</th>${tableCols.map(c => `<th>${c}</th>`).join('')}<th>Net</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(p => `
          <tr>
            <td>${p.name}</td>
            <td>${money(p.gross)}</td>
            <td>${money(p.cashAdvance)}</td>
            <td>${money(p.savings)}</td>
            <td>${money(p.contributions)}</td>
            <td>${money(p.deductibles)}</td>
            <td>${money(p.commission)}</td>
            <td>${money(p.allowance)}</td>
            <td>${money(p.refund)}</td>
            <td>${money(p.total)}</td>
          </tr>`).join('')}
          <tr class="total-row">
            <td>TOTAL (${rows.length})</td>
            <td>${totalColumn('gross')}</td>
            <td>${totalColumn('cashAdvance')}</td>
            <td>${totalColumn('savings')}</td>
            <td>${totalColumn('contributions')}</td>
            <td>${totalColumn('deductibles')}</td>
            <td>${totalColumn('commission')}</td>
            <td>${totalColumn('allowance')}</td>
            <td>${totalColumn('refund')}</td>
            <td>${totalColumn('total')}</td>
          </tr>
        </tbody>
      </table>

      <div class="footer">
        <p><strong>JLR</strong> | Payout Sheet | ${rangeLabel.value} | Generated: ${new Date().toLocaleString()}</p>
      </div>

      <div class="no-print">
        <button class="btn-print" onclick="window.print()">Print / Save as PDF</button>
        <button class="btn-close" onclick="window.close()">Close</button>
      </div>
    </body>
    </html>
  `

  const newWindow = window.open('', '_blank')
  if (newWindow) {
    newWindow.document.write(html)
    newWindow.document.close()
    setTimeout(() => {
      newWindow.focus()
      newWindow.print()
    }, 500)
  }
}

function sumSales(rows = [], priceMap = {}) {
  return rows.reduce((total, row) => {
    const qty = +row.quantity || 0
    const price = priceMap[row.product_id] || 0
    return total + qty * price
  }, 0)
}

function sumCosts(rows = [], type = 'inhouse') {
  return rows.reduce((total, row) => {
    const qty = +row.quantity || 0
    let costPrice = 0

    if (type === 'inhouse') {
      // For in-house deliveries, use price_per_unit from products
      costPrice = row.products?.price_per_unit || 0
    } else {
      // For subcon deliveries, use price_snapshot or subcon_price from products
      costPrice = row.price_snapshot || row.products?.subcon_price || 0
    }

    return total + qty * costPrice
  }, 0)
}

// Inclusive 'yyyy-MM-dd' string-range test (timestamps are sliced to the day).
function inDateRange(value, from, to) {
  const d = String(value || '').slice(0, 10)
  return d >= from && d <= to
}

async function fetchCashTrackerData(start, end, lastStart, lastEnd) {
  try {
    // Fetch current week transactions
    const { data: transactions, error } = await supabase
      .from('transactions')
      .select(`
        *,
        user_profiles:user_id (
          full_name,
          role
        )
      `)
      .gte('date', start)
      .lte('date', end)
      .order('date', { ascending: false })

    // Fetch last week transactions for comparison
    const { data: lastWeekTransactions, error: lastWeekError } = await supabase
      .from('transactions')
      .select('*')
      .gte('date', lastStart)
      .lte('date', lastEnd)

    if (error || lastWeekError) {
      console.error('Cash tracker fetch error:', error || lastWeekError)
      return
    }

    // Filter current week expenses and scrap topups
    const expenses = transactions?.filter(t => t.type === 'expense') || []
    const scrapTopups = transactions?.filter(t => t.type === 'topup' && t.category === 'Scrap') || []

    weeklyExpenses.value = expenses
    weeklyScrapRevenue.value = scrapTopups.reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)
    totalWeeklyExpenses.value = expenses.reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)

    // Filter last week expenses and scrap topups
    const lastExpenses = lastWeekTransactions?.filter(t => t.type === 'expense') || []
    const lastScrapTopups = lastWeekTransactions?.filter(t => t.type === 'topup' && t.category === 'Scrap') || []

    lastWeekExpenses.value = lastExpenses.reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)
    lastWeekScrapRevenue.value = lastScrapTopups.reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)

    // Calculate percentage changes (always assign so switching periods never shows a stale value)
    expensesPercentChange.value = lastWeekExpenses.value > 0
      ? Math.round(((totalWeeklyExpenses.value - lastWeekExpenses.value) / lastWeekExpenses.value) * 100)
      : 0

    scrapPercentChange.value = lastWeekScrapRevenue.value > 0
      ? Math.round(((weeklyScrapRevenue.value - lastWeekScrapRevenue.value) / lastWeekScrapRevenue.value) * 100)
      : 0

    // Group expenses by category
    const categoryMap = {}
    expenses.forEach(expense => {
      const category = expense.category || 'Uncategorized'
      if (!categoryMap[category]) {
        categoryMap[category] = { total: 0, count: 0, items: [] }
      }
      categoryMap[category].total += parseFloat(expense.amount) || 0
      categoryMap[category].count += 1
      categoryMap[category].items.push(expense)
    })

    expensesByCategory.value = categoryMap

  } catch (error) {
    console.error('Error fetching cash tracker data:', error)
    weeklyExpenses.value = []
    weeklyScrapRevenue.value = 0
    totalWeeklyExpenses.value = 0
    expensesByCategory.value = {}
    lastWeekExpenses.value = 0
    lastWeekScrapRevenue.value = 0
    expensesPercentChange.value = 0
    scrapPercentChange.value = 0
  }
}

// Sum the whole savings table, paginating past Supabase's 1000-row cap.
async function fetchAllTimeSavings() {
  const PAGE_SIZE = 1000
  let total = 0
  let from = 0

  while (true) {
    const { data, error } = await supabase
      .from('savings')
      .select('amount')
      .range(from, from + PAGE_SIZE - 1)

    if (error) {
      console.error('Savings fetch error:', error)
      return total
    }

    if (!data || data.length === 0) break

    total += data.reduce((sum, s) => sum + (parseFloat(s.amount) || 0), 0)
    from += PAGE_SIZE

    if (data.length < PAGE_SIZE) break
  }

  return total
}

let isFetching = false
let refetch = false

// One load at a time, repeated if the period changed meanwhile, so figures of
// two periods never mix.
async function fetchKPIs() {
  refetch = true
  if (isFetching) return
  isFetching = true
  try {
    while (refetch) {
      refetch = false
      await loadKPIs()
    }
  } catch (err) {
    console.error('Error loading dashboard:', err)
    loading.value = false
  } finally {
    isFetching = false
  }
}

async function loadKPIs() {
  loading.value = true
  const { start, end, lastStart, lastEnd } = await getRange()

  // Fetch cash tracker data with last week for comparisons
  await fetchCashTrackerData(start, end, lastStart, lastEnd)

  // Filter deliveries to include both current and previous period to avoid 1000 row limit
  const { data: deliveries } = await supabase
    .from('deliveries')
    .select('quantity, product_id, delivery_date')
    .gte('delivery_date', lastStart)
    .lte('delivery_date', end)
  const { data: products } = await supabase.from('products').select('id, category')
  const productMap = Object.fromEntries(products?.map(p => [p.id, p.category]) || [])

  const filteredDeliveries = deliveries?.filter(d => {
    const date = new Date(d.delivery_date)
    return date >= new Date(start) && date <= new Date(end) && productMap[d.product_id]
  }) || []

  let singleWall = 0, doubleWall = 0
  for (const d of filteredDeliveries) {
    const qty = d.quantity || 0
    const category = productMap[d.product_id]
    if (category === 'Single Walled') singleWall += qty
    if (category === 'Double Walled') doubleWall += qty
  }

  deliveriesCount.value = singleWall + doubleWall
  deliveriesByCategory.value = { singleWall, doubleWall }

  const lastDeliveries = deliveries?.filter(d => {
    const date = new Date(d.delivery_date)
    return date >= new Date(lastStart) && date <= new Date(lastEnd) && productMap[d.product_id]
  }) || []

  // Apply same category filtering as current week (Single Walled + Double Walled only)
  let lastSingleWall = 0, lastDoubleWall = 0
  for (const d of lastDeliveries) {
    const qty = d.quantity || 0
    const category = productMap[d.product_id]
    if (category === 'Single Walled') lastSingleWall += qty
    if (category === 'Double Walled') lastDoubleWall += qty
  }
  const lastTotal = lastSingleWall + lastDoubleWall
  // Always assign so switching periods never shows a stale value
  deliveriesPercentChange.value = lastTotal > 0
    ? Math.round(((deliveriesCount.value - lastTotal) / lastTotal) * 100)
    : 0

  totalEmployeeSavings.value = await fetchAllTimeSavings()

  const { data: payouts } = await supabase.from('payouts')
    .select('net_total')
    .gte('week_start', start)
    .lte('week_start', end)

  totalSalaries.value = payouts?.reduce((sum, p) => sum + (p.net_total || 0), 0) || 0

  // One query spans the current AND previous period (same trick as deliveries):
  // the previous period's net total feeds the hero card's profit delta.
  const { data: confirmedPayouts, error } = await supabase
    .from('payouts')
    .select(`
      employee_id,
      week_start,
      gross_income,
      paid_by_hours,
      deductions,
      allowances,
      commissions,
      net_total,
      confirmed_at,
      workers:workers!payouts_employee_id_fkey (
        name
      )
    `)
    .gte('week_start', lastStart)
    .lte('week_start', end)
    .not('confirmed_at', 'is', null)

  if (error) console.error('Supabase error:', error)

  const payoutsThisWeek = (confirmedPayouts || []).filter(p => inDateRange(p.week_start, start, end))
  lastPeriodPayroll.value = (confirmedPayouts || [])
    .filter(p => inDateRange(p.week_start, lastStart, lastEnd))
    .reduce((sum, p) => sum + (p.net_total || 0), 0)

  // Group payouts by employee to handle multiple payouts in the same week
  const employeePayouts = {}
  payoutsThisWeek?.forEach(p => {
    if (!employeePayouts[p.employee_id]) {
      employeePayouts[p.employee_id] = {
        employee_id: p.employee_id,
        name: p.workers?.name || '—',
        gross: 0,
        cashAdvance: 0,
        savings: 0,
        contributions: 0,
        deductibles: 0,
        commission: 0,
        allowance: 0,
        refund: 0,
        total: 0
      }
    }

    const d = p.deductions || {}
    const a = p.allowances || {}
    const c = p.commissions || {}

    employeePayouts[p.employee_id].gross += (p.gross_income || 0)
    employeePayouts[p.employee_id].cashAdvance += parseFloat(d.cash_advance || 0)
    // Canonical savings source: the payout's deductions JSONB (matches ExecutiveDashboard)
    employeePayouts[p.employee_id].savings += parseFloat(d.savings || 0)
    employeePayouts[p.employee_id].contributions += parseFloat(d.sss || 0)
    employeePayouts[p.employee_id].deductibles += parseFloat(d.loan || 0)
    employeePayouts[p.employee_id].commission += Object.values(c).reduce((sum, val) => {
      const num = parseFloat(val)
      return sum + (isNaN(num) ? 0 : num)
    }, 0)
    employeePayouts[p.employee_id].allowance += Object.values(a).reduce((sum, val) => {
      const num = parseFloat(val)
      return sum + (isNaN(num) ? 0 : num)
    }, 0)
    employeePayouts[p.employee_id].refund += parseFloat(a.refund || 0)
    employeePayouts[p.employee_id].total += p.net_total || 0
  })

  payoutBreakdown.value = Object.values(employeePayouts).map(p => ({
    id: p.employee_id,
    name: p.name,
    gross: p.gross.toFixed(2),
    cashAdvance: p.cashAdvance ? p.cashAdvance.toFixed(2) : '',
    savings: p.savings ? p.savings.toFixed(2) : '',
    contributions: p.contributions ? p.contributions.toFixed(2) : '',
    deductibles: p.deductibles ? p.deductibles.toFixed(2) : '',
    commission: p.commission ? p.commission.toFixed(2) : '',
    allowance: p.allowance ? p.allowance.toFixed(2) : '',
    refund: p.refund ? p.refund.toFixed(2) : '',
    total: p.total ? p.total.toFixed(2) : ''
  }))

  const { data: clientPrices, error: priceErr } = await supabase
    .from('client_product_prices')
    .select('product_id, price')

  if (priceErr) {
    console.error('Price fetch error:', priceErr)
    grossSalesTotal.value = { all: 0, inhouse: 0, subcon: 0 }
    grossCostTotal.value = { all: 0, inhouse: 0, subcon: 0 }
    profitTotal.value = { all: 0, inhouse: 0, subcon: 0 }
    lastPeriodSales.value = { all: 0, inhouse: 0, subcon: 0 }
    lastPeriodCost.value = { all: 0, inhouse: 0, subcon: 0 }
    lastPeriodLaborCost.value = 0
  } else {
    const clientPriceMap = {}
    for (const entry of clientPrices) {
      if (!clientPriceMap[entry.product_id]) {
        clientPriceMap[entry.product_id] = parseFloat(entry.price)
      }
    }

    // Fetch deliveries with product cost information — widened to cover the
    // previous period too (split client-side) so the hero can show a real delta.
    const { data: inhouseRange, error: inErr } = await supabase
      .from('deliveries')
      .select('product_id, quantity, delivery_date, products(price_per_unit)')
      .gte('delivery_date', lastStart)
      .lte('delivery_date', end)

    const { data: subconRange, error: subErr } = await supabase
      .from('subcon_deliveries')
      .select('product_id, quantity, delivery_date, price_snapshot, products(subcon_price)')
      .gte('delivery_date', lastStart)
      .lte('delivery_date', end)

    if (inErr || subErr) {
      console.error('Delivery fetch error:', inErr || subErr)
      grossSalesTotal.value = { all: 0, inhouse: 0, subcon: 0 }
      grossCostTotal.value = { all: 0, inhouse: 0, subcon: 0 }
      profitTotal.value = { all: 0, inhouse: 0, subcon: 0 }
      lastPeriodSales.value = { all: 0, inhouse: 0, subcon: 0 }
      lastPeriodCost.value = { all: 0, inhouse: 0, subcon: 0 }
      lastPeriodLaborCost.value = 0
    } else {
      const inhouse = (inhouseRange || []).filter(d => inDateRange(d.delivery_date, start, end))
      const subcon = (subconRange || []).filter(d => inDateRange(d.delivery_date, start, end))
      const inhousePrev = (inhouseRange || []).filter(d => inDateRange(d.delivery_date, lastStart, lastEnd))
      const subconPrev = (subconRange || []).filter(d => inDateRange(d.delivery_date, lastStart, lastEnd))

      // Calculate gross sales (using client prices) + scrap revenue
      const inhouseSales = sumSales(inhouse, clientPriceMap)
      const subconSales = sumSales(subcon, clientPriceMap)

      grossSalesTotal.value = {
        all: inhouseSales + subconSales + (weeklyScrapRevenue.value || 0),
        inhouse: inhouseSales + (weeklyScrapRevenue.value || 0), // Add scrap to in-house
        subcon: subconSales
      }

      // Calculate gross costs (using cost prices) + expenses
      const inhouseCosts = sumCosts(inhouse, 'inhouse')
      const subconCosts = sumCosts(subcon, 'subcon')
      const expenses = totalWeeklyExpenses.value || 0

      // Store inhouse labor cost for payroll adjustment display
      inhouseLaborCost.value = inhouseCosts

      grossCostTotal.value = {
        all: inhouseCosts + subconCosts + expenses,
        inhouse: inhouseCosts + expenses,
        subcon: subconCosts
      }

      // Calculate profit (sales - costs which now includes expenses)
      profitTotal.value = {
        all: grossSalesTotal.value.all - grossCostTotal.value.all,
        inhouse: grossSalesTotal.value.inhouse - grossCostTotal.value.inhouse,
        subcon: grossSalesTotal.value.subcon - grossCostTotal.value.subcon
      }

      // Same shapes for the previous period (delta only).
      const prevInhouseSales = sumSales(inhousePrev, clientPriceMap)
      const prevSubconSales = sumSales(subconPrev, clientPriceMap)
      const prevInhouseCosts = sumCosts(inhousePrev, 'inhouse')
      const prevSubconCosts = sumCosts(subconPrev, 'subcon')
      const prevExpenses = lastWeekExpenses.value || 0
      const prevScrap = lastWeekScrapRevenue.value || 0

      lastPeriodSales.value = {
        all: prevInhouseSales + prevSubconSales + prevScrap,
        inhouse: prevInhouseSales + prevScrap,
        subcon: prevSubconSales
      }
      lastPeriodCost.value = {
        all: prevInhouseCosts + prevSubconCosts + prevExpenses,
        inhouse: prevInhouseCosts + prevExpenses,
        subcon: prevSubconCosts
      }
      lastPeriodLaborCost.value = prevInhouseCosts
    }
  }

  loading.value = false
}


watch(selectedDate, async (date) => {
  if (!date) {
    selectedDate.value = localToday() // date input was cleared
    return
  }
  if (viewType.value === 'weekly') {
    syncQuery()
    await fetchKPIs()
  }
})

watch(selectedMonth, async () => {
  if (viewType.value === 'monthly') {
    syncQuery()
    await fetchKPIs()
  }
})

watch(viewType, async () => {
  syncQuery()
  await fetchKPIs()
})

watch(salesView, () => {
  syncQuery()
})

onMounted(fetchKPIs)
</script>

<style scoped>
/* Page shell — IBM Plex Sans is scoped to this view only, so the global body
   font stays untouched and every other page keeps its current look. */
.admin-dash {
  background: #07090b;
  font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  -webkit-font-smoothing: antialiased;
}

.mono {
  font-family: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}

.dash-header {
  background: rgba(7, 9, 11, .92);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(255, 255, 255, .08);
}

.card {
  background: rgba(255, 255, 255, .035);
  border: 1px solid rgba(255, 255, 255, .08);
  border-radius: 16px;
}

.payroll-card {
  background: linear-gradient(160deg, rgba(74, 222, 128, .13), rgba(74, 222, 128, .03));
  border: 1px solid rgba(74, 222, 128, .28);
  border-radius: 16px;
}

/* Segmented controls -------------------------------------------------------- */
.seg {
  border-radius: 12px;
  background: rgba(255, 255, 255, .05);
  border: 1px solid rgba(255, 255, 255, .08);
}

.seg-btn {
  border: none;
  border-radius: 9px;
  padding: 9px 14px;
  font-size: 13px;
  font-weight: 600;
  min-height: 38px;
  cursor: pointer;
  background: transparent;
  color: rgba(255, 255, 255, .5);
}

.seg-btn-sm {
  padding: 7px 11px;
  font-size: 11.5px;
  border-radius: 7px;
  min-height: 34px;
}

.seg-btn-md {
  padding: 8px 13px;
  font-size: 12px;
  border-radius: 7px;
  min-height: 36px;
}

.seg-btn:hover {
  color: rgba(255, 255, 255, .8);
}

.seg-btn.is-on {
  background: rgba(255, 255, 255, .13);
  color: #fff;
}

.step-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, .65);
  font-size: 16px;
  border-radius: 9px;
  cursor: pointer;
}

.step-btn:hover {
  background: rgba(255, 255, 255, .08);
  color: #fff;
}

.step-btn.is-disabled,
.step-btn:disabled {
  color: rgba(255, 255, 255, .18);
  cursor: default;
}

.step-btn:disabled:hover {
  background: transparent;
  color: rgba(255, 255, 255, .18);
}

/* Buttons ------------------------------------------------------------------- */
.cta-green {
  border: none;
  border-radius: 12px;
  background: #16a34a;
  color: #fff;
  font-size: 13.5px;
  font-weight: 700;
  padding: 11px 16px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.cta-green:hover {
  background: #15803d;
}

.ghost-btn {
  border: 1px solid rgba(255, 255, 255, .16);
  background: rgba(255, 255, 255, .07);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  border-radius: 11px;
  padding: 12px 15px;
  min-height: 44px;
  white-space: nowrap;
  cursor: pointer;
}

.ghost-btn:hover {
  background: rgba(255, 255, 255, .13);
}

.pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  border: 1px solid rgba(255, 255, 255, .1);
  background: rgba(255, 255, 255, .03);
  color: rgba(255, 255, 255, .7);
  font-size: 12.5px;
  font-weight: 600;
  border-radius: 999px;
  padding: 8px 13px;
  min-height: 44px;
  white-space: nowrap;
}

.pill:hover {
  background: rgba(255, 255, 255, .08);
  color: #fff;
}

/* Operational expenses ------------------------------------------------------ */
.cat-slice {
  border: none;
  padding: 0;
  min-width: 8px;
  cursor: pointer;
}

.cat-head {
  display: flex;
  align-items: center;
  gap: 10px;
  border: none;
  background: transparent;
  padding: 13px 14px;
  min-height: 48px;
  width: 100%;
  cursor: pointer;
  text-align: left;
}

.cat-head:hover {
  background: rgba(255, 255, 255, .03);
}

/* Payout cards & tables ----------------------------------------------------- */
.payout-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, .03);
  border: 1px solid rgba(255, 255, 255, .07);
  color: inherit;
}

.payout-card:hover {
  background: rgba(255, 255, 255, .055);
  border-color: rgba(74, 222, 128, .35);
}

.payout-table {
  min-width: 1000px;
  width: 100%;
  border-collapse: collapse;
}

.payout-table th,
.payout-table td {
  padding: 0 8px;
  height: 46px;
  text-align: right;
  font-size: 13px;
  white-space: nowrap;
}

.payout-table thead th {
  height: 40px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, .4);
  border-bottom: 1px solid rgba(255, 255, 255, .1);
}

.payout-table .th-name {
  text-align: left;
  min-width: 130px;
}

.payout-table tbody tr {
  border-bottom: 1px solid rgba(255, 255, 255, .05);
  cursor: pointer;
}

.payout-table tbody tr:hover {
  background: rgba(255, 255, 255, .04);
}

.payout-table tbody td {
  color: rgba(255, 255, 255, .75);
}

.payout-table td.neg {
  color: rgba(248, 113, 113, .85);
}

.payout-table td.pos {
  color: rgba(74, 222, 128, .85);
}

.payout-table td.net {
  color: #4ade80;
  font-size: 14px;
  font-weight: 700;
}

.payout-table tfoot tr {
  background: rgba(255, 255, 255, .03);
}

.payout-table tfoot th,
.payout-table tfoot td {
  height: 48px;
  font-weight: 600;
  color: rgba(255, 255, 255, .8);
}

.payout-table tfoot th {
  font-size: 11px;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, .5);
}

.payout-table tfoot td.net {
  font-size: 15px;
}

/* Split groups -------------------------------------------------------------- */
.group-box {
  border-radius: 12px;
  padding: 12px;
}

.group-a {
  background: rgba(59, 130, 246, .08);
  border: 1px solid rgba(59, 130, 246, .2);
}

.group-b {
  background: rgba(168, 85, 247, .08);
  border: 1px solid rgba(168, 85, 247, .2);
}

.chip-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  min-height: 36px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
  background: rgba(255, 255, 255, .05);
  color: rgba(255, 255, 255, .6);
}

.chip-toggle:hover {
  background: rgba(255, 255, 255, .1);
}

.chip-on-a {
  background: rgba(59, 130, 246, .3);
  color: #bfdbfe;
}

.chip-on-b {
  background: rgba(168, 85, 247, .3);
  color: #e9d5ff;
}

.chip-toggle:focus-within {
  outline: 2px solid #4ade80;
  outline-offset: 2px;
}

/* Focus + motion ------------------------------------------------------------ */
.admin-dash :is(button, a, input, tr[tabindex]):focus-visible {
  outline: 2px solid #4ade80;
  outline-offset: -2px;
  border-radius: 8px;
}

.admin-dash :is(button, a, tr) {
  transition: background-color .15s ease, color .15s ease, opacity .15s ease, border-color .15s ease;
}

@media (prefers-reduced-motion: reduce) {
  .admin-dash * {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}

/* Thin scrollbar for the nav pills and the wide payout tables */
.nb::-webkit-scrollbar {
  height: 8px;
}

.nb::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, .14);
  border-radius: 8px;
}

.nb::-webkit-scrollbar-track {
  background: transparent;
}
</style>
