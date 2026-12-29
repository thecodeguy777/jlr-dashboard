import { createRouter, createWebHistory } from 'vue-router'
import { useUserStore } from '@/stores/useUserStore'

const Home = () => import('@/views/Home.vue')
const Summary = () => import('@/views/Summary.vue')
const Deliveries = () => import('@/components/DeliveryDashboard.vue')
const Unauthorized = () => import('@/views/Unauthorized.vue')
const Account = () => import('@/views/Account.vue')
import Login from '@/views/Login.vue'
const ShareableReport = () => import('@/views/ShareableReport.vue')
const QuickPickupLog = () => import('@/views/QuickPickupLog.vue')
const ComponentShowcase = () => import('@/views/ComponentShowcase.vue')

// 👇 NEW dashboard views
const AdminDashboard = () => import('@/views/AdminDashboard.vue')
const ExecutiveDashboard = () => import('@/views/ExecutiveDashboard.vue')
const EmployeeDashboard = () => import('@/views/EmployeePayout.vue')
const EmployeePayout = () => import('@/views/EmployeePayout.vue')
const GeneratePayouts = () => import('@/views/GeneratePayouts.vue')
const SubconDeliveryForm = () => import('../views/SubconDeliveryForm.vue')
const CashTracker = () => import('../views/CashTracker.vue')
const NewSummary = () => import('@/views/NewSummary.vue')
const EmployeePayroll = () => import('@/views/EmployeePayroll.vue')
const MyPayroll = () => import('@/views/MyPayroll.vue')
const CompanyLoans = () => import('@/views/CompanyLoans.vue')
const SavingsSummary = () => import('@/views/SavingsSummary.vue')
const CompanySavings = () => import('@/views/CompanySavings.vue')
const EmployeeSavingsTable = () => import('@/views/EmployeeSavingsTable.vue')
const Settings = () => import('../views/Settings.vue')
const PayrollEditor = () => import('@/components/PayrollEditor.vue')
const GeneratePayrollView = () => import('@/views/GeneratePayrollView.vue')
const ReturnsView = () => import('@/views/ReturnsView.vue')

const routes = [
  { path: '/', component: Home },
  { path: '/account', component: Account },
  { path: '/login', component: Login },

  // Component Showcase
  {
    path: '/components',
    name: 'ComponentShowcase',
    component: ComponentShowcase,
    meta: { requiresAuth: true, roles: ['admin'] }
  },

  // Quick Pickup Log (no auth required)
  {
    path: '/quick-pickup',
    name: 'QuickPickupLog',
    component: QuickPickupLog
  },

  // Public report route (no auth required)
  {
    path: '/report/:id',
    name: 'ShareableReport',
    component: ShareableReport,
    props: route => ({
      id: route.params.id,
      startDate: route.query.start,
      endDate: route.query.end
    })
  },

  // Returns & Repairs
  {
    path: '/returns',
    name: 'returns',
    component: ReturnsView,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },

  // 🔐 Dashboards by role
  {
    path: '/payroll',
    name: 'PayrollTabs',
    component: () => import('@/views/PayrollTabs.vue'),
    children: [
      {
        path: 'generate',
        name: 'generate-payroll',
        component: GeneratePayrollView
      }
    ]
  },

  {
    path: '/generate',
    component: GeneratePayouts,
    //meta: { requiresAuth: true, roles: ['admin'] }
  },
  {
    path: '/cashtracker',
    component: CashTracker,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/subcon',
    name: 'SubconDeliveryForm',
    component: SubconDeliveryForm,
  },
  {
    path: '/admin',
    component: AdminDashboard,
    meta: { requiresAuth: true, roles: ['admin'] }
  },
  {
    path: '/payout/:id',
    component: EmployeePayout,
    //meta: { requiresAuth: true, roles: ['admin', 'employee'] }
  },
  {
    path: '/employee',
    component: EmployeeDashboard,
    meta: { requiresAuth: true, roles: ['employee'] }
  },

  {
    path: '/executive',
    component: ExecutiveDashboard
  },
  {
    path: '/input',
    component: CashTracker,
    meta: { requiresAuth: true, roles: ['employee_admin'] }
  },
  {
    path: '/employee',
    component: EmployeeDashboard,
    meta: { requiresAuth: true, roles: ['employee'] }
  },
  {
    path: '/employee-payroll',
    component: EmployeePayroll,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/my-payroll',
    component: MyPayroll,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin', 'employee'] }
  },
  {
    path: '/loan',
    component: CompanyLoans,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/savings/:id?',
    component: SavingsSummary,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/company-savings',
    component: CompanySavings,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/savings-table',
    component: EmployeeSavingsTable,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  // 🔐 Shared/utility routes
  {
    path: '/summary',
    name: 'summary',
    component: () => import('@/views/Summary.vue')
  },
  {
    path: '/settings',
    name: 'settings',
    component: Settings
  },
  {
    path: '/deliveries',
    component: Deliveries,
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  {
    path: '/unauthorized',
    component: Unauthorized
  },
  {
    path: '/newsummary',
    component: NewSummary
  },
  {
    path: '/payroll-editor',
    name: 'payroll-editor',
    component: PayrollEditor
  },
  // 🚚 Driver routes
  {
    path: '/driver',
    component: () => import('@/views/DriverDashboard.vue'),
    meta: { requiresAuth: true, roles: ['driver', 'admin'] }
  },
  {
    path: '/driver-tracking',
    component: () => import('@/views/DriverTracking.vue'),
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  
  // 📍 Client Management
  {
    path: '/clients',
    component: () => import('@/views/ClientManagement.vue'),
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  
  // 📋 Task Management
  {
    path: '/task-management',
    component: () => import('@/views/TaskManagement.vue'),
    meta: { requiresAuth: true, roles: ['admin', 'employee_admin'] }
  },
  
  // 👻 Ghost Control Dashboard
  {
    path: '/ghost-control',
    component: () => import('@/views/GhostControlDashboard.vue'),
    meta: { requiresAuth: true, roles: ['admin', 'owner'] }
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach(async (to, from, next) => {
  const userStore = useUserStore()

  // Skip auth check for login page, payout pages, report pages, and executive dashboard
  if (to.path === '/login' || to.path.startsWith('/payout/') || to.path.startsWith('/report/') || to.path === '/executive' || to.path === '/quick-pickup') {
    next()
    return
  }

  // Check authentication for all routes (not just those with requiresAuth meta)
  if (!userStore.user) {
    await userStore.fetchUser()
  }

  if (!userStore.user) {
    return next('/login')
  }

  // Check role-based authorization for routes that require specific roles
  if (to.meta.requiresAuth && to.meta.roles && !to.meta.roles.includes(userStore.role)) {
    console.log('🚨 Access denied:', {
      path: to.path,
      userRole: userStore.role,
      requiredRoles: to.meta.roles,
      userEmail: userStore.user?.email
    });
    return next('/unauthorized')
  }

  next()
})

export default router
