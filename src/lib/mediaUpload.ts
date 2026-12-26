import { supabase } from "@/integrations/supabase/client";
import { prepareImageForUpload } from "@/lib/imagePrep";

export type MediaFolder = "card-images" | "prize-images" | "break-images";

/**
 * Prepares (resize max 1000px + WebP with JPEG fallback) and uploads an image
 * via the admin-only `upload-media` Edge Function, which signs the upload to
 * Cloudinary server-side and returns an auto-optimized HTTPS delivery URL.
 */
export async function uploadImageToCloudinary(
  rawFile: File,
  folder: MediaFolder = "card-images"
): Promise<string> {
  const prepared = await prepareImageForUpload(rawFile);

  const form = new FormData();
  form.append("file", prepared);
  form.append("folder", folder);

  const { data, error } = await supabase.functions.invoke("upload-media", {
    body: form,
  });

  if (error) {
    throw new Error(error.message || "Image upload failed");
  }

  const payload = data as { publicUrl?: string; error?: string } | null;
  if (!payload?.publicUrl) {
    throw new Error(payload?.error || "Image upload failed");
  }
  return payload.publicUrl;
}
