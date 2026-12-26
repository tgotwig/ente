// Edits that take the place of a photo, with a way back to the original.
//
// The contents of a file never change: the phone apps would replace changed
// contents with their own copy again. So an edited photo is a new file, which
// takes the place of the photo in all its albums and remembers the original.
// The original itself is not touched, it moves to a hidden album:
//
//     edit         original -> Originals    1st edit -> albums
//     edit again   1st edit -> trash        2nd edit -> albums
//     revert       2nd edit -> trash        original -> albums
//
// If an edit has layers, they are in a file of their own next to the original. It
// goes to the trash together with the edit.
//
// Changes arrive album by album. A viewer that finds neither of two versions for
// a moment moves on to another photo, so the old one only goes after both have
// been pulled.
//
import { ensureLocalUser } from "ente-accounts/services/user";
import { fileNameFromComponents, nameAndExtension } from "ente-base/file-name";
import log from "ente-base/log";
import type { EditedFrom } from "ente-gallery/services/upload/edited-file";
import type { Collection } from "ente-media/collection";
import type { EnteFile } from "ente-media/file";
import {
    fileCreationTime,
    fileFileName,
    fileLocation,
    isArchivedFile,
    ItemVisibility,
    type FilePublicMagicMetadataData,
} from "ente-media/file-metadata";
import { splitByPredicate } from "ente-utils/array";
import {
    addToCollection,
    canAddFilesToCollection,
    createHiddenAlbum,
    isHiddenCollection,
    moveFromCollection,
    moveToTrash,
    removeFromCollection,
    restoreToCollection,
} from "./collection";
import { updateFilePublicMagicMetadata, updateFilesVisibility } from "./file";
import {
    savedCollectionFiles,
    savedCollections,
    savedTrashItems,
} from "./photos-fdb";

const originalsAlbumName = "Originals";

const isOwnCollection = (collection: Collection) =>
    collection.owner.id == ensureLocalUser().id;

const isOwnHiddenCollection = (collection: Collection) =>
    isOwnCollection(collection) && isHiddenCollection(collection);

const getOrCreateOriginalsAlbum = async () =>
    (await savedCollections()).find(
        (c) => c.name == originalsAlbumName && isOwnHiddenCollection(c),
    ) ?? createHiddenAlbum(originalsAlbumName);

// An album that a file is in, and the entry of the file in this album.
interface Placement {
    collection: Collection;
    file: EnteFile;
}

const savedPlacements = async (fileID: number): Promise<Placement[]> => {
    const collections = await savedCollections();
    const collectionByID = new Map(collections.map((c) => [c.id, c]));
    return (await savedCollectionFiles())
        .filter(({ id }) => id == fileID)
        .flatMap((file) => {
            const collection = collectionByID.get(file.collectionID);
            return collection ? [{ collection, file }] : [];
        });
};

const splitByOwnership = (placements: Placement[]) =>
    splitByPredicate(placements, ({ collection }) =>
        isOwnCollection(collection),
    );

interface SaveEditInPlaceOpts {
    pullFiles: () => Promise<void>;
    uploadEdit: (
        collection: Collection,
        editedFrom: EditedFrom,
    ) => Promise<EnteFile>;
    // Only for edits with layers.
    uploadLayers?: (
        collection: Collection,
        editedFrom: EditedFrom,
    ) => Promise<EnteFile>;
    onLateError: (e: unknown) => void;
}

