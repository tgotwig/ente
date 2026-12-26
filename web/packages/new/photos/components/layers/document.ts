// A photo as a stack of pictures, like in Pixelmator or Photoshop.
//
// Positions and sizes are in pixels of the photo, whatever size it is shown in.
// A document is never changed, each change makes a new one: this gives undo for
// free, and unchanged parts are easy to find.
//
import { newID } from "ente-base/id";
import type { EditorAdjustments, EditorTransform } from "../ImageEditor.render";

export interface LayerDocument {
    width: number;
    height: number;
    // From the bottom to the top.
    layers: Layer[];
}

export interface Layer {
    id: string;
    name: string;
    picture: LayerPicture;
    // The center.
    x: number;
    y: number;
    // The size before the rotation.
    width: number;
    height: number;
    // Clockwise, in degrees.
    rotation: number;
    flipX: boolean;
    flipY: boolean;
    // In percent.
    opacity: number;
    blendMode: BlendMode;
    isVisible: boolean;
    // Stays where it is.
    isLocked: boolean;
    adjustments: EditorAdjustments;
    // What was erased and brought back, in this order.
    strokes: LayerStroke[];
}

export interface LayerPicture {
    image: HTMLImageElement;
    url: string;
    // JPEG and HEIC pictures cover all of their area.
    isOpaque: boolean;
    // It is the photo from before the first edit, which is kept anyway.
    isOriginal: boolean;
}

// A line painted into a layer. It is part of the picture: it moves, grows and
// turns with it. So everything is in parts of the size of the picture.
export interface LayerStroke {
    mode: "erase" | "restore";
    // The diameter of the brush, in parts of the width.
    size: number;
    // From 0 (hard edge) to 1 (soft edge).
    softness: number;
    // x and y in turns.
    points: number[];
}

// In the groups in which they are listed.
export const blendModeGroups = [
    ["normal"],
    ["darken", "multiply", "color_burn"],
    ["lighten", "screen", "color_dodge", "add"],
    ["overlay", "soft_light", "hard_light"],
    ["difference", "exclusion"],
    ["hue", "saturation", "color", "luminosity"],
] as const;

export type BlendMode = (typeof blendModeGroups)[number][number];

export const defaultAdjustments: EditorAdjustments = {
    preset: "None",
    brightness: 100,
    contrast: 100,
    saturation: 100,
    blur: 0,
    invert: false,
};

const createLayer = (
    picture: LayerPicture,
    name: string,
    place: Pick<Layer, "x" | "y" | "width" | "height">,
): Layer => ({
    id: newID("layer_"),
    name,
    picture,
    ...place,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 100,
    blendMode: "normal",
    isVisible: true,
    isLocked: false,
    adjustments: defaultAdjustments,
    strokes: [],
});

export const documentFromPhoto = (
    picture: LayerPicture,
    name: string,
): LayerDocument => {
    const { width, height } = picture.image;
    const place = { x: width / 2, y: height / 2, width, height };
    return {
        width,
        height,
        layers: [{ ...createLayer(picture, name, place), isLocked: true }],
    };
};

export const layerForPicture = (
    { width, height }: LayerDocument,
    picture: LayerPicture,
    name: string,
): Layer =>
    createLayer(picture, name, {
        x: width / 2,
        y: height / 2,
        ...initialSize({ width, height }, picture.image),
    });

interface Size {
    width: number;
    height: number;
}

const initialSize = (document: Size, { width, height }: Size): Size => {
    const scaleX = document.width / width;
    const scaleY = document.height / height;

    // Another version of the same photo lies exactly on top of it, also if it is
    // a pixel smaller or has less details.
    const isSameShape = Math.abs(scaleX / scaleY - 1) < 0.01;
    if (isSameShape && Math.max(width, height) >= 500) {
        return { width: document.width, height: document.height };
    }

    const scale = Math.min(1, scaleX, scaleY);
    return { width: width * scale, height: height * scale };
};

// The document has more to it than a single photo.
export const hasLayers = ({ layers }: LayerDocument) =>
    layers.length > 1 || layers.some(({ strokes }) => strokes.length);

