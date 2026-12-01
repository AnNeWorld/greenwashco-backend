import mongoose from "mongoose";

const damageClaimSchema = new mongoose.Schema({
    claimId: {
        type: String,
        unique: true,
        required: true
    },
    order: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Order",
        required: true
    },
    customer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AppUser",
        required: true
    },
    vendor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    items: [{
        itemId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true
        },
        serviceName: String,
        garmentType: String,
        quantity: {
            type: Number,
            required: true
        },
        pricePerPiece: {
            type: Number,
            default: 0
        },
        price: {
            type: Number,
            required: true
        },
        damageType: {
            type: String,
            enum: ["Tear", "Burn", "Stain", "Color Damage", "Shrinkage", "Missing Item", "Other"],
            required: true
        },
        customerRemarks: String
    }],
    description: {
        type: String,
        required: true
    },
    images: {
        type: [String],
        default: []
    },
    evidence: {
        type: [String],
        default: []
    },
    status: {
        type: String,
        enum: ["Pending", "Under Review", "Approved", "Rejected", "Closed"],
        default: "Pending"
    },
    damageLevel: {
        type: String,
        enum: ["Minor", "Moderate", "Major", "Complete Damage / Lost", "None"],
        default: "None"
    },
    compensationCoins: {
        type: Number,
        default: 0
    },
    adminRemarks: {
        type: String,
        default: ""
    },
    vendorRemarks: {
        type: String,
        default: ""
    },
    rejectionReason: {
        type: String,
        default: ""
    },
    submittedAt: {
        type: Date,
        default: Date.now
    },
    approvedAt: Date,
    rejectedAt: Date,
    closedAt: Date
}, { timestamps: true });

export default mongoose.model("DamageClaim", damageClaimSchema);