// Put an edited version of a file in the place of the file.
//
// If this throws, the file is still in its place and nothing changed. Later
// errors go to onLateError: by then the edit is saved, but the previous version
// might still be visible next to it.
export const saveEditInPlace = async (
    file: EnteFile,
    { pullFiles, uploadEdit, uploadLayers, onLateError }: SaveEditInPlaceOpts,
) => {
    // The viewer does not pull after each change, e.g. after adding a favorite.
    await pullFiles();

    const [own, shared] = splitByOwnership(
        (await savedPlacements(file.id)).filter(
            ({ collection }) => !isHiddenCollection(collection),
        ),
    );
    // Only own albums accept uploads.
    const target =
        own.find(({ collection }) => collection.id == file.collectionID) ??
        own[0];
    if (!target) throw new Error(`File ${file.id} is not in an own album`);

    // The file stays in the albums of others that take no more files from us.
    const replaceable = shared.filter(({ collection }) =>
        canAddFilesToCollection(collection),
    );

    // An edit whose original is gone is the best version left, so keep it.
    const original = await savedOriginalFile(file);
    const originalsAlbum =
        original && !uploadLayers
            ? undefined
            : await getOrCreateOriginalsAlbum();

    const uploads: EnteFile[] = [];
    try {
        let layers: EnteFile | undefined;
        if (uploadLayers && originalsAlbum) {
            layers = await uploadLayers(originalsAlbum, { file: target.file });
            uploads.push(layers);
        }
        const edit = await uploadEdit(target.collection, {
            file: target.file,
            originalFileID: (original ?? file).id,
            layersFileID: layers?.id,
        });
        uploads.push(edit);
        for (const { collection } of [...own, ...replaceable]) {
            if (collection.id != edit.collectionID) {
                await addToCollection(collection, [edit]);
            }
        }
        if (isArchivedFile(target.file)) {
            await updateFilesVisibility([edit], ItemVisibility.archived);
        }
        await pullFiles();
    } catch (e) {
        try {
            if (uploads.length) await moveToTrash(uploads);
        } catch (e) {
            log.error("Could not remove an incomplete edit", e);
        }
        throw e;
    }

    try {
        if (!original && originalsAlbum) {
            for (const { collection, file } of own) {
                await moveFromCollection(collection.id, originalsAlbum, [file]);
            }
            for (const { collection, file } of replaceable) {
                await removeFromCollection(collection, [file]);
            }
        } else {
            // This takes it out of all albums, also out of those of others.
            await moveToTrashWithHidden([target.file], ["layersFileID"]);
        }
    } catch (e) {
        onLateError(e);
    }
};

// The untouched original of a file that was edited in place, if it still exists.
export const savedOriginalFile = async (
    file: EnteFile,
): Promise<EnteFile | undefined> =>
    savedFile(file.pubMagicMetadata?.data.originalFileID);

// The file with the layers of a file that was edited in place, if it has some.
export const savedLayersFile = async (
    file: EnteFile,
): Promise<EnteFile | undefined> =>
    savedFile(file.pubMagicMetadata?.data.layersFileID);

const savedFile = async (fileID: number | undefined) =>
    fileID
        ? ((await savedCollectionFiles()).find(({ id }) => id == fileID) ??
          (await savedTrashItems()).find(({ file }) => file.id == fileID)?.file)
        : undefined;

// Put the untouched original of an edited file back in the place of the file.
//
// If this throws, both might be visible. It can be called again then.
export const revertToOriginal = async (
    file: EnteFile,
    pullFiles: () => Promise<void>,
) => {
    await pullFiles();

    const original = await savedOriginalFile(file);
    if (!original) throw new Error(`The original of ${file.id} is gone`);

    const [own, shared] = splitByOwnership(
        (await savedPlacements(file.id)).filter(
            ({ collection }) => !isHiddenCollection(collection),
        ),
    );
    const target = own[0];
    if (!target) throw new Error(`File ${file.id} is not in an own album`);

    const originalPlacements = await savedPlacements(original.id);
    const hiddenPlacements = originalPlacements.filter(({ collection }) =>
        isOwnHiddenCollection(collection),
    );
    const isTrashed = !originalPlacements.length;

    if (isTrashed) await restoreToCollection(target.collection, [original]);
    await keepLaterChanges(target.file, original);

    const skipCollectionIDs = new Set(
        originalPlacements.map(({ collection }) => collection.id),
    );
    if (isTrashed || hiddenPlacements.length) {
        skipCollectionIDs.add(target.collection.id);
    }
    for (const { collection } of [
        ...own,
        ...shared.filter(({ collection }) =>
            canAddFilesToCollection(collection),
        ),
    ]) {
        if (!skipCollectionIDs.has(collection.id)) {
            await addToCollection(collection, [original]);
        }
    }

    // A file in a hidden album is hidden everywhere, so only this shows it.
    for (const { collection, file } of hiddenPlacements) {
        await moveFromCollection(collection.id, target.collection, [file]);
    }

    await pullFiles();
    await moveToTrashWithHidden([target.file], ["layersFileID"]);
};

