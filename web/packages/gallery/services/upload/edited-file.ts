import type { EnteFile } from "ente-media/file";
import {
    fileCreationTime,
    fileLocation,
    type FileMetadata,
    type FilePublicMagicMetadataData,
} from "ente-media/file-metadata";

export interface EditedFrom {
    // The file whose place the edited version takes.
    file: EnteFile;
    // The untouched original, which is the same file unless it is an edit too.
    originalFileID?: number;
    // The file with the layers of the edited version, if it has some.
    layersFileID?: number;
}

// Give an edited version the attributes of the file whose place it takes, so
// that it shows up at the same position with the same date, place and caption.
export const inheritFileAttributes = (
    { file, originalFileID, layersFileID }: EditedFrom,
    metadata: FileMetadata,
    publicMagicMetadata: FilePublicMagicMetadataData,
) => {
    const {
        dateTime,
        offsetTime,
        caption,
        uploaderName,
        cameraMake,
        cameraModel,
    } = file.pubMagicMetadata?.data ?? {};
    const location = fileLocation(file);

    Object.assign(metadata, {
        creationTime: fileCreationTime(file),
        // Photos with the same creation time are sorted by this.
        modificationTime: file.metadata.modificationTime,
        latitude: location?.latitude,
        longitude: location?.longitude,
    } satisfies Partial<FileMetadata>);

    Object.assign(publicMagicMetadata, {
        dateTime,
        offsetTime,
        caption,
        uploaderName,
        cameraMake,
        cameraModel,
        originalFileID,
        layersFileID,
    } satisfies FilePublicMagicMetadataData);
};
