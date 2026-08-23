# JLR Dashboard

A Vue.js dashboard for managing a distribution/delivery business.

## Tech Stack
- Vue 3 + Vite
- Supabase (PostgreSQL backend)
- TailwindCSS
- Chart.js / ECharts

## Key Features
- **Payroll Management**: Weekly payouts for workers based on deliveries + hourly work
- **Cash Tracker**: Petty cash in/out tracking
- **Bodega Stock**: Weekly inventory tracking per worker
- **Deliveries**: Track deliveries by worker and subcontractor
- **Savings & Loans**: Employee savings deposits and loan management
- **Driver Tracking**: GPS tracking for delivery drivers (separate system)

## Database (Supabase)
Main financial tables:
- `workers` - Employee master data
- `payouts` - Weekly payroll records
- `deliveries` - In-house delivery records
- `subcon_deliveries` - Subcontractor deliveries
- `bodega_stock` - Weekly stock per worker
- `transactions` - Cash tracker entries
- `savings` - Employee savings
- `loans` - Employee loans

## Custom Commands (JLR Namespace)
- `/jlr:help` - List all JLR commands
- `/jlr:assist` - Full payroll day workflow
- `/jlr:stock` - Enter bodega stock from photos
- `/jlr:subcon` - Enter subcontractor deliveries from receipts
- `/jlr:payroll` - Review and manage weekly payroll
- `/jlr:hours` - Calculate hours from timesheet photos
- `/jlr:export` - Export data to Excel

## Payroll Workflow
1. Enter bodega stock (from handwritten sheets)
2. Check cash advances from transactions
3. Input hours/timesheets for hourly workers
4. Deliveries auto-computed
5. Review and confirm payouts

## Scripts
- `scripts/export-2025.cjs` - Export yearly data to Excel
