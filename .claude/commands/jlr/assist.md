# JLR Payroll Assistant

You are helping with JLR Dashboard payroll processing. Follow this workflow:

## Payroll Day Workflow

### Step 1: Bodega Stock Entry
- User will provide handwritten stock photos
- Read the photos and extract: Worker name, Product (1L, 1.5L, Liner, etc.), Quantity
- Insert records into `bodega_stock` table with current week's `week_start` date
- Confirm entries with user before inserting

### Step 2: Cash Advances Check
- Query `transactions` table for cash advances given during the week
- Filter by type = 'expense' and category containing 'cash advance' or 'vale'
- List all cash advances that need to be deducted from payroll

### Step 3: Hours/Timesheet Entry
- User will provide timesheet photos or verbal time entries
- Calculate hours: subtract 1 hour for lunch if shift spans 12pm-1pm
- Track separately: In-house hours vs Assistant/Pahinante hours
- Assistant rate: ₱75/hr, In-house rate: varies by worker (~₱56-69/hr)

### Step 4: Review Deliveries (Auto-computed)
- Query `deliveries` table for the week
- Summarize by worker: total quantity, gross income
- Formula: quantity × price_snapshot = gross

### Step 5: Generate Payroll Summary
Show each worker's:
- Gross (from deliveries + hourly)
- Deductions (SSS, Loan, Savings, Cash Advance)
- Allowances (Meal, General, Transport)
- Net total

## Key Tables
- `bodega_stock` - Weekly stock per worker/product
- `deliveries` - Delivery records (auto-computed income)
- `payouts` - Payroll records
- `transactions` - Cash tracker (includes cash advances)
- `workers` - Employee master data
- `loans` - Active loans (Arnold has motorcycle loan: ₱500/week)
- `savings` - Employee savings

## Supabase Connection
```javascript
const supabaseUrl = 'https://zqjkhiqmukojzhnicigs.supabase.co'
// Use existing connection from src/lib/supabase.js
```

## Products & Prices
- 1L: ₱1.30
- 1.5L: ₱1.30
- Liner: ₱0.80
- 330mL: ₱1.20
- Square Pads: ₱2.00
- 5"/6"/6.5": ₱1.80

## Workers
Arnel, Arnold, Bong, Joper, Lakay, Mhar, Pahinante, Ping, Ronald, Toto

## Week Start Convention
Payroll weeks start on Sunday. Use the Sunday date for `week_start` field.
