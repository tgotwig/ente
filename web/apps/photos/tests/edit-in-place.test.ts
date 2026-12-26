import type { EditedFrom } from "ente-gallery/services/upload/edited-file";
import type { Collection } from "ente-media/collection";
import type { EnteFile } from "ente-media/file";
import {
    isArchivedFile,
    ItemVisibility,
    type FilePublicMagicMetadataData,
} from "ente-media/file-metadata";
import {
    moveToTrashWithOriginals,
    restoreToCollectionWithOriginals,
    revertToOriginal,
    savedLayersFile,
    savedOriginalFile,
    saveEditInPlace,
} from "ente-new/photos/services/edit-in-place";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// A library in memory, which the mocked remote operations work on.
const library = vi.hoisted(() => ({
    collections: [] as Collection[],
    files: [] as EnteFile[],
    trash: [] as EnteFile[],
    failingOp: undefined as string | undefined,
}));

const ops = vi.hoisted(() => {
    // Turn a change of the library into a request.
    const remote =
        <A extends unknown[]>(name: string, op: (...args: A) => void) =>
        async (...args: A) => {
            await Promise.resolve();
            if (library.failingOp == name) throw new Error(`${name} failed`);
            op(...args);
        };
    const drop = (collectionID: number, files: EnteFile[]) => {
        const ids = new Set(files.map(({ id }) => id));
        library.files = library.files.filter(
            (f) => f.collectionID != collectionID || !ids.has(f.id),
        );
    };
    const put = (collectionID: number, files: EnteFile[]) => {
        // Remote has the metadata only once per file, not once per album.
        const current = (file: EnteFile) =>
            library.files.find(({ id }) => id == file.id) ?? file;
        const entries = files.map((f) => ({ ...current(f), collectionID }));
        drop(collectionID, files);
        library.files.push(...entries);
    };
    const update = (
        files: EnteFile[],
        key: "magicMetadata" | "pubMagicMetadata",
        data: object,
    ) => {
        const ids = new Set(files.map(({ id }) => id));
        library.files = library.files.map((f) =>
            ids.has(f.id)
                ? {
                      ...f,
                      [key]: {
                          version: 1,
                          count: 1,
                          data: { ...f[key]?.data, ...data },
                      },
                  }
                : f,
        );
    };
    return { remote, drop, put, update };
});

vi.mock("ente-accounts/services/user", () => ({
    ensureLocalUser: () => ({ id: 1 }),
}));
vi.mock("ente-photos-wasm", () => ({}));
vi.mock("ente-new/photos/services/photos-fdb", () => ({
    savedCollections: () => Promise.resolve(library.collections),
    savedCollectionFiles: () => Promise.resolve(library.files),
    savedTrashItems: () =>
        Promise.resolve(library.trash.map((file) => ({ file }))),
}));
vi.mock("ente-new/photos/services/file", () => ({
    updateFilesVisibility: ops.remote(
        "visibility",
        (files: EnteFile[], visibility: number) => {
            ops.update(files, "magicMetadata", { visibility });
        },
    ),
    updateFilePublicMagicMetadata: ops.remote(
        "metadata",
        (file: EnteFile, updates: FilePublicMagicMetadataData) => {
            ops.update([file], "pubMagicMetadata", updates);
        },
    ),
}));
vi.mock("ente-new/photos/services/collection", async (importOriginal) => {
    const { isHiddenCollection, canAddFilesToCollection } =
        await importOriginal<
            typeof import("ente-new/photos/services/collection")
        >();
    return {
        isHiddenCollection,
        canAddFilesToCollection,
        createHiddenAlbum: (name: string) => {
            const collection = album(90 + library.collections.length, name, {
                visibility: ItemVisibility.hidden,
            });
            library.collections.push(collection);
            return Promise.resolve(collection);
        },
        addToCollection: ops.remote(
            "add",
            ({ id }: Collection, files: EnteFile[]) => {
                ops.put(id, files);
            },
        ),
        moveFromCollection: ops.remote(
            "move",
            (fromID: number, { id }: Collection, files: EnteFile[]) => {
                ops.put(id, files);
                ops.drop(fromID, files);
            },
        ),
        removeFromCollection: ops.remote(
            "remove",
            ({ id }: Collection, files: EnteFile[]) => {
                ops.drop(id, files);
            },
        ),
        restoreToCollection: ops.remote(
            "restore",
            ({ id }: Collection, files: EnteFile[]) => {
                const ids = new Set(files.map(({ id }) => id));
                library.trash = library.trash.filter((f) => !ids.has(f.id));
                ops.put(id, files);
            },
        ),
        moveToTrash: ops.remote("trash", (files: EnteFile[]) => {
            for (const file of files) {
                const album = library.collections.find(
                    ({ id }) => id == file.collectionID,
                )!;
                // Remote rejects this too.
                if (album.owner.id != 1) throw new Error("Not an own album");
                library.files = library.files.filter((f) => f.id != file.id);
                library.trash.push(file);
            }
        }),
    };
});

