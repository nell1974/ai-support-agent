# Create shipments with the API

Create an API key under **Settings > API keys** and send a POST request to `/v1/shipments`:

```json
{ "order_id": "ord_553", "weight_kg": 1.5, "carrier": "dpd" }
```

- `weight_kg` is a number in kilograms. Use a point, not a comma, and no quotation marks.
- `carrier` is one of `dpd`, `dhl` or `ups`.

A request with a wrong field gets the status 422, and `field` in the answer names it.
