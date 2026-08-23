# JLR Payroll Review

Review and manage payroll for the current week.

## Instructions

1. **Check current week's payouts**
   - Query `payouts` table for latest week_start
   - Show summary: Employee, Gross, Deductions, Allowances, Net, Status

2. **Review deliveries**
   - Query `deliveries` table for the week
   - Summarize by worker: total quantity, gross income

3. **Check pending items**
   - Any missing workers?
   - Any cash advances not yet deducted?
   - Active loans to deduct (Arnold: ₱500/week motorcycle)

4. **Commit payroll**
   - When user confirms, update status to 'confirmed'
   - Record confirmed_at timestamp

## Payout Structure
```javascript
{
  employee_id: '<uuid>',
  week_start: '<YYYY-MM-DD>',
  gross_income: <number>,
  deductions: { sss, loan, savings, cash_advance },
  allowances: { meal, general, transport },
  commissions: { bonus, holiday, overtime },
  net_total: <number>,
  status: 'pending' | 'confirmed'
}
```

## Formula
`net = gross + allowances - deductions + commissions`
