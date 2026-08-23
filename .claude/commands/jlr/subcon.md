# JLR Subcon Delivery Entry

Enter subcontractor deliveries from receipt photos.

## Instructions
1. User sends photo of delivery receipt
2. Extract from receipt:
   - **Checked by** = Subcontractor name
   - **Product** = from Description column (1L, 1.5L, 330mL, etc.)
   - **Quantity** = from QTY column
   - **Date** = delivery date (user may specify separately)
3. Ignore: notes, "Delivered To" (that's us - Sylor), plate numbers
4. Confirm data with user before inserting
5. Insert into `subcon_deliveries` table

## Subcontractors
| Name | ID |
|------|-----|
| Richard | 157bc7bc-1225-4c0f-93b0-5048d92a1b61 |
| Isagani | 723ce795-26ca-4691-aa87-a499cf897327 |
| Fer | aecd5b21-4aa8-4d74-aa53-476945c7f677 |
| Marlon | 02cc692f-1062-4d53-b234-e7820a2b9d8d |
| Ka Bong | 6807f33d-73a4-4d84-b933-7975868b8c00 |
| ANV | b7adc486-1cc5-428e-ba7e-3391e724e0a1 |
| Alex | b3240292-7d6c-4bac-b18b-f8cc67737221 |
| Guevarra | 9be4f78e-7fc0-46cb-ab15-7dc60b8cfa0f |
| Malou | 07e0b354-1948-4d6f-855c-f11fc90ab547 |
| Noel's Box Trading | a0948294-1bda-4e23-8a7b-a1df16e1259d |

## Products (with subcon prices)
| Name | ID | Price |
|------|-----|-------|
| 1.5L | 4d4a6ece-329a-4d9f-8000-8978317b0365 | 8 |
| 1L | 9e37612e-8a31-45b9-83bc-8d2fc475aaa2 | 7.5 |
| 330mL | 2ac16618-cf94-4393-8132-ab83ac333684 | 6 |
| Liner | 2979db77-32ed-4cd0-b909-18f2600ae6a9 | - |
| 6.5" | 594e182e-9de4-4fb1-91f7-d747d5a2c2d0 | 10 |
| 6" | 901cd8c6-0a58-40f7-8d50-8033ec399cec | 10 |
| 5" | ca2a43f1-5da5-48e3-920d-f19338e5c8f8 | 10 |
| Gallon | eeca44c3-5d5e-4bb1-9593-d518fd91ba14 | 10 |
| Square Pads | 583bf049-67e6-4035-a35b-e3414b8ec590 | 10 |

## Insert Format
```bash
curl -X POST "https://zqjkhiqmukojzhnicigs.supabase.co/rest/v1/subcon_deliveries" \
  -H "apikey: <key>" \
  -H "Authorization: Bearer <key>" \
  -H "Content-Type: application/json" \
  -H "Prefer: return=representation" \
  -d '{
    "subcon_id": "<uuid>",
    "product_id": "<uuid>",
    "quantity": <number>,
    "delivery_date": "YYYY-MM-DD",
    "price_snapshot": <price from table>
  }'
```

## Output Format
After insert, show:
| Subcon | Product | Qty | Date | Amount |
|--------|---------|-----|------|--------|
| Name | Product | X,XXX | Mon DD | ₱X,XXX |
