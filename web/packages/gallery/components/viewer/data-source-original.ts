// Shows the original of an edited photo in the slide of the photo.

import type { EnteFile } from "ente-media/file";
import { savedOriginalFile } from "ente-new/photos/services/edit-in-place";
import {
    forgetItemDataForFileIDIfNeeded,
    itemDataForFile as ownItemDataForFile,
    type ItemData,
} from "./data-source";

interface EditedSlide {
    refresh: () => void;
    // The original that the slide shows, and the one that it is about to show.
    shown?: ItemData;
    wanted?: ItemData;
}

const slideByFileID = new Map<number, EditedSlide>();

export const itemDataForFile: typeof ownItemDataForFile = (
    file,
    opts,
    needsRefresh,
) => {
    const itemData = ownItemDataForFile(file, opts, needsRefresh);
    if (!file.pubMagicMetadata?.data.originalFileID) return itemData;

    const { shown, wanted } = slideByFileID.get(file.id) ?? {};
    slideByFileID.set(file.id, { refresh: needsRefresh, shown, wanted });
    if (!shown) return itemData;

    // All but the picture still belongs to the edited file.
    const { fileID, alt } = itemData;
    return { ...shown, fileID, alt, originalImageBlob: undefined };
};

// Switch the slide to the original, or back to the file itself.
const switchPicture = async (file: EnteFile, original?: ItemData) => {
    const slide = slideByFileID.get(file.id);
    if (!slide) return;
    slide.wanted = original;

    // Pictures that are not decoded yet would leave the slide empty for a moment.
    const { src } =
        original ?? ownItemDataForFile(file, undefined, slide.refresh);
    const image = new Image();
    if (src) {
        image.src = src;
        await image.decode().catch(() => undefined);
    }

    const current = slideByFileID.get(file.id);
    if (!current || current.wanted != original || current.shown == original) {
        return;
    }
    current.shown = original;
    current.refresh();
};

// Show the original until the returned function is called.
export const showOriginalInSlide = (file: EnteFile) => {
    let isCurrent = true;

    const update = (original: EnteFile) => {
        if (!isCurrent) return;
        const itemData = ownItemDataForFile(original, undefined, () =>
            update(original),
        );
        // Until there is something to show, the slide stays as it is.
        if (itemData.src || itemData.videoURL) {
            void switchPicture(file, itemData);
        }
    };

    void savedOriginalFile(file).then((original) => {
        if (!original) return;
        // Try again if it could not be loaded the last time.
        forgetItemDataForFileIDIfNeeded(original.id);
        update(original);
    });

    return () => {
        isCurrent = false;
        void switchPicture(file);
    };
};
