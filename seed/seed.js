import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import 'dotenv/config';

import User from '../models/User.js';
import AppUser from '../models/AppUser.js';
import Category from '../models/Category.js';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import Role from '../models/Role.js';
import Product from '../models/Product.js';
import PriceList from '../models/PriceList.js';
import Service from '../models/Service.js';

const MONGO_URI = process.env.MONGO_URI ||
    "mongodb+srv://difwaservices_db_user:RJDJ98Cc3opdnZyz@cluster0.c8z6org.mongodb.net/greenwashco?appName=Cluster0";

const seedData = async () => {
    try {
        await mongoose.connect(MONGO_URI);
        console.log('Connected to MongoDB (greenwashco) for seeding... 🔗');

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash('password123', salt);
        const vendorPassword = await bcrypt.hash('123456', salt);

        // 0. System Admin Role
        let adminRole = await Role.findOne({ name: 'System Administrator' });
        if (!adminRole) {
            adminRole = await Role.create({
                name: 'System Administrator',
                description: 'Full access to all GreenWashCo system modules.',
                permissions: ['ALL'],
                securityLevel: 100,
                isSystem: true,
            });
            console.log('System Administrator Role created 🛡️');
        } else {
            console.log('System Administrator Role already exists 🛡️');
        }

        // 1. Admin User
        let admin = await User.findOne({ email: 'admin@greenwashco.in' });
        if (!admin) {
            admin = await User.create({
                name: 'GreenWashCo Admin',
                email: 'admin@greenwashco.in',
                password: hashedPassword,
                role: 'admin',
                roleId: adminRole._id,
                permissions: ['ALL'],
                status: 'approved',
                isFirstLogin: false,
            });
            console.log('Admin created 👑');
        } else {
            admin.roleId = adminRole._id;
            admin.permissions = ['ALL'];
            admin.role = 'admin';
            admin.status = 'approved';
            await admin.save();
            console.log('Admin permissions updated 👑');
        }

        // 2. Laundry Shop Retailers
        const HOURLY_DELIVERY_SLOTS = [
            '7-8 AM', '8-9 AM', '9-10 AM', '10-11 AM', '11 AM-12 PM', 
            '12-1 PM', '1-2 PM', '2-3 PM', '3-4 PM', '4-5 PM', 
            '5-6 PM', '6-7 PM', '7-8 PM', '8-9 PM', '9-10 PM'
        ];
        const retailersData = [
            {
                name: 'Pristine Wash',
                email: 'pristine@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500001',
                shopName: 'Pristine Wash & Fold',
                isFeatured: true,
                rating: 4.7,
                isShopActive: true,
                businessDetails: {
                    businessName: 'Pristine Laundry Services',
                    businessType: 'Laundry Shop',
                    storeDisplayName: 'Pristine Wash & Fold',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '12, MG Road',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226001',
                        coordinates: { lat: 26.8467, lng: 80.9462 },
                    },
                    legal: { gst: '09AAAAA0001A1Z5' },
                },
                processingCapacityKgPerDay: 80,
                machineCount: 4,
                acceptedServiceTypes: ['Wash & Fold', 'Iron Only', 'Express Wash'],
            },
            {
                name: 'FreshPress Studio',
                email: 'freshpress@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500002',
                shopName: 'FreshPress Dry Cleaning Studio',
                isFeatured: false,
                rating: 4.5,
                isShopActive: true,
                businessDetails: {
                    businessName: 'FreshPress Pvt Ltd',
                    businessType: 'Dry Cleaning Studio',
                    storeDisplayName: 'FreshPress Studio',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '45, Hazratganj',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226001',
                        coordinates: { lat: 26.8553, lng: 80.9394 },
                    },
                    legal: { gst: '09BBBBB0002B1Z6' },
                },
                processingCapacityKgPerDay: 50,
                machineCount: 2,
                acceptedServiceTypes: ['Dry Clean', 'Iron Only'],
            },
            {
                name: 'GreenClean Express',
                email: 'greenclean@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500003',
                shopName: 'GreenClean Express Laundry',
                isFeatured: true,
                rating: 4.8,
                isShopActive: true,
                businessDetails: {
                    businessName: 'GreenClean Solutions',
                    businessType: 'Express Laundry',
                    storeDisplayName: 'GreenClean Express',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '8, Gomti Nagar',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226010',
                        coordinates: { lat: 26.8574, lng: 81.0028 },
                    },
                    legal: { gst: '09CCCCC0003C1Z7' },
                },
                processingCapacityKgPerDay: 120,
                machineCount: 6,
                acceptedServiceTypes: ['Wash & Fold', 'Dry Clean', 'Iron Only', 'Express Wash'],
            },
            {
                name: 'SteamCraft Laundry',
                email: 'steamcraft@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500004',
                shopName: 'SteamCraft Premium Laundry',
                isFeatured: true,
                rating: 4.6,
                isShopActive: true,
                businessDetails: {
                    businessName: 'SteamCraft Pvt Ltd',
                    businessType: 'Premium Laundry',
                    storeDisplayName: 'SteamCraft Premium Laundry',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '21, Aliganj',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226024',
                        coordinates: { lat: 26.8798, lng: 80.9631 },
                    },
                    legal: { gst: '09DDDDD0004D1Z8' },
                },
                processingCapacityKgPerDay: 90,
                machineCount: 5,
                acceptedServiceTypes: ['Wash & Fold', 'Dry Clean', 'Iron Only', 'Express Wash', 'Premium Care'],
            },
            {
                name: 'QuickFold Hub',
                email: 'quickfold@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500005',
                shopName: 'QuickFold Hub',
                isFeatured: false,
                rating: 4.3,
                isShopActive: true,
                businessDetails: {
                    businessName: 'QuickFold Services',
                    businessType: 'Budget Laundry',
                    storeDisplayName: 'QuickFold Hub',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '5, Indira Nagar',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226016',
                        coordinates: { lat: 26.8738, lng: 80.9987 },
                    },
                    legal: { gst: '09EEEEE0005E1Z9' },
                },
                processingCapacityKgPerDay: 60,
                machineCount: 3,
                acceptedServiceTypes: ['Wash & Fold', 'Iron Only'],
            },
            {
                name: 'Royal Dryclean',
                email: 'royal@greenwashco.in',
                password: vendorPassword,
                role: 'retailer',
                status: 'approved',
                phone: '9876500006',
                shopName: 'Royal Dryclean & Alterations',
                isFeatured: true,
                rating: 4.9,
                isShopActive: true,
                businessDetails: {
                    businessName: 'Royal Garment Care',
                    businessType: 'Dry Cleaning & Alterations',
                    storeDisplayName: 'Royal Dryclean & Alterations',
                    deliverySlots: HOURLY_DELIVERY_SLOTS,
                    location: {
                        address: '33, Vikas Nagar',
                        city: 'Lucknow',
                        state: 'Uttar Pradesh',
                        pincode: '226022',
                        coordinates: { lat: 26.8322, lng: 80.9710 },
                    },
                    legal: { gst: '09FFFFF0006F1Z0' },
                },
                processingCapacityKgPerDay: 40,
                machineCount: 2,
                acceptedServiceTypes: ['Dry Clean', 'Premium Care'],
            },
        ];

        const retailers = [];
        for (const r of retailersData) {
            let retailer = await User.findOne({ email: r.email });
            if (!retailer) {
                retailer = await User.create(r);
                console.log(`Laundry Shop "${r.shopName}" created 🧺`);
            } else {
                console.log(`Laundry Shop "${r.shopName}" already exists 🧺`);
            }
            retailers.push(retailer);
        }

        // 3. App Users (Customers)
        const appUsersData = [
            {
                fullName: 'Rohit Sharma',
                email: 'rohit@example.com',
                phoneNumber: '9000000001',
                password: hashedPassword,
                isVerified: true,
            },
            {
                fullName: 'Priya Patel',
                email: 'priya@example.com',
                phoneNumber: '9000000002',
                password: hashedPassword,
                isVerified: true,
            },
            {
                fullName: 'Amit Kumar',
                email: 'amit@example.com',
                phoneNumber: '9000000003',
                password: hashedPassword,
                isVerified: true,
            },
        ];

        for (const u of appUsersData) {
            const exists = await AppUser.findOne({
                $or: [{ email: u.email }, { phoneNumber: u.phoneNumber }],
            });
            if (!exists) {
                await AppUser.create(u);
                console.log(`Customer "${u.fullName}" created 👤`);
            } else {
                console.log(`Customer "${u.fullName}" already exists 👤`);
            }
        }

        // 4. Laundry Service Categories
        const categoriesData = [
            { name: 'Wash & Fold', icon: 'local_laundry_service' },
            { name: 'Dry Cleaning', icon: 'dry_cleaning' },
            { name: 'Ironing', icon: 'iron' },
            { name: 'Express Wash', icon: 'bolt' },
            { name: 'Premium Care', icon: 'star' },
        ];

        const categories = [];
        for (const c of categoriesData) {
            let category = await Category.findOne({ name: c.name });
            if (!category) {
                category = await Category.create(c);
                console.log(`Category "${c.name}" created 📂`);
            } else {
                console.log(`Category "${c.name}" already exists 📂`);
            }
            categories.push(category);
        }

        // 4.5. Products/Services for Laundry Shops
        // Clear existing products
        await Product.deleteMany({});
        console.log('Cleared existing laundry products/services 🧹');

        // Find Category documents
        const washFoldCat = await Category.findOne({ name: 'Wash & Fold' });
        const dryCleanCat = await Category.findOne({ name: 'Dry Cleaning' });
        const ironCat = await Category.findOne({ name: 'Ironing' });
        const expressCat = await Category.findOne({ name: 'Express Wash' });
        const premiumCat = await Category.findOne({ name: 'Premium Care' });

        for (const ret of retailers) {
            const accepted = ret.acceptedServiceTypes || [];
            
            // Wash & Fold products
            if (accepted.includes('Wash & Fold')) {
                await Product.create({
                    name: 'Wash & Fold (per kg)',
                    description: 'Everyday clothes washed, dried, and folded.',
                    price: 69,
                    category: washFoldCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
                await Product.create({
                    name: 'Wash & Iron (per kg)',
                    description: 'Everyday clothes washed, dried, and crisp ironed.',
                    price: 99,
                    category: washFoldCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
            }

            // Dry Cleaning products
            if (accepted.includes('Dry Clean') || accepted.includes('Dry Cleaning')) {
                await Product.create({
                    name: 'Shirt Dry Cleaning',
                    description: 'Professional dry cleaning and pressing for shirts.',
                    price: 99,
                    category: dryCleanCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
                await Product.create({
                    name: 'Suit Dry Cleaning',
                    description: 'Dry cleaning for a two-piece suit (jacket + trousers).',
                    price: 299,
                    category: dryCleanCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
                await Product.create({
                    name: 'Jeans Dry Cleaning',
                    description: 'Gentle dry cleaning for denim wear.',
                    price: 119,
                    category: dryCleanCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
            }

            // Ironing products
            if (accepted.includes('Iron Only') || accepted.includes('Ironing')) {
                await Product.create({
                    name: 'Steam Ironing (per piece)',
                    description: 'Crisp steam press for shirts, trousers, or dresses.',
                    price: 15,
                    category: ironCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
            }

            // Express products
            if (accepted.includes('Express Wash')) {
                await Product.create({
                    name: 'Express Wash & Fold (under 12h)',
                    description: 'Superfast wash and fold turnaround for urgent items.',
                    price: 129,
                    category: expressCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
            }

            // Premium products
            if (accepted.includes('Premium Care')) {
                await Product.create({
                    name: 'Silk Saree Dry Clean',
                    description: 'Specialized delicate dry cleaning and pressing for pure silk sarees.',
                    price: 249,
                    category: premiumCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
                await Product.create({
                    name: 'Premium Designer Outfit Care',
                    description: 'Meticulous dry cleaning for heavily embroidered or designer wear.',
                    price: 499,
                    category: premiumCat._id,
                    stock: 999,
                    retailer: ret._id,
                    status: 'Published',
                });
            }
            
            // Per-garment pricing items (shown in Orders List)
            const garmentItems = [
                { name: 'T-Shirt', price: 40, desc: 'Regular cotton T-shirt wash & care' },
                { name: 'Shirt', price: 50, desc: 'Formal/casual shirt cleaning & pressing' },
                { name: 'Sleeveless Top', price: 45, desc: 'Sleeveless top wash & fold' },
                { name: 'Skirt', price: 60, desc: 'Skirt wash, dry and press' },
                { name: 'Polo Shirt', price: 50, desc: 'Polo shirt wash & fold' },
                { name: 'Suit (2-piece)', price: 150, desc: 'Full suit jacket + trouser care' },
                { name: 'Jeans', price: 60, desc: 'Denim jeans wash & dry' },
                { name: 'Salwar Kameez', price: 80, desc: 'Ethnic wear wash & press' },
                { name: 'Saree', price: 120, desc: 'Saree wash, press and fold' },
                { name: 'Jacket / Coat', price: 200, desc: 'Jacket or coat dry clean & press' },
            ];
            for (const item of garmentItems) {
                const existingGarment = await Product.findOne({ name: item.name, retailer: ret._id });
                if (!existingGarment) {
                    await Product.create({
                        name: item.name,
                        description: item.desc,
                        price: item.price,
                        category: washFoldCat._id,
                        stock: 999,
                        stockStatus: 'In Stock',
                        retailer: ret._id,
                        status: 'Published',
                    });
                }
            }

            console.log(`Seeded laundry products for shop "${ret.shopName}" 🧺`);
        }

        // 4.55. Service catalog for Laundry Shops (retailer-managed pricing)
        // Every shop gets the same 4 core services so "My Services" / manual orders
        // always have a complete, consistent catalog to work with.
        await Service.deleteMany({});
        console.log('Cleared existing Service catalog entries 🧹');

        const serviceTemplates = [
            {
                name: 'Wash & Fold', description: 'Everyday clothes washed, dried, and folded.',
                category: washFoldCat._id, serviceType: 'Wash & Fold',
                pricingType: 'WEIGHT', rate: 69,
                pricePerKg: 69, pricePerPiece: 40, estimatedHours: 24, expressAvailable: true, expressPrice: 129,
            },
            {
                name: 'Dry Clean', description: 'Professional dry cleaning and pressing.',
                category: dryCleanCat._id, serviceType: 'Dry Clean',
                pricingType: 'PIECE', rate: 99,
                pricePerKg: 0, pricePerPiece: 99, estimatedHours: 24, expressAvailable: false, expressPrice: 0,
            },
            {
                name: 'Iron Only', description: 'Crisp steam press for shirts, trousers, or dresses.',
                category: ironCat._id, serviceType: 'Iron Only',
                pricingType: 'PIECE', rate: 15,
                pricePerKg: 0, pricePerPiece: 15, estimatedHours: 12, expressAvailable: false, expressPrice: 0,
            },
            {
                name: 'Express Wash', description: 'Superfast wash and fold turnaround for urgent items.',
                category: expressCat._id, serviceType: 'Express Wash',
                pricingType: 'WEIGHT', rate: 129,
                pricePerKg: 129, pricePerPiece: 80, estimatedHours: 12, expressAvailable: false, expressPrice: 0,
            },
        ];

        for (const ret of retailers) {
            for (const tmpl of serviceTemplates) {
                await Service.create({
                    ...tmpl,
                    images: [],
                    retailer: ret._id,
                    status: 'Published',
                });
            }
            console.log(`Seeded service catalog for shop "${ret.shopName}" 🧼`);
        }

        // 4.6. PriceList Entries for Laundry Shops
        await PriceList.deleteMany({});
        console.log('Cleared existing PriceList entries 🧹');

        const garments = ['T-Shirt', 'Shirt', 'Sleeveless', 'Skirt', 'Polo', 'Suit', 'Jean'];
        const services = ['Wash & Fold', 'Dry Clean', 'Iron Only', 'Wash & Iron', 'Express'];

        const basePrices = {
            'T-Shirt': { 'Wash & Fold': 40, 'Dry Clean': 90, 'Iron Only': 15, 'Wash & Iron': 55, 'Express': 80 },
            'Shirt': { 'Wash & Fold': 50, 'Dry Clean': 99, 'Iron Only': 15, 'Wash & Iron': 65, 'Express': 90 },
            'Sleeveless': { 'Wash & Fold': 45, 'Dry Clean': 85, 'Iron Only': 12, 'Wash & Iron': 55, 'Express': 80 },
            'Skirt': { 'Wash & Fold': 60, 'Dry Clean': 110, 'Iron Only': 20, 'Wash & Iron': 75, 'Express': 100 },
            'Polo': { 'Wash & Fold': 50, 'Dry Clean': 95, 'Iron Only': 15, 'Wash & Iron': 65, 'Express': 90 },
            'Suit': { 'Wash & Fold': 150, 'Dry Clean': 299, 'Iron Only': 50, 'Wash & Iron': 199, 'Express': 250 },
            'Jean': { 'Wash & Fold': 60, 'Dry Clean': 119, 'Iron Only': 20, 'Wash & Iron': 80, 'Express': 110 }
        };

        for (const ret of retailers) {
            for (const garment of garments) {
                for (const service of services) {
                    const price = basePrices[garment][service] || 40;
                    await PriceList.create({
                        retailerId: ret._id,
                        garmentType: garment,
                        serviceType: service,
                        pricePerPiece: price,
                        expressPrice: Math.round(price * 1.5),
                        isActive: true
                    });
                }
            }
            console.log(`Seeded PriceList items for shop "${ret.shopName}" 🧺`);
        }

        // 5. Subscription Plans
        const plansData = [
            {
                name: 'Basic Laundry',
                description: 'Weekly pickup & delivery for everyday clothes',
                price: 0,
                billingCycle: 'Monthly',
                frequency: 'Weekly',
                serviceType: 'Wash & Fold',
                maxOrderQuantity: 4,
                features: ['Weekly Pickup', 'Standard 48hr Turnaround', 'Up to 5 kg/pickup'],
            },
            {
                name: 'Fresh Weekly',
                description: 'Weekly laundry with ironing included',
                price: 699,
                billingCycle: 'Monthly',
                frequency: 'Weekly',
                serviceType: 'Wash & Fold',
                maxOrderQuantity: 4,
                features: ['Weekly Pickup', 'Wash + Iron', 'Up to 8 kg/pickup', 'Priority Dispatch'],
                discountPercentage: 10,
                bulkOrdersAllowed: true,
            },
            {
                name: 'Dry Clean Pro',
                description: 'Bi-weekly dry cleaning for premium garments',
                price: 1299,
                billingCycle: 'Monthly',
                frequency: 'Bi-Weekly',
                serviceType: 'Dry Clean',
                maxOrderQuantity: 2,
                features: ['Bi-Weekly Pickup', 'Dry Clean + Press', 'Garment Bag Included', 'Express Option'],
                discountPercentage: 15,
                bulkOrdersAllowed: true,
            },
        ];

        for (const p of plansData) {
            const exists = await SubscriptionPlan.findOne({ name: p.name });
            if (!exists) {
                await SubscriptionPlan.create(p);
                console.log(`Subscription Plan "${p.name}" created 💎`);
            } else {
                console.log(`Subscription Plan "${p.name}" already exists 💎`);
            }
        }

        console.log('\n✅ GreenWashCo database seeded successfully! 🌿');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error seeding database:', error);
        process.exit(1);
    }
};

seedData();
