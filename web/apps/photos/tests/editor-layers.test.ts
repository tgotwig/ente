import {
    moveCrop,
    resizeCrop,
    uncroppedArea,
    uncroppedDocument,
} from "ente-new/photos/components/layers/crop";
import {
    cropDocument,
    documentFromPhoto,
    duplicateLayer,
    insertLayer,
    layerForPicture,
    removeLayer,
    reorderLayer,
    transformDocument,
    updateLayer,
    type DocumentTransform,
    type Layer,
    type LayerPicture,
} from "ente-new/photos/components/layers/document";
import {
    alignLayer,
    framePoint,
    layerBounds,
    pointInPicture,
    resizeLayer,
    setLayerPosition,
    snapLayer,
    type LayerEdge,
    type Point,
} from "ente-new/photos/components/layers/geometry";
import {
    initialLayersState,
    layersReducer,
    type LayersAction,
} from "ente-new/photos/components/layers/history";
import { describe, expect, test } from "vitest";

const pictureOf = (width: number, height: number) =>
    ({ image: { width, height } }) as LayerPicture;

const photo = documentFromPhoto(pictureOf(400, 300), "Photo");
const [photoLayer] = photo.layers as [Layer];

const sticker: Layer = {
    ...layerForPicture(photo, pictureOf(100, 50), "Sticker"),
    x: 120,
    y: 90,
};
const cloud: Layer = { ...sticker, ...duplicateLayer(sticker, "Cloud") };

const withSticker = insertLayer(photo, sticker);
const withAll = insertLayer(withSticker, cloud);

const namesIn = ({ layers }: { layers: Layer[] }) =>
    layers.map(({ name }) => name);

const expectPoint = (actual: Point, expected: Point) => {
    expect(actual.x).toBeCloseTo(expected.x, 6);
    expect(actual.y).toBeCloseTo(expected.y, 6);
};

describe("the stack", () => {
    test("starts with the locked photo", () => {
        expect(photo).toMatchObject({ width: 400, height: 300 });
        expect(photoLayer).toMatchObject({
            x: 200,
            y: 150,
            width: 400,
            height: 300,
            isLocked: true,
        });
    });

    test("puts new layers on top or above another one", () => {
        const { id } = photoLayer;
        expect(namesIn(withAll)).toEqual(["Photo", "Sticker", "Cloud"]);
        expect(namesIn(insertLayer(withSticker, cloud, id))).toEqual([
            "Photo",
            "Cloud",
            "Sticker",
        ]);
    });

    test.each([
        [-1, ["Cloud", "Photo", "Sticker"]],
        [0, ["Cloud", "Photo", "Sticker"]],
        [1, ["Photo", "Cloud", "Sticker"]],
    ])("moves a layer to position %i", (index, names) => {
        expect(namesIn(reorderLayer(withAll, cloud.id, index))).toEqual(names);
    });

    test("stays the same object if nothing changes", () => {
        expect(reorderLayer(withAll, cloud.id, 9)).toBe(withAll);
        expect(updateLayer(withAll, cloud.id, { x: cloud.x })).toBe(withAll);
        expect(updateLayer(withAll, "other", { x: 1 })).toBe(withAll);
    });

    test("removes a layer", () => {
        expect(namesIn(removeLayer(withAll, sticker.id))).toEqual([
            "Photo",
            "Cloud",
        ]);
    });
});

describe("the first size of a layer", () => {
    test.each([
        ["keeps small pictures as they are", 100, 50, 100, 50],
        ["fits big pictures into the photo", 1600, 300, 400, 75],
        ["covers the photo with another version of it", 801, 600, 400, 300],
        ["covers the photo with a smaller version of it", 200, 150, 200, 150],
    ])("%s", (_, width, height, layerWidth, layerHeight) => {
        const layer = layerForPicture(photo, pictureOf(width, height), "");
        expect(layer).toMatchObject({ x: 200, y: 150 });
        expect(layer.width).toBeCloseTo(layerWidth);
        expect(layer.height).toBeCloseTo(layerHeight);
    });
});

