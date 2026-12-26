import type { Layer, LayerDocument } from "./document";

export interface Point {
    x: number;
    y: number;
}

export interface Area {
    left: number;
    top: number;
    width: number;
    height: number;
}

// The cosine and sine of an angle in degrees. Quarter turns are exact, so that
// they keep the pixels as they are.
export const cosAndSin = (degrees: number): [cos: number, sin: number] => {
    if (degrees % 90 == 0) {
        switch (((degrees % 360) + 360) % 360) {
            case 0:
                return [1, 0];
            case 90:
                return [0, 1];
            case 180:
                return [-1, 0];
            default:
                return [0, -1];
        }
    }
    const angle = (degrees * Math.PI) / 180;
    return [Math.cos(angle), Math.sin(angle)];
};

export const rotatePoint = ({ x, y }: Point, degrees: number): Point => {
    const [cos, sin] = cosAndSin(degrees);
    return { x: x * cos - y * sin, y: x * sin + y * cos };
};

// Where the handles of a frame are: at its corners and in the middle of its edges.
export const frameHandles: Point[] = [
    { x: -1, y: -1 },
    { x: 0, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: 0 },
];

// A point of the frame of a layer: -1 is the left or upper edge, 0 the middle
// and 1 the right or lower edge.
export const framePoint = (layer: Layer, { x, y }: Point): Point => {
    const offset = rotatePoint(
        { x: (x * layer.width) / 2, y: (y * layer.height) / 2 },
        layer.rotation,
    );
    return { x: layer.x + offset.x, y: layer.y + offset.y };
};

// Where a point of the document is in the picture of a layer, which goes from 0
// to 1 in both directions.
export const pointInPicture = (layer: Layer, { x, y }: Point): Point => {
    const offset = rotatePoint(
        { x: x - layer.x, y: y - layer.y },
        -layer.rotation,
    );
    return {
        x: 0.5 + (offset.x / layer.width) * (layer.flipX ? -1 : 1),
        y: 0.5 + (offset.y / layer.height) * (layer.flipY ? -1 : 1),
    };
};

export const isInLayer = (layer: Layer, point: Point) => {
    const { x, y } = pointInPicture(layer, point);
    return x >= 0 && x <= 1 && y >= 0 && y <= 1;
};

// The smallest upright box around a layer.
export const layerBounds = ({ x, y, width, height, rotation }: Layer): Area => {
    const [cos, sin] = cosAndSin(rotation).map(Math.abs) as [number, number];
    const bounds = {
        width: width * cos + height * sin,
        height: width * sin + height * cos,
    };
    return {
        left: x - bounds.width / 2,
        top: y - bounds.height / 2,
        ...bounds,
    };
};

export const setLayerPosition = (
    layer: Layer,
    { left, top }: { left?: number; top?: number },
): Partial<Layer> => {
    const bounds = layerBounds(layer);
    return {
        x: layer.x + (left ?? bounds.left) - bounds.left,
        y: layer.y + (top ?? bounds.top) - bounds.top,
    };
};

// Drag a handle of the frame to a point. The opposite side stays in place.
export const resizeLayer = (
    layer: Layer,
    handle: Point,
    point: Point,
    keepProportions: boolean,
): Partial<Layer> => {
    const anchor = framePoint(layer, { x: -handle.x, y: -handle.y });
    const offset = rotatePoint(
        { x: point.x - anchor.x, y: point.y - anchor.y },
        -layer.rotation,
    );
    let width = handle.x ? Math.max(1, offset.x * handle.x) : layer.width;
    let height = handle.y ? Math.max(1, offset.y * handle.y) : layer.height;
    if (keepProportions && handle.x && handle.y) {
        const scale = Math.max(width / layer.width, height / layer.height);
        width = layer.width * scale;
        height = layer.height * scale;
    }
    const center = rotatePoint(
        { x: (handle.x * width) / 2, y: (handle.y * height) / 2 },
        layer.rotation,
    );
    return { width, height, x: anchor.x + center.x, y: anchor.y + center.y };
};

export type LayerEdge =
    "left" | "center" | "right" | "top" | "middle" | "bottom";

export const alignLayer = (
    { width, height }: LayerDocument,
    layer: Layer,
    edge: LayerEdge,
): Partial<Layer> => {
    const bounds = layerBounds(layer);
    switch (edge) {
        case "left":
            return { x: bounds.width / 2 };
        case "center":
            return { x: width / 2 };
        case "right":
            return { x: width - bounds.width / 2 };
        case "top":
            return { y: bounds.height / 2 };
        case "middle":
            return { y: height / 2 };
        case "bottom":
            return { y: height - bounds.height / 2 };
    }
};

// Lines of the document that a layer sticks to while it is moved.
export interface Guides {
    x?: number;
    y?: number;
}

// Let the edges and the center of a layer stick to those of the document.
export const snapLayer = (
    document: LayerDocument,
    layer: Layer,
    distance: number,
): { x: number; y: number; guides: Guides } => {
    const { left, top, width, height } = layerBounds(layer);
    const x = snapAxis(left, width, document.width, distance);
    const y = snapAxis(top, height, document.height, distance);
    return {
        x: layer.x + (x?.offset ?? 0),
        y: layer.y + (y?.offset ?? 0),
        guides: { x: x?.guide, y: y?.guide },
    };
};

const snapAxis = (
    start: number,
    size: number,
    documentSize: number,
    distance: number,
) =>
    [0.5, 0, 1]
        .map((part) => {
            const guide = part * documentSize;
            return { guide, offset: guide - (start + part * size) };
        })
        .filter(({ offset }) => Math.abs(offset) <= distance)
        .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset))[0];