export const updateLayer = (
    document: LayerDocument,
    id: string,
    changes: Partial<Layer>,
): LayerDocument => {
    const keys = Object.keys(changes) as (keyof Layer)[];
    const layer = document.layers.find((layer) => layer.id == id);
    if (!layer || keys.every((key) => layer[key] === changes[key])) {
        return document;
    }
    return {
        ...document,
        layers: document.layers.map((other) =>
            other == layer ? { ...layer, ...changes } : other,
        ),
    };
};

// Add a layer above the one with the given ID, or on top of all.
export const insertLayer = (
    document: LayerDocument,
    layer: Layer,
    belowID?: string,
): LayerDocument => {
    const index = document.layers.findIndex(({ id }) => id == belowID);
    return {
        ...document,
        layers: document.layers.toSpliced(
            index == -1 ? document.layers.length : index + 1,
            0,
            layer,
        ),
    };
};

export const duplicateLayer = (layer: Layer, name: string): Layer => ({
    ...layer,
    id: newID("layer_"),
    name,
    isLocked: false,
});

export const removeLayer = (
    document: LayerDocument,
    id: string,
): LayerDocument => ({
    ...document,
    layers: document.layers.filter((layer) => layer.id != id),
});

// Move a layer to another place in the stack, where 0 is the bottom.
export const reorderLayer = (
    document: LayerDocument,
    id: string,
    index: number,
): LayerDocument => {
    const { layers } = document;
    const layer = layers.find((layer) => layer.id == id);
    const newIndex = Math.max(0, Math.min(layers.length - 1, index));
    if (!layer || layers[newIndex] == layer) return document;
    return {
        ...document,
        layers: layers
            .filter((other) => other != layer)
            .toSpliced(newIndex, 0, layer),
    };
};

// Crop, turn or flip the photo as a whole.
export const transformDocument = (
    document: LayerDocument,
    transform: EditorTransform,
): LayerDocument => {
    const { width, height } = document;

    const withLayers = (
        size: Size,
        change: (layer: Layer) => Partial<Layer>,
    ): LayerDocument => ({
        ...size,
        layers: document.layers.map((layer) => ({
            ...layer,
            ...change(layer),
        })),
    });

    // Whole pixels keep the picture sharp. The part outside is only hidden.
    const crop = (left: number, top: number, size: Size) => {
        const [x, y] = [Math.floor(left), Math.floor(top)];
        return withLayers(
            {
                width: Math.max(1, Math.floor(size.width)),
                height: Math.max(1, Math.floor(size.height)),
            },
            (layer) => ({ x: layer.x - x, y: layer.y - y }),
        );
    };

    switch (transform.type) {
        case "aspect-ratio": {
            const ratio = transform.width / transform.height;
            const size = {
                width: Math.min(width, height * ratio),
                height: Math.min(height, width / ratio),
            };
            return crop(
                (width - size.width) / 2,
                (height - size.height) / 2,
                size,
            );
        }
        case "crop": {
            const { left, top, right, bottom } = transform;
            return crop(left * width, top * height, {
                width: (right - left) * width,
                height: (bottom - top) * height,
            });
        }
        case "rotate":
            return withLayers(
                { width: height, height: width },
                transform.direction == "right"
                    ? ({ x, y, rotation }) => ({
                          x: height - y,
                          y: x,
                          rotation: normalizedRotation(rotation + 90),
                      })
                    : ({ x, y, rotation }) => ({
                          x: y,
                          y: width - x,
                          rotation: normalizedRotation(rotation - 90),
                      }),
            );
        case "flip":
            return withLayers(
                { width, height },
                transform.direction == "horizontal"
                    ? ({ x, rotation, flipX }) => ({
                          x: width - x,
                          rotation: normalizedRotation(-rotation),
                          flipX: !flipX,
                      })
                    : ({ y, rotation, flipY }) => ({
                          y: height - y,
                          rotation: normalizedRotation(-rotation),
                          flipY: !flipY,
                      }),
            );
    }
};

// The same angle between -180 (not included) and 180 degrees.
export const normalizedRotation = (degrees: number) => {
    const rotation = ((degrees % 360) + 360) % 360;
    return rotation > 180 ? rotation - 360 : rotation;
};
