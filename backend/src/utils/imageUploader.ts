import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import mongoose from "mongoose";
import s3 from "./s3";

const imageTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["image/avif", "avif"],
]);

export class UnsupportedImageError extends Error {}

function bucket() {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== 1) {
    throw new Error("Image database is unavailable");
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: "listingImages" });
}

async function storeImage(file: Express.Multer.File, origin: string) {
  const extension = imageTypes.get(file.mimetype);
  if (!extension) {
    throw new UnsupportedImageError("Use JPG, PNG, WebP, GIF, or AVIF images.");
  }

  const bucketName = process.env.S3_BUCKET_NAME;
  const region = process.env.AWS_REGION;
  if (bucketName && region && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    const key = `img/${randomUUID()}.${extension}`;
    await s3.send(new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: createReadStream(file.path),
      ContentLength: file.size,
      ContentType: file.mimetype,
      ACL: "public-read",
    }));
    return {
      url: `https://${bucketName}.s3.${region}.amazonaws.com/${key}`,
      remove: () => s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key })),
    };
  }

  const storage = bucket();
  const upload = storage.openUploadStream(`image.${extension}`, {
    metadata: { contentType: file.mimetype },
  });
  try {
    await pipeline(createReadStream(file.path), upload);
  } catch (error) {
    await storage.delete(upload.id).catch(() => {});
    throw error;
  }
  return {
    url: new URL(`/api/v1/listing-images/${upload.id}`, origin).href,
    remove: () => storage.delete(upload.id),
  };
}

export async function saveWithListingImages<T>(
  req: Request,
  save: (imageUrls: string[]) => Promise<T>,
) {
  const files = (req.files ?? []) as Express.Multer.File[];
  const origin = process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get("host")}`;
  const images: Awaited<ReturnType<typeof storeImage>>[] = [];
  try {
    for (const file of files) {
      images.push(await storeImage(file, origin));
    }
    return await save(images.map((image) => image.url));
  } catch (error) {
    await Promise.allSettled(images.map((image) => image.remove()));
    throw error;
  }
}

export async function cleanupUploads(req: Request) {
  const files = (req.files ?? []) as Express.Multer.File[];
  await Promise.allSettled(files.map((file) => unlink(file.path)));
}

export async function serveListingImage(req: Request, res: Response) {
  const { id } = req.params;
  if (typeof id !== "string" || !mongoose.mongo.ObjectId.isValid(id)) {
    return res.sendStatus(404);
  }

  const storage = bucket();
  const objectId = new mongoose.mongo.ObjectId(id);
  const file = await storage.find({ _id: objectId }).next();
  const contentType = file?.metadata?.contentType;
  if (!file || typeof contentType !== "string" || !imageTypes.has(contentType)) {
    return res.sendStatus(404);
  }

  res.set({
    "Content-Type": contentType,
    "Content-Length": String(file.length),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=3600",
  });
  await pipeline(storage.openDownloadStream(objectId), res);
}
