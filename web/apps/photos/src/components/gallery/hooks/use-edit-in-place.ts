import type { RemotePullOpts } from "@/components/gallery";
import { uploadManager } from "@/services/upload-manager";
import { useBaseContext } from "ente-base/context";
import log from "ente-base/log";
import { copyExif } from "ente-gallery/services/copy-exif";
import { downloadManager } from "ente-gallery/services/download";
import type { EnteFile } from "ente-media/file";
import {
    revertToOriginal,
    saveEditInPlace,
} from "ente-new/photos/services/edit-in-place";
import { usePhotosAppContext } from "ente-new/photos/types/context";
import { t } from "i18next";
import { useCallback } from "react";

interface UseEditInPlaceProps {
    onRemoteFilesPull?: () => Promise<void>;
    onRemotePull: (opts?: RemotePullOpts) => Promise<void>;
}

export const useEditInPlace = ({
    onRemoteFilesPull,
    onRemotePull,
}: UseEditInPlaceProps) => {
    const { onGenericError } = useBaseContext();
    const { showNotification } = usePhotosAppContext();

    const pullFiles = useCallback(
        () =>
            onRemoteFilesPull
                ? onRemoteFilesPull()
                : onRemotePull({ silent: true, strict: true }),
        [onRemoteFilesPull, onRemotePull],
    );

    // Show the change right away. The rest, e.g. the search, can follow later.
    const pullChange = useCallback(async () => {
        try {
            await pullFiles();
        } catch (e) {
            onGenericError(e);
        }
        void onRemotePull({ silent: true });
    }, [onGenericError, onRemotePull, pullFiles]);

    const onSaveInPlace = useCallback(
        async (editedFile: File, file: EnteFile, layersFile?: File) => {
            if (uploadManager.isUploadInProgress()) {
                showNotification({
                    color: "critical",
                    title: t("uploads_in_progress"),
                    caption: t("wait_for_active_upload_to_finish"),
                });
                return false;
            }
            await saveEditInPlace(file, {
                pullFiles,
                uploadEdit: async (collection, editedFrom) =>
                    uploadManager.uploadEditedVersion(
                        await withExifOf(file, editedFile),
                        collection,
                        editedFrom,
                    ),
                uploadLayers:
                    layersFile &&
                    ((collection, editedFrom) =>
                        uploadManager.uploadEditedVersion(
                            layersFile,
                            collection,
                            editedFrom,
                        )),
                onLateError: onGenericError,
            });
            await pullChange();
            return true;
        },
        [onGenericError, pullChange, pullFiles, showNotification],
    );

    const onRevertToOriginal = useCallback(
        async (file: EnteFile) => {
            await revertToOriginal(file, pullFiles);
            await pullChange();
        },
        [pullChange, pullFiles],
    );

    return { onSaveInPlace, onRevertToOriginal };
};

// The camera data is nice to have, so an edit is also saved without it.
const withExifOf = async (file: EnteFile, editedFile: File) => {
    try {
        const source = await downloadManager.renderableSourceURLs(file);
        if (source.type == "video") return editedFile;
        return await copyExif(source.originalImageBlob, editedFile);
    } catch (e) {
        log.error("Could not copy the Exif data to an edited photo", e);
        return editedFile;
    }
};
