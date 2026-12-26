import { AttributedMiniDialog } from "ente-base/components/MiniDialog";
import { useIsSmallWidth } from "ente-base/components/utils/hooks";
import type { EnteFile } from "ente-media/file";
import { confirmRevertAttributes } from "ente-new/photos/components/ImageEditor.original";
import { OriginalControls } from "ente-new/photos/components/OriginalControls";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { showOriginalInSlide } from "./data-source-original";

interface ViewerOriginalControlsProps {
    // The place for the buttons in the top bar of the viewer.
    container: HTMLElement;
    file: EnteFile;
    fileCollectionIDs: Map<number, number[]> | undefined;
    onRevertToOriginal: (file: EnteFile) => Promise<void>;
    openConfirmRevert: boolean;
    setOpenConfirmRevert: (open: boolean) => void;
}

// The buttons of an edited photo to see its original, and to go back to it.
export const ViewerOriginalControls: React.FC<ViewerOriginalControlsProps> = ({
    container,
    file,
    fileCollectionIDs,
    onRevertToOriginal,
    openConfirmRevert,
    setOpenConfirmRevert,
}) => {
    const originalFileID = file.pubMagicMetadata?.data.originalFileID;
    const hasOriginal =
        !!originalFileID && !!fileCollectionIDs?.has(originalFileID);

    return (
        <>
            {hasOriginal &&
                createPortal(
                    <SlideOriginalControls
                        key={file.id}
                        file={file}
                        onRevert={() => setOpenConfirmRevert(true)}
                    />,
                    container,
                )}
            <AttributedMiniDialog
                open={openConfirmRevert}
                onClose={() => setOpenConfirmRevert(false)}
                attributes={confirmRevertAttributes(() =>
                    onRevertToOriginal(file),
                )}
                appearance="centered"
                // Keep the photo visible, like when deleting it.
                sx={(theme) =>
                    theme.applyStyles("light", {
                        ".MuiBackdrop-root": {
                            backgroundColor: theme.vars.palette.backdrop.faint,
                        },
                    })
                }
            />
        </>
    );
};

interface SlideOriginalControlsProps {
    file: EnteFile;
    onRevert: () => void;
}

const SlideOriginalControls: React.FC<SlideOriginalControlsProps> = ({
    file,
    onRevert,
}) => {
    const [isShown, setIsShown] = useState(false);

    useEffect(
        () => (isShown ? showOriginalInSlide(file) : undefined),
        [file, isShown],
    );

    // Moving away from a held button is not a drag that closes the viewer. And
    // like the other buttons these only get the focus from the keyboard.
    const handlePointerDown = (event: React.PointerEvent) => {
        event.stopPropagation();
        event.preventDefault();
    };

    return (
        // The viewer is dark in both themes.
        <div className="dark" onPointerDown={handlePointerDown}>
            <OriginalControls
                {...{ isShown, setIsShown, onRevert }}
                isCompact={useIsSmallWidth()}
            />
        </div>
    );
};
