import { editorPreviewSize, renderEditorCanvas } from "../ImageEditor.render";
import type {
    BlendMode,
    Layer,
    LayerDocument,
    LayerPicture,
    LayerStroke,
} from "./document";
import { cosAndSin } from "./geometry";

interface RenderOptions {
    // The color where no layer is. Without it these parts are transparent.
    background: string | undefined;
    isCurrent: () => boolean;
}

interface Size {
    width: number;
    height: number;
}

type LayerContent = Pick<Layer, "picture" | "adjustments" | "strokes">;

const compositeOperations: Record<BlendMode, GlobalCompositeOperation> = {
    normal: "source-over",
    darken: "darken",
    multiply: "multiply",
    color_burn: "color-burn",
    lighten: "lighten",
    screen: "screen",
    color_dodge: "color-dodge",
    add: "lighter",
    overlay: "overlay",
    soft_light: "soft-light",
    hard_light: "hard-light",
    difference: "difference",
    exclusion: "exclusion",
    hue: "hue",
    saturation: "saturation",
    color: "color",
    luminosity: "luminosity",
};

const createCanvas = ({ width, height }: Size = { width: 1, height: 1 }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

// This also clears the canvas.
const setCanvasSize = (canvas: HTMLCanvasElement, { width, height }: Size) => {
    canvas.width = width;
    canvas.height = height;
};

const isDrawn = ({ isVisible, opacity }: Layer) => isVisible && opacity > 0;

// Draws documents for the screen. It keeps the pictures of the layers with all
// their adjustments, so that moving a layer is fast.
export class LayerPreviewRenderer {
    private cachedPictures = new Map<string, CachedPicture>();

    async render(
        canvas: HTMLCanvasElement,
        document: LayerDocument,
        { background, isCurrent }: RenderOptions,
    ) {
        const size = editorPreviewSize(document.width, document.height);
        const scale = size.width / document.width;
        const drawings: [Layer, HTMLCanvasElement][] = [];
        for (const layer of document.layers.filter(isDrawn)) {
            let cached = this.cachedPictures.get(layer.id);
            if (!cached) {
                cached = new CachedPicture();
                this.cachedPictures.set(layer.id, cached);
            }
            drawings.push([
                layer,
                await cached.update(layer, scale, isCurrent),
            ]);
        }
        assertCurrent(isCurrent);

        // All in one go from here, or the screen would show unfinished states.
        setCanvasSize(canvas, size);
        const context = canvas.getContext("2d")!;
        for (const [layer, picture] of drawings) {
            drawLayer(context, document, layer, picture);
        }
        drawBackground(context, background);

        const ids = new Set(document.layers.map(({ id }) => id));
        for (const id of this.cachedPictures.keys()) {
            if (!ids.has(id)) this.cachedPictures.delete(id);
        }
    }

    clear() {
        this.cachedPictures.clear();
    }
}

class CachedPicture {
    private adjusted = createCanvas();
    private adjustedFrom?: Pick<Layer, "picture" | "adjustments">;
    private result = createCanvas();
    private resultStrokes?: LayerStroke[];
    private mask = new StrokeMask();

    async update(layer: Layer, scale: number, isCurrent: () => boolean) {
        const { picture, adjustments, strokes } = layer;
        const size = neededPictureSize(layer, scale, 4_000_000);
        if (
            this.adjustedFrom?.picture != picture ||
            this.adjustedFrom.adjustments != adjustments ||
            this.adjusted.width != size.width ||
            this.adjusted.height != size.height
        ) {
            this.adjustedFrom = this.resultStrokes = undefined;
            setCanvasSize(this.adjusted, size);
            await drawAdjustedPicture(this.adjusted, layer, { isCurrent });
            this.adjustedFrom = { picture, adjustments };
        }
        if (!strokes.length) return this.adjusted;

        if (this.resultStrokes != strokes) {
            const mask = this.mask.update(strokes, size);
            setCanvasSize(this.result, size);
            const context = this.result.getContext("2d")!;
            context.drawImage(this.adjusted, 0, 0);
            applyMask(context, mask);
            this.resultStrokes = strokes;
        }
        return this.result;
    }
}

// Shows what is left of a layer. The last line is not mixed with the others yet,
// so that it can grow under the brush without drawing everything again.
class StrokeMask {
    private finished = createCanvas();
    private finishedStrokes: LayerStroke[] = [];
    private canvas = createCanvas();

    update(strokes: LayerStroke[], size: Size) {
        const finishedStrokes = strokes.slice(0, -1);
        if (
            this.finished.width != size.width ||
            this.finished.height != size.height ||
            this.finishedStrokes.some((s, i) => s != finishedStrokes[i])
        ) {
            fillCanvas(this.finished, size);
            this.finishedStrokes = [];
        }
        for (const s of finishedStrokes.slice(this.finishedStrokes.length)) {
            drawStroke(this.finished, s);
        }
        this.finishedStrokes = finishedStrokes;

        setCanvasSize(this.canvas, size);
        this.canvas.getContext("2d")!.drawImage(this.finished, 0, 0);
        const lastStroke = strokes.at(-1);
        if (lastStroke) drawStroke(this.canvas, lastStroke);
        return this.canvas;
    }
}

// Draw a document with all its details, to save it.
export const renderDocument = async (
    document: LayerDocument,
    { background, isCurrent }: RenderOptions,
) => {
    const canvas = createCanvas(document);
    const context = canvas.getContext("2d")!;
    for (const layer of document.layers.filter(isDrawn)) {
        // Big photos need a lot of memory, so only one layer at a time.
        const picture = createCanvas(neededPictureSize(layer, 1));
        try {
            await drawAdjustedPicture(picture, layer, {
                isCurrent,
                tiled: true,
            });
            eraseParts(picture, layer.strokes);
            assertCurrent(isCurrent);
            drawLayer(context, document, layer, picture);
        } finally {
            setCanvasSize(picture, { width: 1, height: 1 });
        }
    }
    drawBackground(context, background);
    return canvas;
};

const smallSize = 800;

export const smallCopy = (picture: HTMLCanvasElement) => {
    const { width, height } = picture;
    const scale = Math.min(1, smallSize / Math.max(width, height));
    const canvas = createCanvas({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    });
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    drawBackground(context, "#fff");
    return canvas;
};

// Draw only the picture of a layer, as wide or high as the given size.
export const renderLayerThumbnail = async (
    canvas: HTMLCanvasElement,
    size: number,
    layer: LayerContent,
    isCurrent: () => boolean,
) => {
    const { width, height } = layer.picture.image;
    const scale = size / Math.max(width, height);
    const picture = createCanvas({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    });
    await drawAdjustedPicture(picture, layer, { isCurrent });
    eraseParts(picture, layer.strokes);
    assertCurrent(isCurrent);

    setCanvasSize(canvas, picture);
    canvas.getContext("2d")!.drawImage(picture, 0, 0);
};

const assertCurrent = (isCurrent: () => boolean) => {
    if (!isCurrent()) throw new DOMException("Render cancelled", "AbortError");
};

// The size in which the picture of a layer has enough details. It goes in steps
// of two, so that it stays the same most of the time while a layer is resized.
export const neededPictureSize = (
    { width, height, picture: { image } }: Layer,
    scale: number,
    maxPixels = Infinity,
): Size => {
    const neededScale =
        scale * Math.max(width / image.width, height / image.height);
    let step = 1;
    while (
        step / 2 >= neededScale ||
        image.width * image.height * step * step > maxPixels
    ) {
        step /= 2;
    }
    return {
        width: Math.max(1, Math.round(image.width * step)),
        height: Math.max(1, Math.round(image.height * step)),
    };
};

// How strong the blur is does not depend on the size of the window: this is the
// size of a photo in a usual one.
const blurReferenceSize = 700;

const drawAdjustedPicture = async (
    canvas: HTMLCanvasElement,
    { picture, adjustments }: LayerContent,
    options: { isCurrent: () => boolean; tiled?: boolean },
) => {
    await renderEditorCanvas(canvas, picture.image, adjustments, {
        blurScale: Math.min(canvas.width, canvas.height) / blurReferenceSize,
        ...options,
    });
    if (adjustments.blur) coverEdges(canvas, picture);
};

// The blur lets the edges fade out. Some more coats of the same colors on top
// make them solid again.
const coverEdges = (canvas: HTMLCanvasElement, { isOpaque }: LayerPicture) => {
    if (!isOpaque) return;
    const context = canvas.getContext("2d")!;
    for (let i = 0; i < 5; i++) context.drawImage(canvas, 0, 0);
};

const drawLayer = (
    context: CanvasRenderingContext2D,
    document: LayerDocument,
    layer: Layer,
    picture: HTMLCanvasElement,
) => {
    const scaleX = context.canvas.width / document.width;
    const scaleY = context.canvas.height / document.height;
    const { x, y, width, height, rotation } = layer;
    const [cos, sin] = cosAndSin(rotation);
    const flipX = layer.flipX ? -1 : 1;
    const flipY = layer.flipY ? -1 : 1;

    context.save();
    context.globalAlpha = layer.opacity / 100;
    context.globalCompositeOperation = compositeOperations[layer.blendMode];
    // Pixels that only move to another place stay as they are.
    context.imageSmoothingEnabled =
        rotation % 90 != 0 ||
        picture.width != width * scaleX ||
        picture.height != height * scaleY;
    context.imageSmoothingQuality = "high";
    context.scale(scaleX, scaleY);
    context.transform(
        cos * flipX,
        sin * flipX,
        -sin * flipY,
        cos * flipY,
        x,
        y,
    );
    context.drawImage(picture, -width / 2, -height / 2, width, height);
    context.restore();
};

const drawBackground = (
    context: CanvasRenderingContext2D,
    background: string | undefined,
) => {
    if (!background) return;
    context.save();
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = background;
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.restore();
};

const fillCanvas = (canvas: HTMLCanvasElement, size: Size) => {
    setCanvasSize(canvas, size);
    canvas.getContext("2d")!.fillRect(0, 0, size.width, size.height);
};

const applyMask = (
    context: CanvasRenderingContext2D,
    mask: HTMLCanvasElement,
) => {
    context.save();
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask, 0, 0);
    context.restore();
};

