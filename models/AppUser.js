import mongoose from "mongoose";

const appUserSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            // required: true,
            trim: true,
        },
        email: {
            type: String,
            unique: true,
            sparse: true,
        },
        phoneNumber: {
            type: String,
            required: true,
            unique: true,
            validate: {
                validator: function (v) {
                    return /^[6-9]\d{9}$/.test(v);
                },
                message: props => `'${props.value}' is not a valid 10-digit Indian mobile number.`
            }
        },

        referralCode: {
            type: String,
            unique: true,
            sparse: true
        },
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'AppUser'
        },
        password: {
            type: String,
            // required: false,
        },
        firebaseUid: {
            type: String,
            unique: true,
            sparse: true
        },
        isGoogleUser: {
            type: Boolean,
            default: false
        },

        // ✅ ADD HERE
        fcmToken: {
            type: String,
            default: null
        },
        // Multi-device push tokens (source of truth). `fcmToken` kept for back-compat.
        fcmTokens: {
            type: [String],
            default: []
        },

        addresses: [
            {
                label: String,
                fullAddress: String,
                city: String,
                state: String,
                pincode: String,
                isDefault: { type: Boolean, default: false },
                floorNumber: { type: Number, default: 0 },
                hasLift: { type: Boolean, default: false },
                coordinates: {
                    lat: Number,
                    lng: Number
                }
            }
        ],
        isVerified: {
            type: Boolean,
            default: false,
        },
        walletBalance: {
            type: Number,
            default: 0
        },
        loyaltyPoints: {
            type: Number,
            default: 0
        },
        resetPasswordToken: { type: String, default: null },
        resetPasswordExpires: { type: Date, default: null },

        otp: {
            type: String,
            default: null
        },

        otpExpiry: {
            type: Date,
            default: null
        },
        addedByRetailer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        isManual: {
            type: Boolean,
            default: false
        },
        isBlocked: {
            type: Boolean,
            default: false
        },
        retailerBalances: [
            {
                retailer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
                balance: { type: Number, default: 0 }
            }
        ]

     

    },
    { timestamps: true } // ✅ options always here
);

export default mongoose.model("AppUser", appUserSchema);