// Carry over what was changed on an edited version after it was saved.
const keepLaterChanges = async (file: EnteFile, original: EnteFile) => {
    const { caption, dateTime, offsetTime, editedName } =
        file.pubMagicMetadata?.data ?? {};
    const updates: FilePublicMagicMetadataData = {};

    if ((caption ?? "") != (original.pubMagicMetadata?.data.caption ?? "")) {
        updates.caption = caption ?? "";
    }

    const creationTime = fileCreationTime(file);
    if (creationTime != fileCreationTime(original)) {
        updates.editedTime = creationTime;
        if (dateTime) updates.dateTime = dateTime;
        if (offsetTime) updates.offsetTime = offsetTime;
    }

    const location = fileLocation(file);
    const originalLocation = fileLocation(original);
    if (
        location &&
        (location.latitude != originalLocation?.latitude ||
            location.longitude != originalLocation.longitude)
    ) {
        updates.lat = location.latitude;
        updates.long = location.longitude;
    }

    if (editedName) {
        const [name] = nameAndExtension(editedName);
        const [, extension] = nameAndExtension(fileFileName(original));
        updates.editedName = fileNameFromComponents([name, extension]);
    }

    if (Object.keys(updates).length) {
        await updateFilePublicMagicMetadata(original, updates);
    }

    if (isArchivedFile(file) != isArchivedFile(original)) {
        await updateFilesVisibility(
            [original],
            isArchivedFile(file)
                ? ItemVisibility.archived
                : ItemVisibility.visible,
        );
    }
};

type HiddenFileKey = "originalFileID" | "layersFileID";

const allHiddenFileKeys: HiddenFileKey[] = ["originalFileID", "layersFileID"];

// The IDs of the hidden files that belong to edited photos.
const hiddenFileIDs = (files: EnteFile[], keys = allHiddenFileKeys) =>
    new Set(
        files.flatMap(({ pubMagicMetadata }) =>
            keys.flatMap((key) => pubMagicMetadata?.data[key] ?? []),
        ),
    );

// Move files to the trash, together with the hidden originals and layers of
// edited photos.
export const moveToTrashWithOriginals = (files: EnteFile[]) =>
    moveToTrashWithHidden(files, allHiddenFileKeys);

const moveToTrashWithHidden = async (
    files: EnteFile[],
    keys: HiddenFileKey[],
) => {
    const hiddenIDs = hiddenFileIDs(files, keys);
    if (!hiddenIDs.size) return moveToTrash(files);

    const fileIDs = new Set(files.map(({ id }) => id));
    const hiddenCollectionIDs = new Set(
        (await savedCollections())
            .filter(isOwnHiddenCollection)
            .map(({ id }) => id),
    );
    const collectionFiles = await savedCollectionFiles();
    const stillNeededIDs = hiddenFileIDs(
        collectionFiles.filter(({ id }) => !fileIDs.has(id)),
    );
    const hiddenFiles = new Map(
        collectionFiles
            .filter(
                ({ id, collectionID }) =>
                    hiddenIDs.has(id) &&
                    !fileIDs.has(id) &&
                    !stillNeededIDs.has(id) &&
                    hiddenCollectionIDs.has(collectionID),
            )
            .map((file) => [file.id, file]),
    );

    return moveToTrash([...files, ...hiddenFiles.values()]);
};

// The way back from moveToTrashWithOriginals.
export const restoreToCollectionWithOriginals = async (
    collection: Collection,
    files: EnteFile[],
) => {
    const hiddenIDs = hiddenFileIDs(files);
    const hiddenFiles = hiddenIDs.size
        ? (await savedTrashItems())
              .map(({ file }) => file)
              .filter(({ id }) => hiddenIDs.has(id))
        : [];
    if (hiddenFiles.length) {
        await restoreToCollection(
            await getOrCreateOriginalsAlbum(),
            hiddenFiles,
        );
    }

    await restoreToCollection(
        collection,
        files.filter(({ id }) => !hiddenIDs.has(id)),
    );
};
