import { Response } from "express";
import { AuthenticatedRequest } from "../../middlewares/authMiddleware";
import { foundModel } from "../../models/foundModel";
import { cleanupUploads, saveWithListingImages, UnsupportedImageError } from "../../utils/imageUploader";

const uploadFound = async (req: AuthenticatedRequest, res: Response) => {
  const { name, description, category } = req.body ?? {};
  const finder = req.userId;
  if (!name || !description || !category || !finder) {
    await cleanupUploads(req);
    return res.status(400).json({
      success: false,
      message: "All required fields must be provided",
    });
  }

  try {
    const found = new foundModel({ name, description, category, finder });
    await found.validate();

    const savedFound = await saveWithListingImages(req, async (imageUrls) => {
      found.imageUrls = imageUrls;
      return found.save();
    });

    res.status(201).json({
      success: true,
      message: "Found item uploaded successfully",
      data: savedFound,
    });
  } catch (error) {
    if (error instanceof UnsupportedImageError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error instanceof Error && error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Check the found item fields and try again" });
    }
    console.error("Found item upload failed:", error instanceof Error ? error.name : "Error");
    res.status(500).json({ success: false, message: "Failed to upload found item" });
  } finally {
    await cleanupUploads(req);
  }
};

export default uploadFound;
