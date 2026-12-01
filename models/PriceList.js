import mongoose from "mongoose";

const priceListSchema = new mongoose.Schema({
    retailerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    garmentType: {
        type: String,
        required: true
    },
    serviceType: {
        type: String,
        enum: ["Wash & Fold", "Dry Clean", "Iron Only", "Wash & Iron", "Express"],
        required: true
    },
    pricePerPiece: { type: Number, default: 0 },
    expressPrice: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
}, { 
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

priceListSchema.virtual("image").get(function () {
    const garment = (this.garmentType || "").toLowerCase().trim();
    if (garment.includes("t-shirt") || garment.includes("tshirt")) {
        return "https://img.icons8.com/color/96/t-shirt.png";
    }
    if (garment.includes("shirt") || garment.includes("polo")) {
        return "https://img.icons8.com/color/96/shirt.png";
    }
    if (garment.includes("sleeveless") || garment.includes("top") || garment.includes("vest")) {
        return "https://img.icons8.com/color/96/tank-top.png";
    }
    if (garment.includes("skirt")) {
        return "https://img.icons8.com/color/96/skirt.png";
    }
    if (garment.includes("suit") || garment.includes("blazer") || garment.includes("coat") || garment.includes("jacket")) {
        return "https://img.icons8.com/color/96/suit.png";
    }
    if (garment.includes("jean") || garment.includes("pants") || garment.includes("trouser")) {
        return "https://img.icons8.com/color/96/trousers.png";
    }
    if (garment.includes("saree") || garment.includes("sari")) {
        return "https://img.icons8.com/color/96/sari.png";
    }
    if (garment.includes("dress") || garment.includes("gown")) {
        return "https://img.icons8.com/color/96/dress.png";
    }
    if (garment.includes("bed") || garment.includes("sheet") || garment.includes("blanket") || garment.includes("quilt")) {
        return "https://img.icons8.com/color/96/blanket.png";
    }
    if (garment.includes("towel")) {
        return "https://img.icons8.com/color/96/towel.png";
    }
    if (garment.includes("undergarment") || garment.includes("socks") || garment.includes("underwear")) {
        return "https://img.icons8.com/color/96/underwear.png";
    }
    return "https://img.icons8.com/color/96/laundry.png"; // default fallback
});

export default mongoose.model("PriceList", priceListSchema);
