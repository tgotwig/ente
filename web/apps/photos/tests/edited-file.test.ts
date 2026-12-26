import { inheritFileAttributes } from "ente-gallery/services/upload/edited-file";
import type { EnteFile } from "ente-media/file";
import type {
    FileMetadata,
    FilePublicMagicMetadataData,
} from "ente-media/file-metadata";
import { expect, test } from "vitest";

const inherit = (file: Pick<EnteFile, "metadata" | "pubMagicMetadata">) => {
    const metadata: FileMetadata = {
        fileType: 0,
        title: "IMG_1.jpeg",
        hash: "new",
        creationTime: 9000,
        modificationTime: 9000,
        latitude: 50,
        longitude: 8,
    };
    const publicMagicMetadata: FilePublicMagicMetadataData = { w: 30, h: 20 };
    inheritFileAttributes(
        { file: file as EnteFile, originalFileID: 7, layersFileID: 8 },
        metadata,
        publicMagicMetadata,
    );
    return { metadata, publicMagicMetadata };
};

test("an edited version keeps the attributes of its file", () => {
    const { metadata, publicMagicMetadata } = inherit({
        metadata: {
            fileType: 2,
            title: "IMG_1.HEIC",
            hash: "old",
            creationTime: 1000,
            modificationTime: 2000,
        },
        pubMagicMetadata: {
            version: 3,
            count: 11,
            data: {
                w: 4000,
                h: 3000,
                editedTime: 1500,
                editedName: "Beach.HEIC",
                dateTime: "2026-12-26T10:00:00.000",
                offsetTime: "+01:00",
                caption: "Sunset",
                cameraMake: "Apple",
                cameraModel: "iPhone",
                lat: 1,
                long: 2,
            },
        },
    });

    expect(metadata).toEqual({
        fileType: 0,
        title: "IMG_1.jpeg",
        hash: "new",
        creationTime: 1500,
        modificationTime: 2000,
        latitude: 1,
        longitude: 2,
    });
    expect(publicMagicMetadata).toEqual({
        w: 30,
        h: 20,
        dateTime: "2026-12-26T10:00:00.000",
        offsetTime: "+01:00",
        caption: "Sunset",
        cameraMake: "Apple",
        cameraModel: "iPhone",
        originalFileID: 7,
        layersFileID: 8,
    });
});

test("an edited version has no place if its file has none", () => {
    const { metadata, publicMagicMetadata } = inherit({
        metadata: {
            fileType: 0,
            title: "IMG_1.HEIC",
            creationTime: 1000,
            modificationTime: 2000,
        },
    });

    expect(metadata.latitude).toBeUndefined();
    expect(metadata.longitude).toBeUndefined();
    expect(publicMagicMetadata.originalFileID).toBe(7);
});
