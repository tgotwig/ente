import { PhotoSelectionGrid } from "@/components/collections/PhotoSelectionGrid";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Box,
    Dialog,
    IconButton,
    MenuItem,
    Select,
    Stack,
    Typography,
    type Theme,
} from "@mui/material";
import { FocusVisibleButton } from "ente-base/components/mui/FocusVisibleButton";
import { v2SubmitButtonSx } from "ente-base/components/SingleInput.styles";
import { useBaseContext } from "ente-base/context";
import {
    uploadSheetMediaQuery,
    uploadSheetPaperSx,
    useIsUploadSheet,
} from "ente-gallery/components/upload-progress/bottom-sheet";
import { uniqueFilesByID } from "ente-gallery/utils/file";
import { sortFiles } from "ente-media/collection-sort";
import type { EnteFile } from "ente-media/file";
import { isArchivedFile } from "ente-media/file-metadata";
import { FileType } from "ente-media/file-type";
import { SlideUpTransition } from "ente-new/photos/components/mui/SlideUpTransition";
import {
    collectionUserFacingName,
    savedNormalCollections,
} from "ente-new/photos/services/collection";
import { computeNormalCollectionFilesFromSaved } from "ente-new/photos/services/file";
import { t } from "i18next";
import React, { useEffect, useId, useMemo, useState } from "react";
import AutoSizer from "react-virtualized-auto-sizer";

interface PhotoPickerDialogProps {
    open: boolean;
    // Gets the photos in the order in which they were selected, or none if the
    // dialog was closed.
    onPick: (files: EnteFile[]) => void;
}

const allPhotos = "all";

export const PhotoPickerDialog: React.FC<PhotoPickerDialogProps> = ({
    open,
    onPick,
}) => {
    const { onGenericError } = useBaseContext();
    const isSheet = useIsUploadSheet();
    const titleID = useId();
    const [library, setLibrary] = useState<Library>({ photos: [], albums: [] });
    const [albumID, setAlbumID] = useState<number | typeof allPhotos>(
        allPhotos,
    );
    const [selectedIDs, setSelectedIDs] = useState<ReadonlySet<number>>(
        new Set(),
    );

    useEffect(() => {
        if (!open) return;
        setSelectedIDs(new Set());
        savedLibrary()
            .then((library) => {
                setLibrary(library);
                setAlbumID((albumID) =>
                    library.albums.some(({ id }) => id == albumID)
                        ? albumID
                        : allPhotos,
                );
            })
            .catch(onGenericError);
    }, [open, onGenericError]);

    const shownPhotos = useMemo(
        () =>
            albumID == allPhotos
                ? uniqueFilesByID(
                      library.photos.filter((file) => !isArchivedFile(file)),
                  )
                : library.photos.filter(
                      ({ collectionID }) => collectionID == albumID,
                  ),
        [library, albumID],
    );

    const toggle = (id: number) =>
        setSelectedIDs((ids) => {
            const newIDs = new Set(ids);
            if (!newIDs.delete(id)) newIDs.add(id);
            return newIDs;
        });

    const handleAdd = () =>
        onPick(
            [...selectedIDs].flatMap(
                (id) => library.photos.find((photo) => photo.id == id) ?? [],
            ),
        );

    return (
        <Dialog
            open={open}
            onClose={() => onPick([])}
            aria-labelledby={titleID}
            maxWidth={false}
            slots={isSheet ? { transition: SlideUpTransition } : undefined}
            slotProps={{ paper: { sx: [paperSx, uploadSheetPaperSx] } }}
        >
            <Stack sx={{ height: "100%", minHeight: 0 }}>
                <Stack direction="row" sx={headerSx}>
                    <Typography id={titleID} noWrap sx={titleSx}>
                        {t("add_photos")}
                    </Typography>
                    <Select
                        value={albumID}
                        variant="standard"
                        disableUnderline
                        inputProps={{ "aria-label": t("album") }}
                        MenuProps={{
                            slotProps: { paper: { sx: { maxHeight: 420 } } },
                        }}
                        sx={albumSelectSx}
                        onChange={({ target }) => setAlbumID(target.value)}
                    >
                        <MenuItem value={allPhotos}>{t("all_photos")}</MenuItem>
                        {library.albums.map(({ id, name }) => (
                            <MenuItem key={id} value={id}>
                                {name}
                            </MenuItem>
                        ))}
                    </Select>
                    <IconButton
                        aria-label={t("close")}
                        sx={closeButtonSx}
                        onClick={() => onPick([])}
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={16} />
                    </IconButton>
                </Stack>
                <Box sx={{ flex: 1, minHeight: 0, py: "18px" }}>
                    {shownPhotos.length ? (
                        <AutoSizer>
                            {({ width, height }) => (
                                <PhotoSelectionGrid
                                    key={albumID}
                                    {...{ width, height }}
                                    photos={shownPhotos}
                                    selectedFileIDs={selectedIDs}
                                    onSelect={toggle}
                                />
                            )}
                        </AutoSizer>
                    ) : (
                        <Typography sx={{ color: "text.muted", px: "24px" }}>
                            {t("no_photos_found_here")}
                        </Typography>
                    )}
                </Box>
                <Stack sx={footerSx}>
                    <FocusVisibleButton
                        color="accent"
                        disabled={!selectedIDs.size}
                        sx={[v2SubmitButtonSx, addButtonSx]}
                        onClick={handleAdd}
                    >
                        {selectedIDs.size
                            ? `${t("add")} (${selectedIDs.size})`
                            : t("add")}
                    </FocusVisibleButton>
                </Stack>
            </Stack>
        </Dialog>
    );
};

