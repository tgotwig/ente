// The layers of an edited photo in a file, so that they can be changed again. A
// photo that was only cropped or got other colors is a single layer.
//
// Ente only knows photos and videos, and all of its apps have to cope with this
// file. So it is a normal JPEG of the edited photo, and behind that is a ZIP with
// the layers. Picture viewers ignore what comes after a JPEG, and a ZIP is read
// from its end.
//
// It also has what was erased or covered in the photo. So it is not a part of the
// edited photo itself, which might be shared, but is kept with the original.
//
import { newID } from "ente-base/id";
import { nullToUndefined } from "ente-utils/transform";
import JSZip from "jszip";
import { z } from "zod";
import {
    blendModeGroups,
    type LayerDocument,
    type LayerPicture,
} from "../components/layers/document";

const documentFileName = "layers.json";

const SavedDocument = z.object({
    version: z.literal(1),
    width: z.number(),
    height: z.number(),
    layers: z
        .array(
            z.object({
                name: z.string(),
                // The file in the ZIP. It is not there for the original photo.
                picture: z
                    .object({ fileName: z.string(), type: z.string() })
                    .nullish()
                    .transform(nullToUndefined),
                x: z.number(),
                y: z.number(),
                width: z.number(),
                height: z.number(),
                rotation: z.number(),
                flipX: z.boolean(),
                flipY: z.boolean(),
                opacity: z.number(),
                blendMode: z.enum(blendModeGroups.flat()),
                isVisible: z.boolean(),
                isLocked: z.boolean(),
                adjustments: z.object({
                    preset: z.string(),
                    brightness: z.number(),
                    contrast: z.number(),
                    saturation: z.number(),
                    blur: z.number(),
                    invert: z.boolean(),
                }),
                strokes: z.array(
                    z.object({
                        mode: z.enum(["erase", "restore"]),
                        size: z.number(),
                        softness: z.number(),
                        points: z.array(z.number()),
                    }),
                ),
            }),
        )
        .min(1),
});

type SavedDocument = z.infer<typeof SavedDocument>;

export const createLayersFile = async (
    fileName: string,
    { width, height, layers }: LayerDocument,
    preview: Blob,
): Promise<File> => {
    const zip = new JSZip();
    const pictures = new Map<
        LayerPicture,
        SavedDocument["layers"][number]["picture"]
    >();
    for (const { picture } of layers) {
        if (picture.isOriginal || pictures.has(picture)) continue;
        const blob = await (await fetch(picture.url)).blob();
        const fileName = `picture-${pictures.size + 1}`;
        // Pictures are compressed already.
        zip.file(fileName, await blob.arrayBuffer(), { compression: "STORE" });
        pictures.set(picture, { fileName, type: blob.type });
    }

    const saved: SavedDocument = {
        version: 1,
        width,
        height,
        layers: layers.map(({ id, picture, ...layer }) => ({
            ...layer,
            picture: pictures.get(picture),
        })),
    };
    zip.file(documentFileName, JSON.stringify(saved), {
        compression: "DEFLATE",
    });

    return new File(
        [preview, await zip.generateAsync({ type: "arraybuffer" })],
        fileName,
        { type: "image/jpeg" },
    );
};

export const readLayersFile = async (
    file: Blob,
    loadPicture: (blob: Blob) => Promise<LayerPicture>,
    loadOriginal: () => Promise<LayerPicture>,
): Promise<LayerDocument> => {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entry = (name: string) => {
        const entry = zip.file(name);
        if (!entry) throw new Error(`No ${name} in the layers file`);
        return entry;
    };
    const { width, height, layers } = SavedDocument.parse(
        JSON.parse(await entry(documentFileName).async("string")),
    );

    // Layers can share a picture.
    const pictures = new Map<string | undefined, Promise<LayerPicture>>();
    const load = (saved: SavedDocument["layers"][number]["picture"]) => {
        let picture = pictures.get(saved?.fileName);
        if (!picture) {
            picture = saved
                ? entry(saved.fileName)
                      .async("arraybuffer")
                      .then((data) =>
                          loadPicture(new Blob([data], { type: saved.type })),
                      )
                : loadOriginal();
            pictures.set(saved?.fileName, picture);
        }
        return picture;
    };

    return {
        width,
        height,
        layers: await Promise.all(
            layers.map(async (layer) => ({
                ...layer,
                id: newID("layer_"),
                picture: await load(layer.picture),
            })),
        ),
    };
};
