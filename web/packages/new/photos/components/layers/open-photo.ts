import { downloadManager } from "ente-gallery/services/download";
import type { EnteFile } from "ente-media/file";
import { t } from "i18next";
import {
    savedLayersFile,
    savedOriginalFile,
} from "../../services/edit-in-place";
import { readLayersFile } from "../../services/layers-file";
import { editablePicture } from "../ImageEditor.original";
import { documentFromPhoto } from "./document";
import { pictureFromBlob, pictureFromPhoto } from "./picture";

// Open a photo with the layers of its last edit, or as the only layer if there
// are none.
export const openPhoto = async (
    file: EnteFile,
    onLayersError: (e: unknown) => void,
) => {
    const { url, mimeType } = await editablePicture(file);
    const original = await savedOriginalFile(file);
    const layersFile = await savedLayersFile(file);
    if (layersFile) {
        try {
            const document = await readLayersFile(
                await downloadManager.fileBlob(layersFile),
                pictureFromBlob,
                () => {
                    if (!original) throw new Error("The original is gone");
                    return pictureFromPhoto(original, true);
                },
            );
            return { url, mimeType, document };
        } catch (e) {
            // The photo itself is still there.
            onLayersError(e);
        }
    }

    const picture = await pictureFromPhoto(file, !original);
    return { url, mimeType, document: documentFromPhoto(picture, t("photo")) };
};