interface Library {
    // Once for each album they are in, the newest first.
    photos: EnteFile[];
    albums: { id: number; name: string }[];
}

const savedLibrary = async (): Promise<Library> => {
    const files = await computeNormalCollectionFilesFromSaved();
    const photos = sortFiles(
        files.filter(({ metadata }) => metadata.fileType != FileType.video),
    );
    const usedIDs = new Set(photos.map(({ collectionID }) => collectionID));
    const albums = (await savedNormalCollections())
        .filter(({ id }) => usedIDs.has(id))
        .map((c) => ({ id: c.id, name: collectionUserFacingName(c) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return { photos, albums };
};

const paperSx = {
    width: "min(688px, calc(100svw - 32px))",
    maxWidth: "688px",
    height: "640px",
    maxHeight: "calc(100% - 32px)",
    boxSizing: "border-box",
    m: 2,
    borderRadius: "20px",
    backgroundColor: "background.paper",
    backgroundImage: "none",
    boxShadow: "0px 24px 64px rgba(0 0 0 / 0.28)",
};
const headerSx = {
    alignItems: "center",
    gap: "12px",
    p: "16px 20px 16px 24px",
    borderBottom: "1px solid",
    borderColor: "stroke.fainter",
    flexShrink: 0,
};
const titleSx = { flex: 1, fontSize: 18, lineHeight: "24px", fontWeight: 600 };
const albumSelectSx = {
    maxWidth: "50%",
    height: 38,
    pl: 1.5,
    fontSize: 14,
    borderRadius: "12px",
    bgcolor: "secondary.main",
    "& .MuiSelect-select:focus": { bgcolor: "transparent" },
};
const closeButtonSx = {
    width: 24,
    height: 24,
    p: 0,
    flexShrink: 0,
    color: "text.muted",
};
const footerSx = (theme: Theme) => ({
    px: "24px",
    py: "14px",
    flexShrink: 0,
    borderTop: "1px solid",
    borderColor: "stroke.fainter",
    backgroundColor: "#f4f4f4",
    ...theme.applyStyles("dark", { backgroundColor: "#1b1b1b" }),
    [uploadSheetMediaQuery]: {
        px: "16px",
        pb: "calc(14px + env(safe-area-inset-bottom, 0px))",
    },
});
const addButtonSx = {
    flex: "none",
    minHeight: 52,
    textTransform: "none",
    boxShadow: "none",
    "&:hover": { boxShadow: "none" },
};
