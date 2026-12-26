// The crop of a photo. It only hides the parts around the document, they are
// still there. So it can be changed as often as needed.
import { cropDocument, type LayerDocument } from "./document";
import { layerBounds, type Area, type Point } from "./geometry";

// The document together with the parts of the photo that were cut off.
export const uncroppedArea = ({
    width,
    height,
    layers,
}: LayerDocument): Area => {
    const photo =
        layers.find(({ picture }) => picture.isOriginal) ?? layers[0]!;
    const bounds = layerBounds(photo);
    // Only whole pixels, and none that the photo covers only partly.
    const left = Math.min(0, Math.ceil(bounds.left));
    const top = Math.min(0, Math.ceil(bounds.top));
    const right = Math.max(width, Math.floor(bounds.left + bounds.width));
    const bottom = Math.max(height, Math.floor(bounds.top + bounds.height));
    return { left, top, width: right - left, height: bottom - top };
};

// The same document if nothing was cut off.
export const uncroppedDocument = (document: LayerDocument) =>
    cropDocument(document, uncroppedArea(document));

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));

export const moveCrop = (crop: Area, { x, y }: Point, limits: Area): Area => ({
    ...crop,
    left: clamp(
        Math.round(crop.left + x),
        limits.left,
        limits.left + limits.width - crop.width,
    ),
    top: clamp(
        Math.round(crop.top + y),
        limits.top,
        limits.top + limits.height - crop.height,
    ),
});

// Drag a handle of the crop by a distance. The opposite side stays in place.
export const resizeCrop = (
    crop: Area,
    handle: Point,
    { x, y }: Point,
    limits: Area,
    { minSize, keepProportions }: { minSize: number; keepProportions: boolean },
): Area => {
    const maxWidth =
        handle.x < 0
            ? crop.left + crop.width - limits.left
            : limits.left + limits.width - crop.left;
    const maxHeight =
        handle.y < 0
            ? crop.top + crop.height - limits.top
            : limits.top + limits.height - crop.top;

    let width = clamp(
        crop.width + handle.x * x,
        Math.min(minSize, crop.width),
        maxWidth,
    );
    let height = clamp(
        crop.height + handle.y * y,
        Math.min(minSize, crop.height),
        maxHeight,
    );
    if (keepProportions && handle.x && handle.y) {
        const scale = Math.min(
            Math.max(width / crop.width, height / crop.height),
            maxWidth / crop.width,
            maxHeight / crop.height,
        );
        width = crop.width * scale;
        height = crop.height * scale;
    }
    width = Math.round(width);
    height = Math.round(height);

    return {
        left: handle.x < 0 ? crop.left + crop.width - width : crop.left,
        top: handle.y < 0 ? crop.top + crop.height - height : crop.top,
        width,
        height,
    };
};
