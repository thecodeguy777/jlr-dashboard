# JLR Hours Calculator

Calculate work hours from timesheet photos or verbal input.

## Instructions

1. User provides timesheet info (photo or text)
2. Parse time entries: start time → end time
3. Calculate hours for each entry:
   - If shift spans 12pm-1pm, subtract 1 hour for lunch
   - Track work type: In-house vs Assistant/Pahinante

## Calculation Rules

**Lunch Break:**
- Subtract 1 hour if shift includes 12pm-1pm
- No deduction if shift starts at 1pm or later

**Examples:**
- 8am - 5pm = 9 hrs - 1 lunch = **8 hours**
- 9am - 7pm = 10 hrs - 1 lunch = **9 hours**
- 1pm - 7pm = 6 hrs (no lunch) = **6 hours**
- 9am - 9pm = 12 hrs - 1 lunch = **11 hours**

## Hourly Rates
- **In-house rate:** ~₱56.25 - ₱68.75/hr (varies by worker)
- **Assistant/Pahinante rate:** ₱75/hr

## Output Format
Provide summary:
```
WORKER NAME
| Day/Date | In | Out | Gross Hrs | Lunch | Net Hrs | Type |
|----------|-----|-----|-----------|-------|---------|------|
| Mon      | 8am | 5pm | 9         | -1    | 8       | In-house |

Total: XX hours (In-house: XX, Assistant: XX)
```
