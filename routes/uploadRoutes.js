import express from "express";
import { upload, squareUpload } from "../middleware/s3Upload.js";
import { uploadFile } from "../controllers/uploadController.js";

const router = express.Router();

const handleUploadError = (err, req, res, next) => {
    if (err) {
        return res.status(400).json({
            success: false,
            message: err.code === 'LIMIT_UNEXPECTED_FILE' 
                ? `Invalid field name. Please use 'file' as the form field name.`
                : err.message
        });
    }
    next();
};

router.post("/", upload.single("file"), handleUploadError, uploadFile);
router.post("/image", squareUpload.single("file"), handleUploadError, uploadFile);

export default router;
