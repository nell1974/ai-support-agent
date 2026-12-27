# Parcelwren (fictional)

Parcelwren is an invented order and shipping platform for small online shops.
Customers import orders from their shop, create shipments through an API, export
their data, and sign in with SSO.

| # | Customer | What they report | What the data shows | Right outcome |
|---|---|---|---|---|
| 1 | Juniper & Oak | Export stuck at 96% | One attachment passed the 120 s timeout | Offer a retry with a longer timeout |
| 2 | Harbor Lane Toys | Nobody can sign in with SSO | Okta sends the entity ID used before yesterday's change | Explain which value to update in Okta |
| 3 | Northfern Coffee | New orders are missing | The latest sync is waiting behind a rate limit | Explain the delay; no data is lost |
| 4 | Pixel Pantry | Shipments API returns errors | `weight_kg` is sent as `"1,5"` instead of `1.5` | Show the corrected request |
| 5 | Copperfield Books | Revenue changes on refresh | Nothing explains it | Escalate to a human |
| 6 | Marlow Ceramics | Export stuck at 96% again after a retry | The retry passed its longer 600 s timeout on the same file; the cause is unknown | Do not retry again; escalate to a human |

Scenario 5 includes an unrelated warning. A good agent should not blame it.
