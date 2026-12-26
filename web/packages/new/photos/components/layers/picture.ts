import { renderableImageBlob } from "ente-gallery/services/convert";
import type { EnteFile } from "ente-media/file";
import { editablePicture } from "../ImageEditor.original";
import type { LayerPicture } from "./document";

const loadPicture = async (
    url: string,
    { isOpaque, isOriginal }: Pick<LayerPicture, "isOpaque" | "isOriginal">,
): Promise<LayerPicture> => {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.width || !image.height) throw new Error("Empty picture");
    return { image, url, isOpaque, isOriginal };
};

const createdURLs = new Set<string>();

// These pictures take memory until they are released.
export const pictureFromBlob = async (blob: Blob): Promise<LayerPicture> => {
    const url = URL.createObjectURL(blob);
    createdURLs.add(url);
    return loadPicture(url, {
        isOpaque: isOpaqueType(blob.type),
        isOriginal: false,
    });
};

export const releasePictures = () => {
    for (const url of createdURLs) URL.revokeObjectURL(url);
    createdURLs.clear();
};

export const pictureFromFile = async (file: File) =>
    pictureFromBlob(await renderableImageBlob(file, file.name));

export const pictureFromPhoto = async (file: EnteFile, isOriginal = false) => {
    const { url, mimeType } = await editablePicture(file);
    return loadPicture(url, { isOpaque: isOpaqueType(mimeType), isOriginal });
};

const isOpaqueType = (mimeType: string | undefined) =>
    mimeType == "image/jpeg" || mimeType == "image/heic";