const album = (
    id: number,
    name: string,
    {
        ownerID = 1,
        role = "COLLABORATOR",
        visibility,
    }: { ownerID?: number; role?: string; visibility?: ItemVisibility } = {},
) =>
    ({
        id,
        name,
        owner: { id: ownerID },
        sharees: ownerID == 1 ? [] : [{ id: 1, role }],
        magicMetadata: { version: 1, count: 1, data: { visibility } },
    }) as unknown as Collection;

const photo = (
    id: number,
    collectionID: number,
    data: FilePublicMagicMetadataData = {},
) =>
    ({
        id,
        ownerID: 1,
        collectionID,
        metadata: {
            title: `${id}.HEIC`,
            fileType: 0,
            creationTime: 1000,
            modificationTime: 2000,
        },
        pubMagicMetadata: { version: 1, count: 1, data },
    }) as EnteFile;

const camera = album(10, "Camera");
const favorites = album(11, "Favorites");
const friends = album(20, "Friends", { ownerID: 2 });
const readOnly = album(21, "Family", { ownerID: 2, role: "VIEWER" });

let nextEditID: number;
let nextLayersID: number;

// Where files are, by album name.
const albumsOf = (fileID: number) =>
    library.files
        .filter(({ id }) => id == fileID)
        .map(
            ({ collectionID }) =>
                library.collections.find(({ id }) => id == collectionID)!.name,
        )
        .sort();

const trashedIDs = () => library.trash.map(({ id }) => id).sort();

const currentFile = (fileID: number) =>
    library.files.find(({ id }) => id == fileID)!;

const pullFiles = vi.fn<() => Promise<void>>();
const onLateError = vi.fn();

// Remember the albums of the files at the time of each pull.
const recordPulls = (...fileIDs: number[]) => {
    const pulls: string[][][] = [];
    pullFiles.mockImplementation(async () => {
        pulls.push(fileIDs.map(albumsOf));
        await Promise.resolve();
    });
    return pulls;
};

const upload = (
    fileID: number,
    { id: collectionID }: Collection,
    { file, originalFileID, layersFileID }: EditedFrom,
) => {
    const uploaded = photo(fileID, collectionID, {
        caption: file.pubMagicMetadata?.data.caption,
        originalFileID,
        layersFileID,
    });
    library.files.push(uploaded);
    return Promise.resolve(uploaded);
};

const saveOpts: Parameters<typeof saveEditInPlace>[1] = {
    pullFiles,
    uploadEdit: (...args) => upload(nextEditID++, ...args),
    uploadLayers: (...args) => upload(nextLayersID++, ...args),
    onLateError,
};

const edit = async (file: EnteFile) => {
    await saveEditInPlace(file, saveOpts);
    return currentFile(nextEditID - 1);
};

beforeEach(() => {
    vi.stubGlobal("window", {});
    pullFiles.mockReset();
    onLateError.mockReset();
    nextEditID = 200;
    nextLayersID = 300;
    library.collections = [camera, favorites, friends, readOnly];
    library.files = [photo(100, camera.id)];
    library.trash = [];
    library.failingOp = undefined;
});

afterEach(() => vi.unstubAllGlobals());

