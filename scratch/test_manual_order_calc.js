import mongoose from "mongoose";
import dotenv from "dotenv";
import User from "../models/User.js";
import AppUser from "../models/AppUser.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import AppSetting from "../models/AppSetting.js";
import { calculateDeliveryFee } from "../controllers/deliveryChargeController.js";
import { createManualOrder } from "../controllers/shopController.js";

dotenv.config();

async function runTests() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Connected to MongoDB...");

        // 1. Setup AppSetting
        let appSetting = await AppSetting.findOne();
        if (!appSetting) {
            appSetting = await AppSetting.create({ bottleDepositCharge: 100 });
        } else {
            appSetting.bottleDepositCharge = 100;
            await appSetting.save();
        }

        // 2. Setup Retailer
        let retailer = await User.findOne({ email: "retailer_test_manual@difwa.com" });
        if (!retailer) {
            retailer = await User.create({
                name: "Test Retailer Manual",
                email: "retailer_test_manual@difwa.com",
                password: "password123",
                role: "retailer",
                status: "approved",
                bottleDepositCharge: 150, // Retailer specific bottle deposit
                isBottleDepositEnabled: true,
                deliveryChargePermission: true,
                retailerMaxDeliveryKm: 15,
                retailerDeliverySlabs: [
                    { minKm: 0, maxKm: 5, charge: 40 },
                    { minKm: 5, maxKm: 15, charge: 80 }
                ],
                climateCharges: {
                    isNightSurgeEnabled: true,
                    nightStartHour: 0, // dynamic night surge
                    nightEndHour: 23,  // covering current time
                    nightCharge: 25,
                    isWeatherSurgeEnabled: false
                },
                floorCharges: {
                    isFloorChargeEnabled: true,
                    liftCharge: 10,
                    stairSlabs: [
                        { floor: 1, charge: 15 },
                        { floor: 3, charge: 30 }
                    ]
                },
                businessDetails: {
                    storeDisplayName: "Manual Order Store",
                    location: {
                        coordinates: { lat: 12.9716, lng: 77.5946 }
                    }
                }
            });
            console.log("Created Test Retailer");
        } else {
            // Update retailer properties to ensure consistent state
            retailer.bottleDepositCharge = 150;
            retailer.isBottleDepositEnabled = true;
            retailer.deliveryChargePermission = true;
            retailer.retailerDeliverySlabs = [
                { minKm: 0, maxKm: 5, charge: 40 },
                { minKm: 5, maxKm: 15, charge: 80 }
            ];
            retailer.climateCharges = {
                isNightSurgeEnabled: true,
                nightStartHour: 0,
                nightEndHour: 24,
                nightCharge: 25,
                isWeatherSurgeEnabled: false
            };
            retailer.floorCharges = {
                isFloorChargeEnabled: true,
                liftCharge: 10,
                stairSlabs: [
                    { floor: 1, charge: 15 },
                    { floor: 3, charge: 30 }
                ]
            };
            retailer.businessDetails = {
                storeDisplayName: "Manual Order Store",
                location: {
                    coordinates: { lat: 12.9716, lng: 77.5946 }
                }
            };
            await retailer.save();
        }

        // 3. Setup Customer
        let customer = await AppUser.findOne({ phoneNumber: "8888888888" });
        if (!customer) {
            customer = await AppUser.create({
                fullName: "Test Customer Manual",
                phoneNumber: "8888888888",
                isVerified: true,
                addresses: [{
                    label: "Home",
                    fullAddress: "Test Address",
                    city: "Bangalore",
                    state: "Karnataka",
                    pincode: "560001",
                    isDefault: true,
                    coordinates: {
                        lat: 12.9784, // ~1 km from retailer coordinates (77.5946, 12.9716)
                        lng: 77.5946
                    }
                }]
            });
            console.log("Created Test Customer");
        } else {
            customer.addresses = [{
                label: "Home",
                fullAddress: "Test Address",
                city: "Bangalore",
                state: "Karnataka",
                pincode: "560001",
                isDefault: true,
                coordinates: {
                    lat: 12.9784,
                    lng: 77.5946
                }
            }];
            await customer.save();
        }

        // 4. Setup Product
        let product = await Product.findOne({ name: "Manual Test Water Can" });
        if (!product) {
            product = await Product.create({
                name: "Manual Test Water Can",
                description: "Manual Test Water Can description",
                price: 90,
                unit: "Cans",
                retailer: retailer._id,
                stock: 500,
                category: new mongoose.Types.ObjectId(),
                requiresBottleDeposit: true
            });
            console.log("Created Requires Bottle Deposit Product");
        }

        console.log("\n--- Testing calculateDeliveryFee Controller ---");

        // Helper to mock req/res
        const createMockRes = (resolve) => {
            const resObj = {};
            resObj.status = (code) => {
                resObj.statusCode = code;
                return resObj;
            };
            resObj.json = (data) => {
                resObj.body = data;
                resolve(resObj);
                return resObj;
            };
            return resObj;
        };

        // Test 1: Calculation with 2 cans, no lift, floor 2 (stairSlabs floor 1 -> 15 charge), hasEmptyBottles = false
        const req1 = {
            body: {
                vendorId: retailer._id.toString(),
                customerId: customer._id.toString(),
                addressId: customer.addresses[0]._id.toString(),
                items: [{ product: product._id.toString(), quantity: 2 }],
                hasEmptyBottles: false,
                returnedBottlesCount: 0,
                floorNumber: 2,
                hasLift: false
            }
        };

        const res1 = await new Promise((resolve) => {
            calculateDeliveryFee(req1, createMockRes(resolve));
        });

        console.log("Test 1 Result Body:", JSON.stringify(res1.body, null, 2));
        if (res1.statusCode !== 200 || !res1.body.success) {
            throw new Error("Test 1 calculation failed: status " + res1.statusCode);
        }

        // Expected output:
        // deliveryFee: 40 (distance ~0.76km falls in 0-5 slab)
        // bottleDepositFee: 2 * 150 = 300
        // weatherSurgeFee: 0
        // nightSurgeFee: 25
        // floorChargeFee: 15 * 2 = 30 (since stairSlabs matches floor 1 charge of 15, multiplied by 2 cans)
        console.log(`- Delivery Fee: ₹${res1.body.deliveryFee} (Expected: 40)`);
        console.log(`- Bottle Deposit Fee: ₹${res1.body.bottleDepositFee} (Expected: 300)`);
        console.log(`- Night Surge Fee: ₹${res1.body.nightSurgeFee} (Expected: 25)`);
        console.log(`- Floor Charge Fee: ₹${res1.body.floorChargeFee} (Expected: 30)`);

        if (res1.body.deliveryFee !== 40 ||
            res1.body.bottleDepositFee !== 300 ||
            res1.body.nightSurgeFee !== 25 ||
            res1.body.floorChargeFee !== 30) {
            throw new Error("Calculation mismatch on Test 1");
        }

        console.log("\n--- Testing createManualOrder Controller ---");

        // Prepare request body for manual order
        const req2 = {
            user: retailer, // Logged in retailer
            body: {
                customerId: customer._id.toString(),
                items: [{ productId: product._id.toString(), quantity: 2, price: 90 }],
                paymentStatus: "Pending",
                totalAmount: 180 + 40 + 300 + 25 + 30, // subtotal + fees
                paymentMethod: "Cash",
                deliveryAddress: {
                    address: "Test Address",
                    city: "Bangalore"
                },
                deliveryFee: 40,
                bottleDepositFee: 300,
                weatherSurgeFee: 0,
                nightSurgeFee: 25,
                floorChargeFee: 30,
                hasEmptyBottles: false,
                returnedBottlesCount: 0,
                floorNumber: 2,
                hasLift: false
            }
        };

        const res2 = await new Promise((resolve) => {
            createManualOrder(req2, createMockRes(resolve));
        });

        console.log("Test 2 Result Body:", JSON.stringify(res2.body, null, 2));
        if (!res2.body.success) {
            throw new Error("Test 2 manual order creation failed");
        }

        const createdOrder = await Order.findById(res2.body.data._id);
        console.log("\nSaved Order fields in DB:");
        console.log(`- deliveryFee: ₹${createdOrder.deliveryFee}`);
        console.log(`- bottleDepositFee: ₹${createdOrder.bottleDepositFee}`);
        console.log(`- weatherSurgeFee: ₹${createdOrder.weatherSurgeFee}`);
        console.log(`- nightSurgeFee: ₹${createdOrder.nightSurgeFee}`);
        console.log(`- floorChargeFee: ₹${createdOrder.floorChargeFee}`);
        console.log(`- hasEmptyBottles: ${createdOrder.hasEmptyBottles}`);
        console.log(`- returnedBottlesCount: ${createdOrder.returnedBottlesCount}`);
        console.log(`- floorNumber (stored inside deliveryAddress): ${createdOrder.deliveryAddress?.floorNumber}`);
        console.log(`- hasLift (stored inside deliveryAddress): ${createdOrder.deliveryAddress?.hasLift}`);

        if (createdOrder.deliveryFee !== 40 ||
            createdOrder.bottleDepositFee !== 300 ||
            createdOrder.weatherSurgeFee !== 0 ||
            createdOrder.nightSurgeFee !== 25 ||
            createdOrder.floorChargeFee !== 30 ||
            createdOrder.hasEmptyBottles !== false ||
            createdOrder.returnedBottlesCount !== 0 ||
            createdOrder.deliveryAddress?.floorNumber !== 2 ||
            createdOrder.deliveryAddress?.hasLift !== false) {
            throw new Error("Fields saved incorrectly on Order document");
        }

        console.log("\n✅ ALL BACKEND TESTS PASSED SUCCESSFULLY!");

    } catch (err) {
        console.error("❌ Test failed:", err);
        process.exit(1);
    } finally {
        await mongoose.disconnect();
    }
}

runTests();
