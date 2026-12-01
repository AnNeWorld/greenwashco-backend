import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken"
import User from "../models/User.js"
import { createNotification } from "../services/notificationService.js";
import AppUser from "../models/AppUser.js"

// Register
export const registerUser = async (req, res) => {
    try {
        const { name, email, phone, password } = req.body

        const existingUser = await (User.findOne({ email }) || User.findOne({ phone }))
        if (existingUser) return res.status(400).json({ message: "User already exists" })

        const hashedPassword = await bcrypt.hash(password, 12)

        const newUser = new User({
            name,
            email,
            phone,
            password: hashedPassword,
            savedPassword: password,
            status: "draft",
            role: "retailer"
        })

        await newUser.save()

        createNotification(newUser._id.toString(), {
            title: "Welcome to Difwa! 💧",
            message: "Your retailer account has been created. Please complete your onboarding to start selling.",
            type: "System"
        });

        const token = jwt.sign({ id: newUser._id, role: "retailer" }, process.env.JWT_SECRET, { expiresIn: "365d" })

        res.status(201).json({ token, user: { _id: newUser._id, name, email, status: newUser.status, role: "retailer", isShopActive: newUser.isShopActive } })
    } catch (error) {
        console.error(error)
        res.status(500).json({ message: error.message || "Something went wrong" })
    }
}

// Login
export const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body

        const user = await User.findOne({ email }).populate("roleId")
        if (!user) return res.status(404).json({ message: "User doesn't exist" })

        const isPasswordCorrect = await bcrypt.compare(password, user.password)
        if (!isPasswordCorrect) return res.status(400).json({ message: "Invalid credentials" })

        const { fcmToken } = req.body

        if (fcmToken) {
            user.fcmTokens = [...new Set([...(user.fcmTokens || []), fcmToken])]
            await user.save()
        }

        const token = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "365d" })

        res.status(200).json({
            token,
            user: {
                _id: user._id,
                name: user.name,
                email,
                phone: user.phone,
                whatsappNumber: user.whatsappNumber,
                status: user.status,
                role: user.role,
                isShopActive: user.isShopActive,
                roleId: user.roleId,
                isFirstLogin: user.isFirstLogin,
                businessDetails: user.businessDetails,
                permissions: user.permissions && user.permissions.length > 0 ? user.permissions : (user.roleId?.permissions || [])
            }
        })
    } catch (error) {
        console.error(error)
        res.status(500).json({ message: error.message || "Something went wrong" })
    }
}

// Onboarding
export const onboardUser = async (req, res) => {
    try {
        const { userId, alternateContact, whatsappNumber, businessDetails } = req.body

        const user = await User.findById(userId)
        if (!user) return res.status(404).json({ message: "User not found" })

        user.alternateContact = alternateContact
        user.whatsappNumber = whatsappNumber
        user.businessDetails = businessDetails
        console.log("1")
        user.status = "under_review"
        console.log("2")
        await user.save()
        console.log("3")

        res.status(200).json({ message: "Onboarding details submitted", status: user.status })
    } catch (error) {
        console.error("Onboarding error:", error)

        if (error.name === "ValidationError") {
            const fields = Object.keys(error.errors).join(", ")
            return res.status(400).json({
                message: `Validation failed for: ${fields}`,
                details: error.errors
            })
        }

        if (error.name === "CastError") {
            return res.status(400).json({
                message: `Invalid value for field: ${error.path}`
            })
        }

        res.status(500).json({ message: "Something went wrong Local test" })
    }
}

// Get Me (Current User)
export const getCurrentUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id).populate("roleId")
        if (!user) return res.status(404).json({ message: "User not found" })

        const userObj = user.toObject();
        userObj.permissions = user.permissions && user.permissions.length > 0 ? user.permissions : (user.roleId?.permissions || []);

        res.status(200).json({ success: true, data: userObj })
    } catch (error) {
        console.error(error)
        res.status(500).json({ message: "Something went wrong" })
    }
}

// Update Retailer Profile (Shop Settings)
export const updateRetailerProfile = async (req, res) => {
    try {
        const {
            businessDetails, whatsappNumber, name,
            processingCapacityKgPerDay, machineCount, acceptedServiceTypes,
            climateCharges, floorCharges
        } = req.body;
        const user = await User.findById(req.user.id);

        if (!user) return res.status(404).json({ message: "Retailer not found" });

        if (businessDetails) {
            const userObj = user.toObject();
            user.businessDetails = {
                ...userObj.businessDetails,
                ...businessDetails,
                location: {
                    ...(userObj.businessDetails?.location || {}),
                    ...(businessDetails.location || {})
                }
            };
            user.markModified("businessDetails");
        }

        if (whatsappNumber !== undefined) user.whatsappNumber = whatsappNumber;
        if (name !== undefined) user.name = name; // Also allow updating name
        if (processingCapacityKgPerDay !== undefined) user.processingCapacityKgPerDay = processingCapacityKgPerDay;
        if (machineCount !== undefined) user.machineCount = machineCount;
        if (acceptedServiceTypes !== undefined) user.acceptedServiceTypes = acceptedServiceTypes;
        if (climateCharges) {
            user.climateCharges = { ...(user.toObject().climateCharges || {}), ...climateCharges };
            user.markModified("climateCharges");
        }
        if (floorCharges) {
            user.floorCharges = { ...(user.toObject().floorCharges || {}), ...floorCharges };
            user.markModified("floorCharges");
        }
        if (req.body.fcmToken) user.fcmTokens = [...new Set([...(user.fcmTokens || []), req.body.fcmToken])];

        await user.save();
        res.status(200).json({ success: true, message: "Profile updated successfully", data: user });
    } catch (error) {
        console.error("Profile Update Error:", error);
        res.status(500).json({ message: error.message || "Something went wrong" });
    }
};

