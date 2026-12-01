import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import Order from "../models/Order.js";
import DeliveryChargeSetting from "../models/DeliveryChargeSetting.js";
import {
    getDeliveryChargeSetting,
    calculateDistanceKm,
    resolveDeliveryCharge
} from "../services/deliveryChargeService.js";
import { getWeatherCondition } from "../services/weatherService.js";

// ─── ADMIN: Get current delivery charge settings ───────────────────────────
export const getDeliveryChargeSettings = async (req, res) => {
    try {
        const setting = await getDeliveryChargeSetting();
        res.status(200).json({ success: true, data: setting });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── ADMIN: Update delivery charge slabs ───────────────────────────────────
export const updateDeliveryChargeSettings = async (req, res) => {
    try {
        const { slabs, maxDeliveryKm, note, retailerSlabOptions } = req.body;
        const adminId = req.user?.id || req.user?._id;

        if (!slabs || !Array.isArray(slabs) || slabs.length === 0) {
            return res.status(400).json({ success: false, message: "Slabs array is required" });
        }

        for (const slab of slabs) {
            if (slab.minKm === undefined || slab.maxKm === undefined || slab.charge === undefined) {
                return res.status(400).json({ success: false, message: "Each slab must have minKm, maxKm and charge" });
            }
            if (slab.minKm >= slab.maxKm) {
                return res.status(400).json({ success: false, message: `Invalid slab: minKm (${slab.minKm}) must be less than maxKm (${slab.maxKm})` });
            }
            if (slab.charge < 0) {
                return res.status(400).json({ success: false, message: "Delivery charge cannot be negative" });
            }
        }

        let setting = await DeliveryChargeSetting.findOne({ isActive: true });

        if (!setting) {
            setting = new DeliveryChargeSetting({
                slabs,
                maxDeliveryKm: maxDeliveryKm || 30,
                updatedBy: adminId,
                retailerSlabOptions: retailerSlabOptions || []
            });
        } else {
            setting.history.push({
                slabs: setting.slabs,
                maxDeliveryKm: setting.maxDeliveryKm,
                changedBy: adminId,
                note: note || "Delivery charge settings updated"
            });
            setting.slabs = slabs;
            setting.maxDeliveryKm = maxDeliveryKm || setting.maxDeliveryKm;
            setting.updatedBy = adminId;
            if (retailerSlabOptions !== undefined) {
                setting.retailerSlabOptions = retailerSlabOptions;
            }
        }

        await setting.save();
        res.status(200).json({ success: true, message: "Delivery charge settings updated", data: setting });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── ADMIN: Toggle delivery charge permission for a retailer ──────────────
// PATCH /api/delivery-charge/retailer-permission/:retailerId
export const toggleRetailerDeliveryPermission = async (req, res) => {
    try {
        const { retailerId } = req.params;
        const retailer = await User.findById(retailerId);
        if (!retailer || retailer.role !== "retailer") {
            return res.status(404).json({ success: false, message: "Retailer not found" });
        }
        retailer.deliveryChargePermission = !retailer.deliveryChargePermission;
        await retailer.save();
        res.status(200).json({
            success: true,
            message: `Delivery charge permission ${retailer.deliveryChargePermission ? "granted" : "revoked"} for ${retailer.name}`,
            deliveryChargePermission: retailer.deliveryChargePermission
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── ADMIN: Update only retailerSlabOptions ────────────────────────────────
// PUT /api/delivery-charge/retailer-slab-options
export const updateRetailerSlabOptions = async (req, res) => {
    try {
        const { retailerSlabOptions } = req.body;
        if (!Array.isArray(retailerSlabOptions)) {
            return res.status(400).json({ success: false, message: "retailerSlabOptions must be an array" });
        }
        for (const opt of retailerSlabOptions) {
            if (opt.minKm >= opt.maxKm) {
                return res.status(400).json({ success: false, message: "Invalid option: minKm must be less than maxKm" });
            }
            if (opt.charge < 0) {
                return res.status(400).json({ success: false, message: "Charge cannot be negative" });
            }
        }
        let setting = await DeliveryChargeSetting.findOne({ isActive: true });
        if (!setting) {
            setting = new DeliveryChargeSetting({ slabs: [], retailerSlabOptions });
        } else {
            setting.retailerSlabOptions = retailerSlabOptions;
        }
        await setting.save();
        res.status(200).json({ success: true, message: "Retailer slab options updated", data: setting.retailerSlabOptions });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── RETAILER: Get their own delivery charge settings ─────────────────────
// GET /api/retailer/delivery-charges
export const getRetailerDeliveryCharges = async (req, res) => {
    try {
        const retailer = await User.findById(req.user.id).select("deliveryChargePermission retailerDeliverySlabs retailerMaxDeliveryKm");
        if (!retailer) return res.status(404).json({ success: false, message: "Retailer not found" });

        const globalSetting = await getDeliveryChargeSetting();

        res.status(200).json({
            success: true,
            data: {
                deliveryChargePermission: retailer.deliveryChargePermission,
                retailerDeliverySlabs: retailer.retailerDeliverySlabs || [],
                availableSlabOptions: globalSetting.retailerSlabOptions || [],
                maxDeliveryKm: globalSetting.maxDeliveryKm,
                retailerMaxDeliveryKm: retailer.retailerMaxDeliveryKm || null
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── RETAILER: Update their own delivery charge slabs ────────────────────
// PUT /api/retailer/delivery-charges
export const updateRetailerDeliveryCharges = async (req, res) => {
    try {
        const { slabs, retailerMaxDeliveryKm } = req.body;
        const retailer = await User.findById(req.user.id);
        if (!retailer) return res.status(404).json({ success: false, message: "Retailer not found" });

        if (!retailer.deliveryChargePermission) {
            return res.status(403).json({ success: false, message: "You do not have permission to set custom delivery charges" });
        }

        if (!Array.isArray(slabs)) {
            return res.status(400).json({ success: false, message: "slabs must be an array" });
        }

        const maxLimit = retailerMaxDeliveryKm || 30; // default to 30 if not provided
        let highestMaxKm = 0;

        for (const slab of slabs) {
            if (slab.minKm >= slab.maxKm) {
                return res.status(400).json({ success: false, message: "Invalid slab: minKm must be less than maxKm" });
            }
            if (slab.charge < 0) {
                return res.status(400).json({ success: false, message: "Charge cannot be negative" });
            }
            if (slab.maxKm > highestMaxKm) {
                highestMaxKm = slab.maxKm;
            }
        }

        if (highestMaxKm > maxLimit) {
            return res.status(400).json({ success: false, message: `The maximum distance in your slabs (${highestMaxKm} km) cannot exceed your Max Delivery Distance (${maxLimit} km).` });
        }

        retailer.retailerDeliverySlabs = slabs;
        retailer.retailerMaxDeliveryKm = maxLimit;
        retailer.markModified("retailerDeliverySlabs");
        await retailer.save();

        res.status(200).json({
            success: true,
            message: "Delivery charges updated",
            data: {
                slabs: retailer.retailerDeliverySlabs,
                retailerMaxDeliveryKm: retailer.retailerMaxDeliveryKm
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── APP: Calculate delivery charge before checkout ─────────────────────────
// POST /api/delivery-charge/calculate
// Body: { vendorId, userLat, userLng } OR { vendorId, addressId }
export const calculateDeliveryFee = async (req, res) => {
    try {
        const { vendorId, userLat, userLng, addressId, items, hasEmptyBottles, returnedBottlesCount } = req.body;
        const userId = req.body.customerId || req.userId;

        if (!vendorId) {
            return res.status(400).json({ success: false, message: "vendorId is required" });
        }

        const vendor = await User.findById(vendorId).select("businessDetails.location deliveryChargePermission retailerDeliverySlabs retailerMaxDeliveryKm bottleDepositCharge isBottleDepositEnabled climateCharges floorCharges");
        if (!vendor) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        const vendorCoords = vendor.businessDetails?.location?.coordinates;
        if (!vendorCoords?.lat || !vendorCoords?.lng) {
            return res.status(422).json({
                success: false,
                message: "Vendor has not set up their store location. Delivery fee cannot be calculated."
            });
        }

        let destLat = userLat;
        let destLng = userLng;
        let floorNum = parseInt(req.body.floorNumber) || 0;
        let liftAvail = req.body.hasLift === true || req.body.hasLift === 'true';

        if ((!destLat || !destLng || req.body.floorNumber === undefined) && addressId) {
            const user = await AppUser.findById(userId).select("addresses");
            const addr = user?.addresses?.id(addressId);
            if (addr) {
                if (addr.coordinates?.lat && addr.coordinates?.lng) {
                    destLat = addr.coordinates.lat;
                    destLng = addr.coordinates.lng;
                }
                if (req.body.floorNumber === undefined && addr.floorNumber !== undefined) {
                    floorNum = addr.floorNumber;
                }
                if (req.body.hasLift === undefined && addr.hasLift !== undefined) {
                    liftAvail = addr.hasLift;
                }
            }
        }

        // Distance-based delivery fee — gracefully skipped when coordinates unavailable.
        // Floor charge and bottle deposit don't need GPS so we always compute them.
        let distanceKm = 0;
        let charge = 0;
        let slab = { minKm: 0, maxKm: 0, charge: 0 };
        let chargeOwner = "platform";
        let hasCoordinates = !!(destLat && destLng);
        let deliverable = true;
        let maxDeliveryKm = 30;

        if (hasCoordinates) {
            distanceKm = await calculateDistanceKm(
                vendorCoords.lat,
                vendorCoords.lng,
                parseFloat(destLat),
                parseFloat(destLng)
            );

            const globalSetting = await getDeliveryChargeSetting();
            let slabsToUse = globalSetting.slabs;
            maxDeliveryKm = globalSetting.maxDeliveryKm;

            if (vendor.deliveryChargePermission && vendor.retailerDeliverySlabs && vendor.retailerDeliverySlabs.length > 0) {
                slabsToUse = vendor.retailerDeliverySlabs;
                chargeOwner = "retailer";
                maxDeliveryKm = vendor.retailerMaxDeliveryKm || globalSetting.maxDeliveryKm;
            }

            const resolved = resolveDeliveryCharge(distanceKm, { ...globalSetting.toObject(), slabs: slabsToUse, maxDeliveryKm });
            charge = resolved.charge;
            slab = resolved.slab;

            if (!resolved.deliverable) {
                deliverable = false;
            }
        }

        // Calculate Bottle Deposit Fee if items are provided
        let bottleDepositFee = 0;
        let requiredBottlesCount = 0;
        const isBottleDepositEnabled = vendor.isBottleDepositEnabled === true;

        if (items && Array.isArray(items) && items.length > 0) {
            const Product = (await import("../models/Product.js")).default;
            const AppSetting = (await import("../models/AppSetting.js")).default;

            for (const item of items) {
                const product = await Product.findById(item.product || item.id);
                if (product && product.requiresBottleDeposit) {
                    requiredBottlesCount += (parseInt(item.quantity) || 0);
                }
            }

            if (vendor.isBottleDepositEnabled === true) {
                let depositCharge = vendor.bottleDepositCharge;
                if (depositCharge === undefined || depositCharge === null) {
                    const appSetting = await AppSetting.findOne();
                    depositCharge = appSetting?.bottleDepositCharge ?? 100;
                }
                if (requiredBottlesCount > 0) {
                    const hasEmpty = hasEmptyBottles === true || hasEmptyBottles === 'true';
                    const returnedCount = hasEmpty ? Math.max(0, parseInt(returnedBottlesCount) || 0) : 0;
                    const remainingBottles = Math.max(0, requiredBottlesCount - returnedCount);
                    bottleDepositFee = remainingBottles * depositCharge;
                } else {
                    bottleDepositFee = depositCharge;
                }
            }
        }

        // Calculate Climate Surge Fees
        let weatherSurgeFee = 0;
        let nightSurgeFee = 0;
        if (vendor.climateCharges) {
            const cc = vendor.climateCharges;
            if (cc.isNightSurgeEnabled) {
                // MOCK FOR TESTING: Force hour to 23 (11 PM) to trigger Night Surge. Restore to: new Date().getHours();
                // const currentHour = 23;
                const currentHour = new Date().getHours();
                const start = cc.nightStartHour ?? 21;
                const end = cc.nightEndHour ?? 5;
                let isNight = false;
                if (start > end) {
                    isNight = currentHour >= start || currentHour < end;
                } else {
                    isNight = currentHour >= start && currentHour < end;
                }
                if (isNight) {
                    nightSurgeFee = cc.nightCharge || 0;
                }
            }

            if (cc.isWeatherSurgeEnabled && destLat && destLng) {
                // MOCK FOR TESTING: Force condition to 'Rain' to trigger Weather Surge. Restore to: await getWeatherCondition(destLat, destLng);
                const condition = await getWeatherCondition(destLat, destLng);
                // const condition = 'Rain';
                if (condition === "Rain" || condition === "Drizzle") {
                    weatherSurgeFee = cc.rainCharge || 0;
                }
            }
        }

        // Calculate Floor Charge Fee
        // Config lives in GET /shops/:shopId/floor-charges — we only compute the fee here.
        let floorChargeFee = 0;
        const vendorFloorCharges = vendor.floorCharges?.isFloorChargeEnabled
            ? vendor.floorCharges
            : null;

        let effectiveFloorCharges = vendorFloorCharges;
        if (!effectiveFloorCharges) {
            const AppSettingModel = (await import("../models/AppSetting.js")).default;
            const platformSetting = await AppSettingModel.findOne().lean();
            if (platformSetting?.platformFloorCharges?.isFloorChargeEnabled) {
                effectiveFloorCharges = platformSetting.platformFloorCharges;
            }
        }

        if (effectiveFloorCharges && floorNum > 0) {
            let baseFloorCharge = 0;
            if (liftAvail) {
                baseFloorCharge = effectiveFloorCharges.liftCharge || 0;
            } else if (effectiveFloorCharges.stairSlabs?.length > 0) {
                const sorted = [...effectiveFloorCharges.stairSlabs].sort((a, b) => b.floor - a.floor);
                const match = sorted.find(s => s.floor <= floorNum);
                baseFloorCharge = match ? match.charge : 0;
            }
            const multiplier = requiredBottlesCount > 0 ? requiredBottlesCount : 1;
            floorChargeFee = baseFloorCharge * multiplier;
        }

        return res.status(200).json({
            success: true,
            deliverable,
            distanceKm,
            deliveryFee: charge,
            bottleDepositFee,
            weatherSurgeFee,
            nightSurgeFee,
            floorChargeFee,
            isFreeDelivery: charge === 0,
            chargeOwner,
            slab: slab ? { from: slab.minKm, to: slab.maxKm, charge: slab.charge } : null,
            message: deliverable
                ? (charge === 0
                    ? "Free delivery for your area!"
                    : `Delivery charge ₹${charge} applies for ${distanceKm} km distance.`)
                : `Sorry, delivery is not available beyond ${maxDeliveryKm} km. Your distance is ${distanceKm} km.`,
            isBottleDepositEnabled,
            requiredBottlesCount,
        });
    } catch (error) {
        console.error("calculateDeliveryFee error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── ADMIN: Get delivery income report ────────────────────────────────────
export const getDeliveryIncomeReport = async (req, res) => {
    try {
        const { page = 1, limit = 20, from, to } = req.query;
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        const dateFilter = {};
        if (from) dateFilter.$gte = new Date(from);
        if (to) {
            const toDate = new Date(to);
            toDate.setHours(23, 59, 59, 999);
            dateFilter.$lte = toDate;
        }

        const query = {
            status: { $in: ["Delivered", "Completed"] },
            ...(Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {})
        };

        const orders = await Order.find(query)
            .populate("user", "fullName phoneNumber")
            .populate("items.retailer", "name businessDetails.businessName deliveryChargePermission")
            .select("orderId totalAmount deliveryFee distance commissionAmount commissionRate createdAt status paymentMethod")
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum);

        const totalCount = await Order.countDocuments(query);

        const totals = await Order.aggregate([
            { $match: query },
            {
                $group: {
                    _id: null,
                    totalDeliveryIncome: { $sum: "$deliveryFee" },
                    totalPlatformDeliveryIncome: {
                        $sum: { $cond: [{ $eq: ["$deliveryChargeOwner", "platform"] }, "$deliveryFee", 0] }
                    },
                    totalCommissionIncome: { $sum: "$commissionAmount" },
                    totalOrderValue: { $sum: "$totalAmount" },
                    totalOrders: { $sum: 1 }
                }
            }
        ]);

        const summary = totals[0] || {
            totalDeliveryIncome: 0,
            totalPlatformDeliveryIncome: 0,
            totalCommissionIncome: 0,
            totalOrderValue: 0,
            totalOrders: 0
        };

        res.status(200).json({
            success: true,
            data: {
                orders,
                summary: {
                    ...summary,
                    totalPlatformIncome: summary.totalPlatformDeliveryIncome + summary.totalCommissionIncome
                },
                pagination: {
                    total: totalCount,
                    totalPages: Math.ceil(totalCount / limitNum),
                    currentPage: pageNum,
                    limit: limitNum
                }
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// ─── RETAILER: Get their own delivery income ──────────────────────────────
// GET /api/retailer/delivery-income
export const getRetailerDeliveryIncome = async (req, res) => {
    try {
        const retailerId = req.user.id;
        const retailer = await User.findById(retailerId);
        if (!retailer) {
            return res.status(200).json({ success: true, data: { totalDeliveryIncome: 0, totalOrders: 0, orders: [] } });
        }

        const orders = await Order.find({
            "items.retailer": retailerId,
            status: { $in: ["Delivered", "Completed"] },
            deliveryFee: { $gt: 0 },
            deliveryChargeOwner: "retailer"
        }).select("orderId totalAmount deliveryFee createdAt").sort({ createdAt: -1 }).limit(50);

        const totalDeliveryIncome = orders.reduce((sum, o) => sum + (o.deliveryFee || 0), 0);

        res.status(200).json({
            success: true,
            data: { totalDeliveryIncome, totalOrders: orders.length, orders }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