const eraseParts = (canvas: HTMLCanvasElement, strokes: LayerStroke[]) => {
    if (!strokes.length) return;
    const mask = createCanvas();
    fillCanvas(mask, canvas);
    for (const stroke of strokes) drawStroke(mask, stroke);
    applyMask(canvas.getContext("2d")!, mask);
    setCanvasSize(mask, { width: 1, height: 1 });
};

const drawStroke = (
    canvas: HTMLCanvasElement,
    { mode, size, softness, points }: LayerStroke,
) => {
    const { width, height } = canvas;
    const diameter = Math.max(1, size * width);
    const context = canvas.getContext("2d")!;
    context.save();
    context.globalCompositeOperation =
        mode == "erase" ? "destination-out" : "source-over";
    context.lineCap = context.lineJoin = "round";
    // At full softness the middle is still solid, and the rest fades out until
    // the edge of the brush.
    context.lineWidth = diameter * (1 - 0.4 * softness);
    if (softness) {
        // The line itself is beside the canvas, only its soft shadow is on it.
        const distance = 2 * (width + diameter);
        context.shadowColor = "#000";
        context.shadowBlur = 0.3 * softness * diameter;
        context.shadowOffsetX = distance;
        context.translate(-distance, 0);
    }

    const point = (i: number) =>
        [points[2 * i]! * width, points[2 * i + 1]! * height] as const;
    const lastIndex = points.length / 2 - 1;
    context.beginPath();
    context.moveTo(...point(0));
    for (let i = 1; i < lastIndex; i++) {
        const [x, y] = point(i);
        const [nextX, nextY] = point(i + 1);
        context.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    }
    // A single point needs a tiny line to be a dot.
    const [x, y] = point(lastIndex);
    context.lineTo(x + (lastIndex ? 0 : 0.01), y);
    context.stroke();
    context.restore();
};
