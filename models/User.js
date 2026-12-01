import mongoose from "mongoose"

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: false,
        unique: true,
        sparse: true
    },
    password: {
        type: String,
        required: false
    },
    // Plain-text credential reference stored at account creation (admin-visible via PIN gate)
    savedPassword: {
        type: String,
        default: null,
        select: false
    },
    role: {
        type: String,
        enum: ["admin", "retailer", "rider"],
        default: "retailer"
    },
    walletBalance: { type: Number, default: 0 },
    cashInHand: { type: Number, default: 0 }, // Track physical cash collected by vendor
    isShopActive: { type: Boolean, default: true },
    phone: {
        type: String,
        required: false
    },
    alternateContact: String,
    whatsappNumber: String,
    status: {
        type: String,
        enum: ["draft", "under_review", "approved", "rejected"],
        default: "draft"
    },
    rejectionReason: {
        type: String,
        default: ""
    },
    businessDetails: {
        businessName: String,
        storeDisplayName: String,
        ownerName: String,
        businessType: {
            type: String,
            required: false
        },
        yearsInBusiness: String,
        coldStorage: {
            type: String,
            enum: ["Yes", "No"],
            default: "No"
        },
        monthlyPurchaseVolume: String,
        location: {
            address: String,
            city: String,
            state: String,
            pincode: String,
            landmark: String,
            coordinates: {
                lat: Number,
                lng: Number
            }
        },
        legal: {
            gst: String,
            fssai: String,
            licenseUrl: String,
            gstCertificateUrl: String
        },
        storeImage: String,
        deliverySlots: {
            type: [String],
            default: []
        },
        resetPasswordToken: { type: String, default: null },
        resetPasswordExpires: { type: Date, default: null },
        otp: { type: String, default: null },
        otpExpiry: { type: Date, default: null },
    },
    roleId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Role",
        default: null
    },
    isFirstLogin: {
        type: Boolean,
        default: true
    },
    permissions: {
        type: [String],
        default: []
    },
    updatedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    fcmToken: {
        type: String,
        default: null
    },
    // Multi-device push tokens (source of truth). `fcmToken` above is kept for
    // backward-compat; new code reads/writes this array via the token helpers.
    fcmTokens: {
        type: [String],
        default: []
    },
    // Whether the retailer can set their own delivery charges
    deliveryChargePermission: {
        type: Boolean,
        default: false
    },
    // Retailer's own custom delivery slabs (if deliveryChargePermission is true)
    retailerDeliverySlabs: [
        {
            minKm: { type: Number, required: true },
            maxKm: { type: Number, required: true },
            charge: { type: Number, required: true, min: 0 }
        }
    ],
    // Retailer's custom maximum delivery distance limit
    retailerMaxDeliveryKm: {
        type: Number,
        default: null
    },
    // Laundry shop details
    shopName: { type: String, default: '' },
    isFeatured: { type: Boolean, default: false },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    processingCapacityKgPerDay: { type: Number, default: 50 },
    machineCount: { type: Number, default: 1 },
    acceptedServiceTypes: { type: [String], default: ["Wash & Fold"] },
    serviceTurnaroundHours: {
        type: Map,
        of: Number,
        default: {
            "Wash & Fold": 24,
            "Dry Clean": 48,
            "Iron Only": 6,
            "Wash & Iron": 24,
            "Express": 12
        }
    },
    // Rider capability flags
    isPickupRider: { type: Boolean, default: true },
    isDeliveryRider: { type: Boolean, default: true },
    // Retailer's custom climate charges
    climateCharges: {
        isWeatherSurgeEnabled: { type: Boolean, default: false },
        isNightSurgeEnabled: { type: Boolean, default: false },
        rainCharge: { type: Number, default: 0 },
        sunnyCharge: { type: Number, default: 0 },
        nightCharge: { type: Number, default: 0 },
        nightStartHour: { type: Number, default: 21 },
        nightEndHour: { type: Number, default: 5 }
    },
    // Retailer's custom building floor charges
    floorCharges: {
        isFloorChargeEnabled: { type: Boolean, default: false },
        liftCharge: { type: Number, default: 0 },
        stairSlabs: [
            { floor: { type: Number }, charge: { type: Number } }
        ]
    },
    resetPasswordToken: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },
    otp: { type: String, default: null },
    otpExpiry: { type: Date, default: null },
}, { timestamps: true })

export default mongoose.model("User", userSchema, "users")