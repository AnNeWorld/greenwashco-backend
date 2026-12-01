import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import "dotenv/config";

import User from "../models/User.js";
import AppUser from "../models/AppUser.js";

const MONGO_URI =
    process.env.MONGO_URI ||
    "mongodb+srv://difwaservices_db_user:RJDJ98Cc3opdnZyz@cluster0.c8z6org.mongodb.net/greenwashco?appName=Cluster0";

// ── Credentials (change before production) ──────────────────────────────────
const VENDOR_EMAIL    = "vendor@greenwashco.in";
const VENDOR_PASSWORD = "Vendor@1234";
const VENDOR_PHONE    = "9000000001";

const CUSTOMER_PHONE  = "9000000002";
const CUSTOMER_OTP    = "123456";          // fixed OTP for testing
const CUSTOMER_NAME   = "Test Customer";

const ADMIN_EMAIL     = "admin@greenwashco.in";
const ADMIN_PASSWORD  = "Admin@1234";
const ADMIN_PHONE     = "9000000000";
// ────────────────────────────────────────────────────────────────────────────

async function seed() {
    await mongoose.connect(MONGO_URI);
    console.log("✅ Connected to MongoDB (greenwashco)");

    // ── 1. Vendor / Retailer ────────────────────────────────────────────────
    const salt = await bcrypt.genSalt(10);
    const hashedPwd = await bcrypt.hash(VENDOR_PASSWORD, salt);

    let vendor = await User.findOne({ email: VENDOR_EMAIL });
    if (vendor) {
        vendor.password = hashedPwd;
        vendor.savedPassword = VENDOR_PASSWORD;
        vendor.status = "approved";
        vendor.isShopActive = true;
        await vendor.save();
        console.log("♻️  Vendor already exists — password reset.");
    } else {
        vendor = await User.create({
            name: "GreenWash Test Vendor",
            email: VENDOR_EMAIL,
            password: hashedPwd,
            savedPassword: VENDOR_PASSWORD,
            role: "retailer",
            status: "approved",
            phone: VENDOR_PHONE,
            isShopActive: true,
            businessDetails: {
                businessName: "GreenWash Test Shop",
                storeDisplayName: "GreenWash Test Shop",
                businessType: "Laundry Shop",
                location: {
                    address: "1, Test Street",
                    city: "Lucknow",
                    state: "Uttar Pradesh",
                    pincode: "226001",
                    coordinates: { lat: 26.8467, lng: 80.9462 },
                },
            },
            processingCapacityKgPerDay: 50,
            machineCount: 2,
            acceptedServiceTypes: ["Wash & Fold", "Iron Only", "Express Wash"],
        });
        console.log("✅ Vendor created.");
    }

    // ── 2. Admin (super-admin — role: "admin" with no roleId bypasses all
    //    permission checks, see middleware/permissionMiddleware.js) ────────
    const adminHashedPwd = await bcrypt.hash(ADMIN_PASSWORD, salt);

    let admin = await User.findOne({ email: ADMIN_EMAIL });
    if (admin) {
        admin.password = adminHashedPwd;
        admin.savedPassword = ADMIN_PASSWORD;
        admin.role = "admin";
        admin.status = "approved";
        await admin.save();
        console.log("♻️  Admin already exists — password reset.");
    } else {
        admin = await User.create({
            name: "GreenWash Test Admin",
            email: ADMIN_EMAIL,
            password: adminHashedPwd,
            savedPassword: ADMIN_PASSWORD,
            role: "admin",
            status: "approved",
            phone: ADMIN_PHONE,
        });
        console.log("✅ Admin created.");
    }

    // ── 3. Customer (AppUser) with fixed OTP ───────────────────────────────
    const otpExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000); // 1 year

    let customer = await AppUser.findOne({ phoneNumber: CUSTOMER_PHONE });
    if (customer) {
        customer.otp = CUSTOMER_OTP;
        customer.otpExpiry = otpExpiry;
        await customer.save();
        console.log("♻️  Customer already exists — OTP reset.");
    } else {
        customer = await AppUser.create({
            fullName: CUSTOMER_NAME,
            phoneNumber: CUSTOMER_PHONE,
            otp: CUSTOMER_OTP,
            otpExpiry,
            isVerified: true,
        });
        console.log("✅ Customer created.");
    }

    // ── Print credentials ───────────────────────────────────────────────────
    console.log("\n═══════════════════════════════════════════");
    console.log("  GREENWASHCO TEST CREDENTIALS");
    console.log("═══════════════════════════════════════════");
    console.log("\n🛡️   ADMIN LOGIN");
    console.log(`  Email    : ${ADMIN_EMAIL}`);
    console.log(`  Password : ${ADMIN_PASSWORD}`);
    console.log(`  Role     : admin (super-admin, all permissions)`);
    console.log("\n📦  VENDOR APP LOGIN");
    console.log(`  Email    : ${VENDOR_EMAIL}`);
    console.log(`  Password : ${VENDOR_PASSWORD}`);
    console.log(`  Phone    : ${VENDOR_PHONE}`);
    console.log(`  Role     : retailer (approved)`);
    console.log("\n📱  CUSTOMER APP LOGIN");
    console.log(`  Phone    : ${CUSTOMER_PHONE}`);
    console.log(`  OTP      : ${CUSTOMER_OTP}  (fixed — valid 1 year)`);
    console.log("\n═══════════════════════════════════════════\n");

    await mongoose.disconnect();
}

seed().catch((err) => {
    console.error("❌ Seed failed:", err.message);
    process.exit(1);
});