describe("changes of the whole photo", () => {
    const tilted = { ...sticker, rotation: 30, flipX: true };
    const document = insertLayer(photo, tilted);

    test.each<[DocumentTransform, [number, number], (p: Point) => Point]>([
        [
            { type: "aspect-ratio", width: 1, height: 1 },
            [300, 300],
            ({ x, y }) => ({ x: x - 50, y }),
        ],
        [
            { type: "rotate", direction: "right" },
            [300, 400],
            ({ x, y }) => ({ x: 300 - y, y: x }),
        ],
        [
            { type: "rotate", direction: "left" },
            [300, 400],
            ({ x, y }) => ({ x: y, y: 400 - x }),
        ],
        [
            { type: "flip", direction: "horizontal" },
            [400, 300],
            ({ x, y }) => ({ x: 400 - x, y }),
        ],
        [
            { type: "flip", direction: "vertical" },
            [400, 300],
            ({ x, y }) => ({ x, y: 300 - y }),
        ],
    ])("move all layers along: %o", (transform, [width, height], move) => {
        const result = transformDocument(document, transform);

        expect(result).toMatchObject({ width, height });
        // Each point of the picture is where the point of the photo went.
        for (const point of [
            { x: 0, y: 0 },
            { x: 130, y: 70 },
        ]) {
            document.layers.forEach((layer, i) =>
                expectPoint(
                    pointInPicture(result.layers[i]!, move(point)),
                    pointInPicture(layer, point),
                ),
            );
        }
    });

    test("four quarter turns change nothing", () => {
        let turned = document;
        for (let i = 0; i < 4; i++) {
            turned = transformDocument(turned, {
                type: "rotate",
                direction: "right",
            });
        }
        expect(turned).toEqual(document);
    });
});

describe("the crop", () => {
    const whole = { left: 0, top: 0, width: 400, height: 300 };
    const crop = { left: 100, top: 60, width: 200, height: 100 };
    const cropped = cropDocument(withSticker, crop);

    test("moves all layers along, and only by whole pixels", () => {
        const document = cropDocument(withSticker, {
            left: 100.7,
            top: 60.2,
            width: 200.9,
            height: 100.5,
        });
        expect(document).toEqual(cropped);
        expect(document).toMatchObject({ width: 200, height: 100 });
        expect(document.layers).toMatchObject([
            { x: 100, y: 90, width: 400, height: 300 },
            { x: 20, y: 30, width: 100, height: 50 },
        ]);
    });

    test("can be removed again", () => {
        expect(uncroppedArea(cropped)).toEqual({
            left: -100,
            top: -60,
            width: 400,
            height: 300,
        });
        expect(uncroppedDocument(cropped)).toEqual(withSticker);
        expect(uncroppedDocument(withSticker)).toBe(withSticker);
    });

    test("can be removed after turning and flipping the photo", () => {
        const change = (document: typeof photo) =>
            transformDocument(
                transformDocument(document, {
                    type: "rotate",
                    direction: "left",
                }),
                { type: "flip", direction: "vertical" },
            );
        expect(uncroppedDocument(change(cropped))).toEqual(change(withSticker));
    });

    test("keeps what is beside the photo", () => {
        const document = updateLayer(photo, photoLayer.id, { x: 250.5 });
        expect(uncroppedArea(document)).toEqual({
            left: 0,
            top: 0,
            width: 450,
            height: 300,
        });
    });

    test("goes by the original, wherever it is in the stack", () => {
        const original = {
            ...photoLayer,
            picture: { ...photoLayer.picture, isOriginal: true },
        };
        const document = { ...withSticker, layers: [sticker, original] };
        expect(uncroppedDocument(cropDocument(document, crop))).toEqual(
            document,
        );
    });

    test.each([
        [{ x: 20.4, y: -10 }, 120, 50],
        [{ x: -500, y: 500 }, 0, 200],
    ])("moves inside the photo by %o", (distance, left, top) => {
        expect(moveCrop(crop, distance, whole)).toEqual({ ...crop, left, top });
    });

    const resize = (handle: Point, distance: Point, keepProportions = false) =>
        resizeCrop(crop, handle, distance, whole, {
            minSize: 20,
            keepProportions,
        });
    const topLeft = { x: -1, y: -1 };
    const bottomRight = { x: 1, y: 1 };
    const right = { x: 1, y: 0 };

    test("changes its size at a corner or an edge", () => {
        expect(resize(topLeft, { x: 10.4, y: -20 })).toEqual({
            left: 110,
            top: 40,
            width: 190,
            height: 120,
        });
        expect(resize(right, { x: 30, y: 99 })).toEqual({
            ...crop,
            width: 230,
        });
    });

    test("ends at the edges of the photo", () => {
        expect(resize(topLeft, { x: -500, y: -500 })).toEqual({
            left: 0,
            top: 0,
            width: 300,
            height: 160,
        });
        expect(resize(bottomRight, { x: 500, y: 500 })).toEqual({
            left: 100,
            top: 60,
            width: 300,
            height: 240,
        });
    });

    test("never gets too small", () => {
        expect(resize(topLeft, { x: 500, y: 500 })).toEqual({
            left: 280,
            top: 140,
            width: 20,
            height: 20,
        });
    });

    test("can keep its proportions", () => {
        expect(resize(bottomRight, { x: 20, y: 30 }, true)).toEqual({
            ...crop,
            width: 260,
            height: 130,
        });
        // There is no space for more to the right.
        expect(resize(bottomRight, { x: 0, y: 200 }, true)).toEqual({
            ...crop,
            width: 300,
            height: 150,
        });
        expect(resize(right, { x: 50, y: 0 }, true)).toEqual({
            ...crop,
            width: 250,
        });
    });
});