describe("saving an edit in place", () => {
    test("takes the place in all albums and hides the original", async () => {
        library.files = [camera, favorites, friends, readOnly].map(({ id }) =>
            photo(100, id),
        );

        // Opened in an album of somebody else, which takes no uploads from us.
        const edited = await edit(library.files[2]!);

        expect(albumsOf(edited.id)).toEqual(["Camera", "Favorites", "Friends"]);
        expect(albumsOf(100)).toEqual(["Family", "Originals"]);
        expect(await savedOriginalFile(edited)).toMatchObject({ id: 100 });
        expect(trashedIDs()).toEqual([]);
        expect(onLateError).not.toHaveBeenCalled();
    });

    test("starts from the newest state", async () => {
        const viewed = currentFile(100);
        pullFiles.mockImplementationOnce(async () => {
            ops.put(favorites.id, [viewed]);
            ops.update([viewed], "pubMagicMetadata", { caption: "Sunset" });
            await Promise.resolve();
        });

        const edited = await edit(viewed);

        expect(albumsOf(edited.id)).toEqual(["Camera", "Favorites"]);
        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(edited.pubMagicMetadata!.data.caption).toBe("Sunset");
    });

    test("shows both before the original goes", async () => {
        const pulls = recordPulls(100, 200);

        await edit(currentFile(100));

        expect(pulls).toEqual([
            [["Camera"], []],
            [["Camera"], ["Camera"]],
        ]);
    });

    test("uses one album for all originals", async () => {
        library.files.push(photo(101, camera.id));

        await edit(currentFile(100));
        await edit(currentFile(101));

        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(albumsOf(101)).toEqual(["Originals"]);
        expect(
            library.collections.filter(({ name }) => name == "Originals"),
        ).toHaveLength(1);
    });

    test("keeps the first original when edited again", async () => {
        const first = await edit(currentFile(100));
        const second = await edit(first);

        expect(albumsOf(second.id)).toEqual(["Camera"]);
        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(trashedIDs()).toEqual([first.id, 300]);
        expect(await savedOriginalFile(second)).toMatchObject({ id: 100 });
    });

    test("keeps an edit as the original if its original is gone", async () => {
        library.files = [photo(150, camera.id, { originalFileID: 100 })];

        const edited = await edit(currentFile(150));

        expect(albumsOf(150)).toEqual(["Originals"]);
        expect(trashedIDs()).toEqual([]);
        expect(await savedOriginalFile(edited)).toMatchObject({ id: 150 });
    });

    test("stays archived", async () => {
        ops.update(library.files, "magicMetadata", {
            visibility: ItemVisibility.archived,
        });

        expect(isArchivedFile(await edit(currentFile(100)))).toBe(true);
    });

    test("changes nothing if the upload fails", async () => {
        await expect(
            saveEditInPlace(currentFile(100), {
                ...saveOpts,
                uploadEdit: () => Promise.reject(new Error("offline")),
            }),
        ).rejects.toThrow("offline");

        expect(albumsOf(100)).toEqual(["Camera"]);
        expect(trashedIDs()).toEqual([300]);
    });

    test("removes the edit again if it is not in all albums", async () => {
        library.files.push(photo(100, favorites.id));
        library.failingOp = "add";

        await expect(edit(currentFile(100))).rejects.toThrow("add failed");

        expect(albumsOf(100)).toEqual(["Camera", "Favorites"]);
        expect(albumsOf(200)).toEqual([]);
        expect(trashedIDs()).toEqual([200, 300]);
    });

    test("never loses a photo if the original cannot be hidden", async () => {
        library.failingOp = "move";

        const edited = await edit(currentFile(100));

        expect(onLateError).toHaveBeenCalledOnce();
        expect(albumsOf(edited.id)).toEqual(["Camera"]);
        expect(albumsOf(100)).toEqual(["Camera"]);
        expect(trashedIDs()).toEqual([]);
    });
});

describe("the layers of an edit", () => {
    test("are kept next to the original", async () => {
        const edited = await edit(currentFile(100));

        expect(await savedLayersFile(edited)).toMatchObject({ id: 300 });
        expect(albumsOf(300)).toEqual(["Originals"]);
    });

    test("replace those of the edit before", async () => {
        const second = await edit(await edit(currentFile(100)));

        expect(await savedLayersFile(second)).toMatchObject({ id: 301 });
        expect(albumsOf(301)).toEqual(["Originals"]);
        expect(albumsOf(300)).toEqual([]);
    });

    test("are missing for edits from before there were layers", async () => {
        const originals = album(12, "Originals", {
            visibility: ItemVisibility.hidden,
        });
        library.collections.push(originals);
        library.files = [
            photo(150, camera.id, { originalFileID: 100 }),
            photo(100, originals.id),
        ];
        expect(await savedLayersFile(currentFile(150))).toBeUndefined();

        const edited = await edit(currentFile(150));

        expect(await savedLayersFile(edited)).toMatchObject({ id: 300 });
        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(trashedIDs()).toEqual([150]);
    });
});

