# JLR Data Export

Export data from Supabase to Excel.

## Usage

Run the export script:
```bash
node scripts/export-2025.cjs
```

## What Gets Exported

| Sheet | Data |
|-------|------|
| Payroll | Weekly payout records |
| Savings | Employee savings deposits/refunds |
| Loans | Loan history |
| Cash Transactions | Petty cash in/out |
| Deliveries (In-house) | Worker deliveries |
| Deliveries (Subcon) | Subcontractor deliveries |
| Bodega Stock | Weekly stock records |
| Employees | Worker master data |
| Products | Product catalog |
| Subcontractors | Subcontractor list |

## Output
- File: `JLR_<YEAR>_Archive_<DATE>.xlsx`
- Location: Project root folder
- Human-readable format with names (not IDs)

## Modify Date Range
Edit `scripts/export-2025.cjs`:
```javascript
const START_2025 = '2025-01-01';
const END_2025 = '2025-12-31';
```
