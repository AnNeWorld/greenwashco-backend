import mongoose from "mongoose";

const LAUNDRY_STATUSES = [
    "Pending", "Accepted", "Pickup Scheduled", "Pickup Assigned", "Out for Pickup", "Picked Up", "Pickup Completed",
    "Received at Shop", "Washing", "Drying", "Ironing", "Packed", "Ready",
    "Out for Delivery", "Delivered", "Completed", "Cancelled",
    "Rider Assigned", "Rider Accepted", "Reassigned"
];

const orderSchema = new mongoose.Schema({
    orderId: {
        type: String,
        unique: true,
        required: true
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    items: [{
        // Distinguishes a laundry service line from a shop add-on product or an ad-hoc charge —
        // each uses a different subset of the fields below.
        itemType: {
            type: String,
            enum: ["service", "product", "charge"],
            default: "service"
        },
        serviceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Service"
        },
        serviceName: String,
        garmentType: String,
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product"
        },
        productName: String,
        chargeLabel: String,
        quantity: {
            type: Number,
            required: true
        },
        unit: {
            type: String,
            enum: ["kg", "piece"],
            default: "piece"
        },
        pricePerPiece: {
            type: Number,
            default: 0
        },
        pricePerKg: {
            type: Number,
            default: 0
        },
        price: {
            type: Number,
            required: true
        },
        retailer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        status: {
            type: String,
            enum: ["Received", "Washing", "Drying", "Ironing", "Packed", "Ready"],
            default: "Received"
        }
    }],
    totalAmount: {
        type: Number,
        required: true
    },
    deliveryFee: {
        type: Number,
        default: 0
    },
    pickupFee: {
        type: Number,
        default: 0
    },
    distance: {
        type: Number,
        default: 0
    },
    deliveryChargeOwner: {
        type: String,
        enum: ["platform", "retailer"],
        default: "platform"
    },
    status: {
        type: String,
        enum: LAUNDRY_STATUSES,
        default: "Pending"
    },
    // ─── Pickup logistics (Rider picks up dirty clothes from customer) ─────────
    pickupSlot: { type: String, default: null },                              // e.g. "9AM–11AM"
    pickupTime: { type: Date, default: null },                               // requested pickup datetime
    pickupRiderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    pickupAssignedAt: { type: Date, default: null },
    pickedUpAt: { type: Date, default: null },
    pickupStatus: {
        type: String,
        enum: ["Pending", "Assigned", "Accepted", "Out for Pickup", "Picked Up", "Pickup Completed"],
        default: "Pending"
    },
    // ─── Delivery logistics (Rider delivers clean clothes back to customer) ────
    deliveryTime: { type: Date, default: null },                             // scheduled delivery datetime
    deliveryRiderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, // mirrors order.rider
    deliveryAssignedAt: { type: Date, default: null },
    deliveryStatus: {
        type: String,
        enum: ["Pending", "Assigned", "Accepted", "Out for Delivery", "Delivered"],
        default: "Pending"
    },
    // ─── Laundry processing details ──────────────────────────────────────────
    serviceType: {
        type: String,
        enum: ["Wash & Fold", "Dry Clean", "Iron Only", "Wash & Iron", "Express"],
        required: true
    },
    garmentCount: { type: Number, default: 0 },
    orderWeightKg: { type: Number, default: 0 },
    specialInstructions: { type: String, default: "" },
    estimatedReadyTime: { type: Date, default: null },
    pricePerKg: { type: Number, default: 0 },
    pricePerPiece: { type: Number, default: 0 },
    deliveryAddress: {
        fullName: String,
        address: String,
        city: String,
        state: String,
        pincode: String,
        label: String,
        floorNumber: { type: Number, default: 0 },
        hasLift: { type: Boolean, default: false },
        coordinates: {
            lat: Number,
            lng: Number
        }
    },
    orderType: {
        type: String,
        enum: ["One-time", "Subscription"],
        default: "One-time"
    },
    subscriptionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Subscription"
    },
    deliverySlot: {
        type: String,
        default: null
    },
    paymentStatus: {
        type: String,
        enum: ["Pending", "Paid", "Failed", "Refunded", "Due"],
        default: "Pending"
    },
    paymentMethod: {
        type: String,
        enum: ["Wallet", "Razorpay", "Cash", "PayLater"],
        required: true
    },
    rider: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    },
    riderAssignmentStatus: {
        type: String,
        enum: ["None", "Pending", "Accepted", "Rejected"],
        default: "None"
    },
    deliveredAt: Date,
    statusHistory: [{
        status: { type: String, required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId },
        role: { type: String, enum: ['retailer', 'rider', 'system', 'user', 'admin'], default: 'system' },
        timestamp: { type: Date, default: Date.now }
    }],
    // ─── Reassignment ────────────────────────────────────────────────────────
    reassignedFrom: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    reassignedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    reassignedAt: { type: Date, default: null },
    delayAlertSentAt: { type: Date, default: null },
    // ─── Cancellation / refund ───────────────────────────────────────────────
    cancelledByRole: {
        type: String,
        enum: ["customer", "retailer", "rider", "admin", "system"],
        default: null
    },
    cancelledBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    cancelledByUser: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        default: null
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: null },
    cancelInitiatedAt: { type: Date, default: null },
    refundStatus: {
        type: String,
        enum: ["None", "Pending", "Refunded", "NotApplicable"],
        default: "None"
    },
    refundedAt: { type: Date, default: null },
    refundAmount: { type: Number, default: 0 },
    isManual: { type: Boolean, default: false },
    otp: { type: String, default: null },
    otpGeneratedAt: { type: Date, default: null },
    commissionRate: { type: Number, default: 0 },
    commissionAmount: { type: Number, default: 0 },
    weatherSurgeFee: { type: Number, default: 0 },
    nightSurgeFee: { type: Number, default: 0 },
    floorChargeFee: { type: Number, default: 0 },
    coinsApplied: { type: Number, default: 0 },
    cashPaid: { type: Number, default: 0 },
}, { timestamps: true });

export default mongoose.model("Order", orderSchema);