describe("reverting to the original", () => {
    test("shows both before the edit goes", async () => {
        const edited = await edit(currentFile(100));
        const pulls = recordPulls(100, edited.id);

        await revertToOriginal(edited, pullFiles);

        expect(pulls).toEqual([
            [["Originals"], ["Camera"]],
            [["Camera"], ["Camera"]],
        ]);
    });

    test("can be repeated if it was interrupted", async () => {
        const edited = await edit(currentFile(100));
        library.failingOp = "trash";
        await expect(revertToOriginal(edited, pullFiles)).rejects.toThrow(
            "trash failed",
        );
        library.failingOp = undefined;

        await revertToOriginal(edited, pullFiles);

        expect(albumsOf(100)).toEqual(["Camera"]);
        expect(trashedIDs()).toEqual([edited.id, 300]);
    });

    test("puts it back into the current albums of the edit", async () => {
        library.files.push(photo(100, friends.id));
        const edited = await edit(currentFile(100));
        ops.put(favorites.id, [edited]);

        await revertToOriginal(edited, pullFiles);

        expect(albumsOf(100)).toEqual(["Camera", "Favorites", "Friends"]);
        expect(albumsOf(edited.id)).toEqual([]);
        expect(trashedIDs()).toEqual([edited.id, 300]);
    });

    test("restores it from the trash", async () => {
        const edited = await edit(currentFile(100));
        library.trash = library.files.filter(({ id }) => id == 100);
        library.files = [edited];

        await revertToOriginal(edited, pullFiles);

        expect(albumsOf(100)).toEqual(["Camera"]);
        expect(trashedIDs()).toEqual([edited.id]);
    });

    test("keeps what was changed after the edit", async () => {
        const edited = await edit(currentFile(100));
        const changes = {
            caption: "Sunset",
            editedTime: 5000,
            dateTime: "2026-12-26T10:00:00.000",
            lat: 1,
            long: 2,
        };
        ops.update([edited], "pubMagicMetadata", {
            ...changes,
            editedName: "Beach.jpeg",
        });

        await revertToOriginal(currentFile(edited.id), pullFiles);

        expect(currentFile(100).pubMagicMetadata!.data).toEqual({
            ...changes,
            editedName: "Beach.HEIC",
        });
    });

    test("does not touch the metadata if nothing was changed", async () => {
        await revertToOriginal(await edit(currentFile(100)), pullFiles);

        expect(currentFile(100).pubMagicMetadata!.data).toEqual({});
    });

    test("fails without changes if the original is gone", async () => {
        library.files = [photo(150, camera.id, { originalFileID: 100 })];

        await expect(
            revertToOriginal(currentFile(150), pullFiles),
        ).rejects.toThrow("The original of 150 is gone");
        expect(albumsOf(150)).toEqual(["Camera"]);
    });
});

describe("the trash", () => {
    test("gets the hidden files too, and gives them back", async () => {
        const edited = await edit(currentFile(100));

        await moveToTrashWithOriginals([edited]);
        expect(library.files).toEqual([]);
        expect(trashedIDs()).toEqual([100, edited.id, 300]);

        await restoreToCollectionWithOriginals(favorites, library.trash);
        expect(albumsOf(edited.id)).toEqual(["Favorites"]);
        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(albumsOf(300)).toEqual(["Originals"]);
        expect(trashedIDs()).toEqual([]);
    });

    test("does not get an original that is still visible", async () => {
        const edited = await edit(currentFile(100));
        library.files = [edited, photo(100, favorites.id)];

        await moveToTrashWithOriginals([edited]);

        expect(albumsOf(100)).toEqual(["Favorites"]);
    });

    test("does not get an original that another edit needs", async () => {
        const first = await edit(currentFile(100));
        await edit(first);
        await restoreToCollectionWithOriginals(camera, [first]);

        await moveToTrashWithOriginals([first]);

        expect(albumsOf(100)).toEqual(["Originals"]);
        expect(trashedIDs()).toEqual([first.id, 300]);
    });

    test("works as before for photos without edits", async () => {
        await moveToTrashWithOriginals([currentFile(100)]);
        expect(trashedIDs()).toEqual([100]);

        await restoreToCollectionWithOriginals(favorites, library.trash);
        expect(albumsOf(100)).toEqual(["Favorites"]);
    });
});