export const loginRegisterWithMobileNumber = async (req, res) => {
    try {
        const { phoneNumber } = req.body
        console.log(req.body, " this is my request body")

        if (!phoneNumber) {
            return res.status(400).json({
                message: "Phone number is required",
                success: false
            })
        }

        if (!/^[6-9]\d{9}$/.test(phoneNumber)) {
            return res.status(400).json({
                message: "Enter a valid 10 digit phone number",
                success: false,
            });
        }

        const existingUser = await AppUser.findOne({ phoneNumber })


        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        console.log(otp, " this is my otp")

        const otpExpiry = new Date(Date.now() + 5 * 60 * 1000);
        let user;

        if (existingUser) {
            // agar user already hai but verify nahi hua
            user = await AppUser.findByIdAndUpdate(
                existingUser._id,
                {
                    $set: {
                        otp,
                        otpExpiry,
                        isVerified: false,
                    },
                },
                { new: true }
            );
        }

        else {

            user = await AppUser.create({
                phoneNumber,
                otp,
                otpExpiry,
                isVerified: false,
            });
        }


        return res.status(200).json({
            message: "OTP sent successfully",
            success: true,
            data: { otp: otp },
        });

    } catch (error) {

        console.error(error);
        res.status(500).json({ message: error.message || "Something went wrong" });

    }
}


export const verifyOtp1 = async (req, res) => {
    try {
        const { phoneNumber, otp } = req.body;

        if (!phoneNumber || !otp) {
            return res.status(400).json({
                message: "Phone number and OTP are required",
                success: false,
            });
        }

        const phone10 = phoneNumber.startsWith('+91') ? phoneNumber.slice(3) : phoneNumber;

        let user = await AppUser.findOne({
            $or: [{ phoneNumber: phone10 }, { phoneNumber: `+91${phone10}` }]
        });
        let role = "customer";

        if (!user) {
            user = await User.findOne({
                $or: [{ phone: phone10 }, { phone: `+91${phone10}` }],
                role: "rider"
            });
            role = "rider";
        }

        if (!user) {
            return res.status(404).json({
                message: "User not found",
                success: false,
            });
        }

        const otpVal = role === "rider" ? user.businessDetails?.otp : user.otp;
        const expiryVal = role === "rider" ? user.businessDetails?.otpExpiry : user.otpExpiry;

        if (!otpVal) {
            return res.status(400).json({
                message: "No OTP found. Please request a new OTP",
                success: false,
            });
        }

        if (otpVal !== otp) {
            return res.status(400).json({
                message: "OTP not matched",
                success: false,
            });
        }

        if (new Date() > expiryVal) {
            return res.status(400).json({
                message: "OTP expired",
                success: false,
            });
        }

        if (role === "customer") {
            user.isVerified = true;
            user.otp = null;
            user.otpExpiry = null;
        } else {
            user.businessDetails.otp = null;
            user.businessDetails.otpExpiry = null;
        }

        await user.save();

        const token = jwt.sign({ id: user._id, role }, process.env.JWT_SECRET, { expiresIn: "365d" })

        return res.status(200).json({
            message: "OTP verified successfully",
            success: true,
            data: {
                ...user.toObject(),
                role: role
            },
            token
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({
            message: error.message || "Something went wrong",
            success: false,
        });
    }
};

export const verifyOtp = async (req, res) => {
    try {
        const { phoneNumber, otp } = req.body;

        if (!phoneNumber || !otp) {
            return res.status(400).json({
                message: "Phone number and OTP are required",
                success: false,
            });
        }

        const user = await AppUser.findOne({ phoneNumber });

        if (!user) {
            return res.status(404).json({
                message: "User not found",
                success: false,
            });
        }

        // Default OTP (Only for development)
        const defaultOtp = "202526";

        if (!user.otp && otp !== defaultOtp) {
            return res.status(400).json({
                message: "No OTP found. Please request a new OTP",
                success: false,
            });
        }

        // OTP Match Check
        if (user.otp !== otp && otp !== defaultOtp) {
            return res.status(400).json({
                message: "OTP not matched",
                success: false,
            });
        }

        // Expiry Check (Skip for default OTP)
        if (otp !== defaultOtp && new Date() > user.otpExpiry) {
            return res.status(400).json({
                message: "OTP expired",
                success: false,
            });
        }

        user.isVerified = true;
        user.otp = null;
        user.otpExpiry = null;

        await user.save();

        const token = jwt.sign(
            { id: user._id, role: "retailer" },
            process.env.JWT_SECRET,
            { expiresIn: "365d" }
        );

        return res.status(200).json({
            message: "OTP verified successfully",
            success: true,
            data: {
                ...user.toObject(),
                role: "retailer"
            },
            token,
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({
            message: error.message || "Something went wrong",
            success: false,
        });
    }
};