describe("arranging a layer", () => {
    const upright = { ...sticker, rotation: 90 };

    test("resizing keeps the opposite corner in place", () => {
        const tilted = { ...sticker, rotation: 30 };
        const topLeft = framePoint(tilted, { x: -1, y: -1 });
        const target = framePoint(tilted, { x: 2, y: 5 });

        const free = {
            ...tilted,
            ...resizeLayer(tilted, corner, target, false),
        };
        expect(free.width).toBeCloseTo(150);
        expect(free.height).toBeCloseTo(150);
        expectPoint(framePoint(free, { x: -1, y: -1 }), topLeft);

        const same = {
            ...tilted,
            ...resizeLayer(tilted, corner, target, true),
        };
        expect(same.width).toBeCloseTo(300);
        expect(same.height).toBeCloseTo(150);
        expectPoint(framePoint(same, { x: -1, y: -1 }), topLeft);
    });

    test("resizing at an edge changes only one side", () => {
        const right = { x: 1, y: 0 };
        const target = framePoint(sticker, { x: 3, y: 7 });
        expect(resizeLayer(sticker, right, target, true)).toMatchObject({
            width: 200,
            height: 50,
        });
    });

    test("never turns inside out", () => {
        const target = framePoint(sticker, { x: -9, y: -9 });
        expect(resizeLayer(sticker, corner, target, false)).toMatchObject({
            width: 1,
            height: 1,
        });
    });

    test("the position is that of the visible upper left corner", () => {
        expect(layerBounds(upright)).toEqual({
            left: 95,
            top: 40,
            width: 50,
            height: 100,
        });
        expect(setLayerPosition(upright, { left: 0 })).toEqual({
            x: 25,
            y: 90,
        });
    });

    test.each<[LayerEdge, Partial<Layer>]>([
        ["left", { x: 25 }],
        ["center", { x: 200 }],
        ["right", { x: 375 }],
        ["top", { y: 50 }],
        ["middle", { y: 150 }],
        ["bottom", { y: 250 }],
    ])("aligns it: %s", (edge, position) => {
        expect(alignLayer(photo, upright, edge)).toEqual(position);
    });

    test("sticks to the edges and the center when it is near", () => {
        expect(snapLayer(photo, { ...sticker, x: 53, y: 148 }, 5)).toEqual({
            x: 50,
            y: 150,
            guides: { x: 0, y: 150 },
        });
        expect(snapLayer(photo, sticker, 5)).toEqual({
            x: 120,
            y: 90,
            guides: { x: undefined, y: undefined },
        });
    });

    const corner = { x: 1, y: 1 };
});

describe("undo", () => {
    const run = (...actions: LayersAction[]) =>
        actions.reduce(layersReducer, initialLayersState);

    const load: LayersAction = { type: "load", document: withAll };
    const undo: LayersAction = { type: "undo" };
    const redo: LayersAction = { type: "redo" };
    const moveTo = (x: number, stepKey?: string): LayersAction => ({
        type: "change",
        update: (document) => updateLayer(document, sticker.id, { x }),
        selectedID: sticker.id,
        stepKey,
    });
    const xAfter = (...actions: LayersAction[]) =>
        run(load, ...actions).current!.document.layers[1]!.x;

    test("goes back and forth", () => {
        expect(xAfter(moveTo(1), moveTo(2))).toBe(2);
        expect(xAfter(moveTo(1), moveTo(2), undo)).toBe(1);
        expect(xAfter(moveTo(1), moveTo(2), undo, undo, undo)).toBe(120);
        expect(xAfter(moveTo(1), moveTo(2), undo, undo, redo)).toBe(1);
        expect(xAfter(moveTo(1), undo, moveTo(3), redo)).toBe(3);
    });

    test("arrives at the loaded document again", () => {
        const { current, loaded } = run(load, moveTo(1), undo);
        expect(current!.document).toBe(loaded);
    });

    test("takes everything until a button is released as one step", () => {
        const drag = [moveTo(1, "move"), moveTo(2, "move")];
        const release: LayersAction = { type: "endStep" };

        expect(xAfter(...drag, moveTo(3, "move"), undo)).toBe(120);
        expect(xAfter(...drag, release, moveTo(3, "move"), undo)).toBe(2);
        expect(xAfter(...drag, moveTo(3, "resize"), undo)).toBe(2);
    });

    test("does not count what changes nothing", () => {
        expect(run(load, moveTo(120)).past).toEqual([]);
    });

    test("selects what was selected before", () => {
        const selectedID = (...actions: LayersAction[]) =>
            run(load, ...actions).current!.selectedID;

        expect(selectedID()).toBe(cloud.id);
        expect(selectedID(moveTo(1))).toBe(sticker.id);
        expect(selectedID(moveTo(1), undo)).toBe(cloud.id);
        expect(
            selectedID({
                type: "change",
                update: (document) => removeLayer(document, cloud.id),
            }),
        ).toBe(sticker.id);
    });
});
