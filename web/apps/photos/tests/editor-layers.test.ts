import type { EditorTransform } from "ente-new/photos/components/ImageEditor.render";
import {
    documentFromPhoto,
    duplicateLayer,
    hasLayers,
    insertLayer,
    layerForPicture,
    removeLayer,
    reorderLayer,
    transformDocument,
    updateLayer,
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
        expect(hasLayers(photo)).toBe(false);
        expect(hasLayers(withSticker)).toBe(true);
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
    const crop = { left: 0.25, top: 0.1, right: 0.75, bottom: 0.9 };

    test.each<[EditorTransform, [number, number], (p: Point) => Point]>([
        [
            { type: "crop", ...crop },
            [200, 240],
            ({ x, y }) => ({ x: x - 100, y: y - 30 }),
        ],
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
