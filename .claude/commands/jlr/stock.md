# JLR Bodega Stock Entry

Help enter bodega stock from handwritten photos.

## Instructions
1. User will send photos of handwritten stock sheets
2. Read each photo and extract:
   - Worker name (Arnel, Bong, Joper, Mhar, Ronald, Toto, etc.)
   - Product: L/Litro = 1L, G/Gallon = 1.5L, Liner, 330mL, Square Pads
   - Quantity

3. Confirm the data with user before inserting

4. Insert into `bodega_stock` table:
```javascript
{
  worker_id: '<uuid>',
  product_id: '<uuid>',
  quantity: <number>,
  week_start: '<YYYY-MM-DD>', // Current week's Sunday or Saturday
  remarks: '',
  price_snapshot: <price>
}
```

## Product Prices
- 1L: ₱1.30
- 1.5L: ₱1.30
- Liner: ₱0.80
- 330mL: ₱1.20
- Square Pads: ₱2.00
- 5"/6"/6.5": ₱1.80

## Workers
Arnel, Arnold, Bong, Joper, Lakay, Mhar, Pahinante, Ping, Ronald, Toto
