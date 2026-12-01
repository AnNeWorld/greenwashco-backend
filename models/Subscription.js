import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    service: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Service",
        required: true
    },
    retailer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    frequency: {
        type: String,
        enum: ["Weekly", "Bi-Weekly", "Monthly"],
        required: true
    },
    customDays: {
        type: [String], // ["Monday", "Wednesday", "Friday"]
        default: []
    },
    quantity: {
        type: Number,
        required: true,
        min: 1
    },
    serviceType: {
        type: String,
        enum: ["Wash & Fold", "Dry Clean", "Iron Only", "Wash & Iron"]
    },
    preferredPickupDay: {
        type: String,
        enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    },
    preferredPickupTime: { type: String, default: "09:00" },
    bagSize: { type: String, enum: ["Small", "Medium", "Large"], default: "Medium" },
    status: {
        type: String,
        enum: ["Active", "Paused", "Cancelled"],
        default: "Active"
    },
    startDate: {
        type: Date,
        default: Date.now
    },
    endDate: Date,
    vacationDates: [Date], // Dates to skip
    lastGeneratedDate: Date, // To prevent double generation
    isManual: {
        type: Boolean,
        default: false
    },
    paymentMethod: {
        type: String,
        enum: ["Wallet", "PayLater"],
        default: "Wallet"
    },
    initialPaidAmount: {
        type: Number,
        default: 0
    },
    deliveryAddress: {
        fullName: String,
        address: String, // Maps to fullAddress in AppUser
        city: String,
        state: String,
        pincode: String,
        label: String,
        floorNumber: { type: Number, default: 0 },
        hasLift: { type: Boolean, default: true },
        coordinates: {
            lat: Number,
            lng: Number
        }
    },
    deliverySlot: {
        type: String,
        default: null
    }
}, { timestamps: true });

export default mongoose.model("Subscription", subscriptionSchema);
