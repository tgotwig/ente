import log from "ente-base/log";
import { downloadManager } from "ente-gallery/services/download";
import type { EnteFile } from "ente-media/file";
import { useEffect, useState } from "react";
import { savedOriginalFile } from "../services/edit-in-place";

// The original of a photo that was edited in place, or undefined if the photo
// is an original itself. Its picture is loaded when it is needed for the first
// time.
export const useOriginal = (
    file: EnteFile,
    isOpen: boolean,
    needsPicture: boolean,
) => {
    const [original, setOriginal] = useState<EnteFile | undefined>(undefined);
    const [pictureURL, setPictureURL] = useState<string | undefined>(undefined);

    useEffect(() => {
        if (!isOpen) return;
        let isCurrent = true;
        void savedOriginalFile(file).then((original) => {
            if (isCurrent) setOriginal(original);
        });
        return () => {
            isCurrent = false;
            setOriginal(undefined);
            setPictureURL(undefined);
        };
    }, [file, isOpen]);

    useEffect(() => {
        if (!original || !needsPicture || pictureURL) return;
        let isCurrent = true;
        editablePicture(original)
            .then(({ url }) => {
                if (isCurrent) setPictureURL(url);
            })
            .catch((e: unknown) => log.error("Failed to load original", e));
        return () => {
            isCurrent = false;
        };
    }, [original, needsPicture, pictureURL]);

    return { original, originalPictureURL: pictureURL };
};

// The picture of a file in a format that can be edited, and the format to save
// the edited picture in.
export const editablePicture = async (file: EnteFile) => {
    const source = await downloadManager.renderableSourceURLs(file);
    switch (source.type) {
        case "image": {
            // Safari shows HEIC as it is, but no browser can write it.
            const mimeType =
                source.mimeType == "image/heic"
                    ? "image/jpeg"
                    : source.mimeType;
            return { url: source.imageURL, mimeType };
        }
        case "livePhoto":
            return { url: await source.imageURL(), mimeType: "image/jpeg" };
        case "video":
            throw new Error("Image editor invoked for non-image file");
    }
};
