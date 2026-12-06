import { Response } from "express";
import { AuthenticatedRequest } from "../../middlewares/authMiddleware";
import { PurchaseModel } from "../../models/purchaseModel";
import { cleanupUploads, saveWithListingImages, UnsupportedImageError } from "../../utils/imageUploader";

export const uploadPurchase = async (req: AuthenticatedRequest, res: Response) => {
  const { name, description, oldPrice, currentPrice, category } = req.body ?? {};
  const seller = req.userId;

  if (!name || !description || !oldPrice || !currentPrice || !category || !seller) {
    await cleanupUploads(req);
    return res.status(400).json({
      success: false,
      message: "All required fields must be provided",
    });
  }

  try {
    const purchase = new PurchaseModel({ name, description, oldPrice, currentPrice, category, seller });
    await purchase.validate();

    const savedPurchase = await saveWithListingImages(req, async (imageUrls) => {
      purchase.imageUrls = imageUrls;
      return purchase.save();
    });

    res.status(201).json({
      success: true,
      message: "Product uploaded successfully",
      data: savedPurchase,
    });
  } catch (error) {
    if (error instanceof UnsupportedImageError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error instanceof Error && error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Check the product fields and try again" });
    }
    console.error("Product upload failed:", error instanceof Error ? error.name : "Error");
    res.status(500).json({ success: false, message: "Failed to upload product" });
  } finally {
    await cleanupUploads(req);
  }
};
