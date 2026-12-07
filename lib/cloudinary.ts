import { v2 as cloudinary } from "cloudinary"

let configured = false

export function getCloudinary() {
  if (!configured) {
    const cloud = process.env.CLOUDINARY_CLOUD_NAME
    const key = process.env.CLOUDINARY_API_KEY
    const secret = process.env.CLOUDINARY_API_SECRET
    if (!cloud || !key || !secret) {
      throw new Error(
        "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET env vars.",
      )
    }
    cloudinary.config({
      cloud_name: cloud,
      api_key: key,
      api_secret: secret,
      secure: true,
    })
    configured = true
  }
  return cloudinary
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET,
  )
}

export type UploadImageOptions = {
  /**
   * Contributor uploads pass true: Cloudinary then strips EXIF (including GPS
   * location) instead of keeping it. Existing callers keep the old behaviour.
   */
  stripMetadata?: boolean
}

export type UploadedImage = {
  url: string
  publicId: string
  width: number
  height: number
  bytes: number
  format: string
}

export async function uploadImageBuffer(
  buffer: Buffer,
  folder = "otakunaija",
  options: UploadImageOptions = {},
): Promise<UploadedImage> {
  const cl = getCloudinary()
  return new Promise<UploadedImage>((resolve, reject) => {
    const stream = cl.uploader.upload_stream(
      {
        folder,
        resource_type: "image",
        overwrite: false,
        quality: "auto",
        fetch_format: "auto",
        ...(options.stripMetadata ? { image_metadata: false } : {}),
      },
      (error, result) => {
        if (error) return reject(error)
        if (!result?.secure_url || !result.public_id) return reject(new Error("Cloudinary upload returned incomplete metadata"))
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: Number(result.width ?? 0),
          height: Number(result.height ?? 0),
          bytes: Number(result.bytes ?? buffer.length),
          format: String(result.format ?? ""),
        })
      },
    )
    stream.end(buffer)
  })
}
