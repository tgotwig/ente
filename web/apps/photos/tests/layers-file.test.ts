import {
    documentFromPhoto,
    insertLayer,
    layerForPicture,
    type LayerDocument,
    type LayerPicture,
} from "ente-new/photos/components/layers/document";
import {
    createLayersFile,
    readLayersFile,
} from "ente-new/photos/services/layers-file";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// The start and the end of a JPEG.
const preview = new Blob([
    new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]),
]);

const pictureData: Record<string, Blob> = {
    "blob:sticker": new Blob(["sticker"], { type: "image/png" }),
};

const pictureOf = (url: string, isOriginal: boolean) =>
    ({
        image: { width: 40, height: 30 },
        url,
        isOriginal,
        isOpaque: isOriginal,
    }) as LayerPicture;

const original = pictureOf("blob:original", true);
const sticker = pictureOf("blob:sticker", false);

const photo = documentFromPhoto(original, "Photo");
const stickerLayer = layerForPicture(photo, sticker, "Sticker");

const withStickers = [
    {
        ...stickerLayer,
        rotation: 12.5,
        opacity: 40,
        blendMode: "multiply" as const,
        adjustments: { ...stickerLayer.adjustments, preset: "Carbon", blur: 3 },
    },
    {
        ...stickerLayer,
        strokes: [
            {
                mode: "erase" as const,
                size: 0.1,
                softness: 0.5,
                points: [0.1, 0.2, 0.3, 0.4],
            },
        ],
    },
].reduce((document, layer) => insertLayer(document, layer), photo);

const save = (document: LayerDocument) =>
    createLayersFile("Beach-layers.jpeg", document, preview);

const loadOriginal = vi.fn(() => Promise.resolve(original));
const loadPicture = vi.fn(async (blob: Blob) => ({
    ...sticker,
    url: `${blob.type} ${await blob.text()}`,
}));

const read = (file: Blob) => readLayersFile(file, loadPicture, loadOriginal);

beforeEach(() => {
    loadOriginal.mockClear();
    loadPicture.mockClear();
    vi.stubGlobal("fetch", (url: string) =>
        Promise.resolve({ blob: () => Promise.resolve(pictureData[url]) }),
    );
});

afterEach(() => vi.unstubAllGlobals());

test("layers are the same after saving and reading them", async () => {
    const document = await read(await save(withStickers));

    const picture = { ...sticker, url: "image/png sticker" };
    expect(document).toEqual({
        ...withStickers,
        layers: withStickers.layers.map((layer, i) => ({
            ...layer,
            id: expect.any(String) as string,
            picture: i ? picture : original,
        })),
    });
    expect(new Set(document.layers.map(({ id }) => id)).size).toBe(3);
});

test("a picture that is used twice is stored and loaded once", async () => {
    const { layers } = await read(await save(withStickers));

    expect(loadPicture).toHaveBeenCalledOnce();
    expect(loadOriginal).toHaveBeenCalledOnce();
    expect(layers[1]!.picture).toBe(layers[2]!.picture);
});

test("other apps see a normal JPEG", async () => {
    const file = await save(withStickers);

    expect(file.name).toBe("Beach-layers.jpeg");
    expect(file.type).toBe("image/jpeg");
    expect(await file.slice(0, preview.size).arrayBuffer()).toEqual(
        await preview.arrayBuffer(),
    );
});

test("files without layers are refused", async () => {
    await expect(read(preview)).rejects.toThrow();
});
