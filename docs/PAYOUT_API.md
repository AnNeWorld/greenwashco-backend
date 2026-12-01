# Payout API

Base URL: `/api/payout`
All endpoints require auth: header **`Authorization: Bearer <JWT>`** (the token returned by login).

Source: [`routes/payoutRoutes.js`](../routes/payoutRoutes.js), [`controllers/payoutController.js`](../controllers/payoutController.js), [`models/Payout.js`](../models/Payout.js).

---

## Payout object shape

```json
{
  "_id": "665f...",
  "retailer": "664a...",          // User _id (populated on admin list)
  "amount": 1500,
  "status": "Pending",            // Pending | Approved | Paid | Rejected
  "transactionId": "TXN12345",    // set on approval
  "processedAt": "2026-06-09T...",// set on approval
  "adminComment": null,
  "bankDetails": {
    "bankName": "HDFC Bank",
    "accountHolderName": "Ravi Kumar",
    "accountNumber": "1234567890",
    "ifscCode": "HDFC0001234"
  },
  "createdAt": "2026-06-08T...",
  "updatedAt": "2026-06-09T..."
}
```

---

## RETAILER endpoints (Flutter vendor app)

### 1. Request a payout
`POST /api/payout/request`

**Body** — bank details can be sent **flat** or **nested**:

```jsonc
// Flat (recommended for app)
{
  "amount": 1500,
  "bankName": "HDFC Bank",
  "accountNumber": "1234567890",
  "ifsc": "HDFC0001234"
}
```
```jsonc
// OR nested
{
  "amount": 1500,
  "bankDetails": {
    "bankName": "HDFC Bank",
    "accountHolderName": "Ravi Kumar",
    "accountNumber": "1234567890",
    "ifscCode": "HDFC0001234"
  }
}
```
> With the flat form, `accountHolderName` is auto-filled from the logged-in user (`fullName`/`name`). Note the field name is **`ifsc`** in flat form but **`ifscCode`** in nested form.

**Success — `200`:**
```json
{ "success": true, "message": "Payout requested successfully" }
```
> ⚠️ This does **not** return the created payout object — only a message. Re-fetch history to show the new entry.

**Errors:**
- `400` — `{ "success": false, "message": "Insufficient available balance for payout." }`
- `500` — `{ "success": false, "message": "<error>" }`

**Available balance rule (server-side):**

Payout balance distinguishes between **online/prepaid orders** (platform holds the funds) and **cash/due orders** (vendor holds the physical cash and must deposit it first).

```
availableBalance = netOnlineOrders − cashCommission + approvedCashDeposits − totalRequested

Where:
  netOnlineOrders      = Σ(orderGross − commission) for Delivered/Completed orders where
                           paymentMethod ∈ {Wallet, Razorpay} AND paymentStatus ≠ Due
  cashCommission       = Σ(orderGross × commissionRate / 100) for Delivered/Completed orders where
                           paymentMethod ∈ {Cash, PayLater} OR paymentStatus = Due
                           (commission owed to platform on vendor-collected cash)
  approvedCashDeposits = Σ amount of CashSettlement records with status = Settled
                           (admin confirmed receipt of the vendor's physical cash)
  totalRequested       = Σ amount of retailer's Payouts with status Pending/Approved/Paid

Equivalent simplified form:
  availableBalance = (lifetimePrepaidGross − lifetimeCommission) + approvedCashDeposits − totalRequested
  lifetimePrepaidGross = Σ(orderGross) for prepaid orders (Wallet/Razorpay, paymentStatus ≠ Due)
  lifetimeCommission   = Σ(orderGross × commissionRate / 100) for ALL Delivered/Completed orders
```

**Cash order flow:**  
1. Vendor collects cash from customer → balance decreases by commission owed.  
2. Vendor deposits cash physically to admin → `CashSettlement` created with `status: Pending`.  
3. Admin confirms receipt → `status: Settled` → balance increases by the full deposited amount, netting out the commission.

The request is rejected if `amount > availableBalance`. On success, admins get a notification + a socket `payout` event is emitted.

---

### 2. Get my payout history
`GET /api/payout/my-history?page=1&limit=10`

**Query:** `page` (default 1), `limit` (default 10).

**Success — `200`:**
```json
{
  "success": true,
  "data": [ /* Payout objects, newest first */ ],
  "pagination": { "total": 23, "page": 1, "pages": 3 }
}
```

---

## ADMIN endpoints (admin panel — `adminOnly`)

### 3. List all payouts
`GET /api/payout/all?search=&page=1&limit=10&date=YYYY-MM-DD`

- `search` — matches transactionId, retailer business name, or retailer name.
- `date` — filters to a single day.
- `retailer` is populated with `name email businessDetails`.

**Response** adds aggregate `stats`:
```json
{
  "success": true,
  "data": [ /* payouts, retailer populated */ ],
  "pagination": { "total": 50, "page": 1, "pages": 5 },
  "stats": { "total": 120000, "pending": 30000, "approved": 90000 }
}
```

### 4. Approve a payout
`PUT /api/payout/approve/:payoutId`

**Body:** `{ "transactionId": "TXN12345" }`

Sets `status = "Approved"`, stores `transactionId`, sets `processedAt`, notifies the retailer, emits a socket update.

**Success — `200`:** `{ "success": true, "message": "Payout approved", "data": <payout> }`
**`404`:** `{ "message": "Payout not found" }`

---

## Real-time (socket)
On request and approval, the server emits a `payout` update via `socketService.emitPayoutUpdate(payoutId, status, payout, retailerId)`. The Flutter app can listen for live status changes instead of polling.

---

## Notes / gotchas for the Flutter dev
1. **`ifsc` vs `ifscCode`** — flat request body uses `ifsc`; the stored/returned field is `ifscCode`.
2. **No object returned on request** — call `/my-history` after a successful request to refresh the list.
3. **Statuses:** `Pending → Approved`. (`Paid`/`Rejected` exist in the schema but no endpoint currently sets them.)
4. **Balance is computed live** from delivered/completed orders minus commission and prior payout requests — there's no stored wallet field driving it here.
5. All amounts are plain numbers in **INR**.
