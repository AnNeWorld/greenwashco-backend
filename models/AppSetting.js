import mongoose from "mongoose";

const appSettingSchema = new mongoose.Schema({
    supportEmails: { type: [String], default: ["pritamcodeservir@gmail.com"] },
    bottleDepositCharge: { type: Number, default: 100 },
    // Global platform-level floor charges (used as fallback if vendor has none configured)
    platformFloorCharges: {
        isFloorChargeEnabled: { type: Boolean, default: false },
        liftCharge: { type: Number, default: 0 },
        stairSlabs: [
            { floor: { type: Number }, charge: { type: Number } }
        ]
    },
    damageClaimMultipliers: {
        type: Map,
        of: Number,
        default: {
            "Minor": 0.5,
            "Moderate": 1.0,
            "Major": 2.0,
            "Complete Damage / Lost": 3.0
        }
    }
}, { timestamps: true });

export default mongoose.model("AppSetting", appSettingSchema);
// supportEmails: { type: [String], default: ["pritamcodeservir@gmail.com"] }