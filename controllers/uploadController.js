export const uploadFile = (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: "No file uploaded" });
        }
        res.status(200).json({
            // Cloudinary storage sets req.file.path (S3 used req.file.location).
            url: req.file.path || req.file.location,
            filename: req.file.originalname,
        });
    } catch (error) {
        console.error("Upload error:", error);
        res.status(500).json({ message: error.message });
    }
};
