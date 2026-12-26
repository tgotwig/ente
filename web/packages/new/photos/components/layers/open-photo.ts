import { downloadManager } from "ente-gallery/services/download";
import type { EnteFile } from "ente-media/file";
import { t } from "i18next";
import {
    savedLayersFile,
    savedOriginalFile,
} from "../../services/edit-in-place";
import { readLayersFile } from "../../services/layers-file";
import { editablePicture } from "../ImageEditor.original";
import { documentFromPhoto, type LayerDocument } from "./document";
import { pictureFromBlob, pictureFromPhoto } from "./picture";

// Open a photo as it was left after its last edit, or as a single layer if there
// is nothing about that.
export const openPhoto = async (
    file: EnteFile,
    onLayersError: (e: unknown) => void,
) => {
    const [{ url, mimeType }, document] = await Promise.all([
        editablePicture(file),
        // The photo itself is still there if this fails.
        editedDocument(file).catch(onLayersError),
    ]);
    return { url, mimeType, document: document ?? (await newDocument(file)) };
};

const editedDocument = async (
    file: EnteFile,
): Promise<LayerDocument | undefined> => {
    const layersFile = await savedLayersFile(file);
    if (!layersFile) return undefined;
    return readLayersFile(
        await downloadManager.fileBlob(layersFile),
        pictureFromBlob,
        async () => {
            const original = await savedOriginalFile(file);
            if (!original) throw new Error("The original is gone");
            return pictureFromPhoto(original, true);
        },
    );
};

const newDocument = async (file: EnteFile) => {
    const original = await savedOriginalFile(file);
    return documentFromPhoto(
        await pictureFromPhoto(file, !original),
        t("photo"),
    );
};
