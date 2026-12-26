import { PhotoPickerDialog } from "@/components/gallery/media/PhotoPickerDialog";
import type { EnteFile } from "ente-media/file";
import { useCallback, useState } from "react";

// Lets the user pick photos of the library in a dialog. It gives an empty list if
// the dialog is closed without a choice.
export const usePhotoPicker = () => {
    const [resolve, setResolve] = useState<(files: EnteFile[]) => void>();

    const onPickPhotos = useCallback(
        () => new Promise<EnteFile[]>((resolve) => setResolve(() => resolve)),
        [],
    );

    const handlePick = (files: EnteFile[]) => {
        resolve?.(files);
        setResolve(undefined);
    };

    return {
        onPickPhotos,
        photoPicker: <PhotoPickerDialog open={!!resolve} onPick={handlePick} />,
    };
};
