import multer from "multer";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import cloudinary from "../config/cloudinary.js";

// General uploads — stored under greenwashco/ folder in Cloudinary
const storage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: "greenwashco",
        allowed_formats: ["jpg", "png", "jpeg", "webp", "pdf"],
        resource_type: "auto",
    },
});

// Square service/garment images
const squareStorage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: "greenwashco/services",
        allowed_formats: ["jpg", "png", "jpeg", "webp"],
        transformation: [
            { width: 1024, height: 1024, crop: "fill", gravity: "center" }
        ]
    }
});

// Garment arrival photos (damage record on pickup)
const garmentStorage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: "greenwashco/garments",
        allowed_formats: ["jpg", "png", "jpeg", "webp"],
        transformation: [
            { width: 800, height: 800, crop: "fill", gravity: "center" }
        ]
    }
});

export const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }
});

export const squareUpload = multer({
    storage: squareStorage,
    limits: { fileSize: 5 * 1024 * 1024 }
});

export const garmentUpload = multer({
    storage: garmentStorage,
    limits: { fileSize: 5 * 1024 * 1024 }
});

export default upload;