/* TODO: Audit this file.
   All the bangs shouldn't be needed with better types / restructuring. */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
/* eslint-disable react-hooks/exhaustive-deps */

import CheckIcon from "@mui/icons-material/Check";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import CropIcon from "@mui/icons-material/Crop";
import DownloadIcon from "@mui/icons-material/Download";
import MenuIcon from "@mui/icons-material/Menu";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import {
    Backdrop,
    Box,
    Button,
    CircularProgress,
    IconButton,
    Stack,
    styled,
    Tab,
    Tabs,
    Typography,
    useMediaQuery,
} from "@mui/material";
import type { MiniDialogAttributes } from "ente-base/components/MiniDialog";
import {
    RowButtonGroup as BaseRowButtonGroup,
    RowButton,
    RowButtonDivider,
    RowButtonGroupTitle,
    RowSlider,
    RowSwitch,
} from "ente-base/components/RowButton";
import type { ModalVisibilityProps } from "ente-base/components/utils/modal";
import { useBaseContext } from "ente-base/context";
import {
    fileNameFromComponents,
    lowercaseExtension,
    nameAndExtension,
} from "ente-base/file-name";
import log from "ente-base/log";
import { saveAsFileAndRevokeObjectURL } from "ente-base/utils/web";
import type { Collection } from "ente-media/collection";
import type { EnteFile } from "ente-media/file";
import { fileFileName } from "ente-media/file-metadata";
import { FileType } from "ente-media/file-type";
import { t } from "i18next";
import React, {
    forwardRef,
    Fragment,
    useEffect,
    useRef,
    useState,
    type Ref,
    type RefObject,
} from "react";
import { savedCollections } from "../services/photos-fdb";
import {
    editorActionSx,
    editorControlsSx,
    editorIconButtonSx,
} from "./ImageEditor.styles";

import { createLayersFile } from "../services/layers-file";
import { confirmRevertAttributes, useOriginal } from "./ImageEditor.original";
import {
    awaitLatestEditorRender,
    type EditorAdjustments,
    type EditorTransform,
} from "./ImageEditor.render";
import { ImageEditorFilters } from "./ImageEditorFilters";
import { AddLayerMenu } from "./layers/AddLayerMenu";
import {
    defaultAdjustments,
    hasLayers,
    layerForPicture,
    transformDocument,
    type LayerPicture,
} from "./layers/document";
import { LayerMenu } from "./layers/LayerMenu";
import { LayersPanel } from "./layers/LayersPanel";
import { LayerStage, type LayerTool } from "./layers/LayerStage";
import { openPhoto } from "./layers/open-photo";
import {
    pictureFromFile,
    pictureFromPhoto,
    releasePictures,
} from "./layers/picture";
import { LayerPreviewRenderer, renderDocument } from "./layers/render";
import { checkerboardSx } from "./layers/styles";
import { UndoControls } from "./layers/UndoControls";
import { useLayerInput } from "./layers/use-layer-input";
import { useLayers } from "./layers/use-layers";
import { OriginalControls } from "./OriginalControls";

export type ImageEditorOverlayProps = ModalVisibilityProps & {
    file: EnteFile;
    onSaveEditedCopy: (
        editedFile: File,
        collection: Collection,
        enteFile: EnteFile,
    ) => boolean;
    // Returns false if the edited file could not be saved right now.
    onSaveInPlace?: (
        editedFile: File,
        file: EnteFile,
        layersFile: File | undefined,
    ) => Promise<boolean>;
    onRevertToOriginal?: (file: EnteFile) => Promise<void>;
    onPickPhotos?: () => Promise<EnteFile[]>;
};

type OperationTab = "crop" | "transform" | "colors" | "filters" | "layers";

interface CropBoxProps {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const ImageEditorOverlay: React.FC<ImageEditorOverlayProps> = ({
    open,
    onClose,
    file: viewedFile,
    onSaveEditedCopy,
    onSaveInPlace,
    onRevertToOriginal,
    onPickPhotos,
}) => {
    const { showMiniDialog, onGenericError } = useBaseContext();

    // Saving replaces the viewed file while the editor is still open.
    const [file, setFile] = useState(viewedFile);
    if (!open && file != viewedFile) setFile(viewedFile);

    const editorRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const parentRef = useRef<HTMLDivElement | null>(null);

    const layers = useLayers();
    const { document, selectedLayer } = layers;
    const [renderer] = useState(() => new LayerPreviewRenderer());
    const loadRevisionRef = useRef(0);
    const actionBusyRef = useRef(false);
    const [editorBusy, setEditorBusy] = useState(false);
    const filterRenderRef = useRef<Promise<void>>(Promise.resolve());
    const filterRevisionRef = useRef(0);

    const [fileURL, setFileURL] = useState<string | undefined>(undefined);
    const [mimeType, setMIMEType] = useState<string | undefined>(undefined);

    const [currentTab, setCurrentTab] = useState<OperationTab>("transform");
    const [layerTool, setLayerTool] = useState<LayerTool>({
        type: "move",
        brushSize: 60,
        brushSoftness: 50,
    });
    const [addMenuAnchor, setAddMenuAnchor] = useState<HTMLElement | null>(
        null,
    );
    const isWide = useMediaQuery("(min-width: 1100px)");

    const [canvasLoading, setCanvasLoading] = useState(false);

    const [showControls, setShowControls] = useState(true);

    const [cropBox, setCropBox] = useState<CropBoxProps>({
        x: 0,
        y: 0,
        width: 100,
        height: 100,
    });

    const [startX, setStartX] = useState(0);
    const [startY, setStartY] = useState(0);

    const [beforeGrowthHeight, setBeforeGrowthHeight] = useState(0);
    const [beforeGrowthWidth, setBeforeGrowthWidth] = useState(0);

    const [isDragging, setIsDragging] = useState(false);
    const [isGrowing, setIsGrowing] = useState(false);

    const cropBoxRef = useRef<HTMLDivElement>(null);

    const [showOriginal, setShowOriginal] = useState(false);
    const { original, originalPictureURL } = useOriginal(
        file,
        open,
        showOriginal,
    );

    const getCanvasBoundsOffsets = () => {
        const canvasBounds = canvasRef.current!.getBoundingClientRect();
        const parentBounds = parentRef.current!.getBoundingClientRect();

        const offsetX = (parentBounds.width - canvasBounds.width) / 2;
        const offsetY = (parentBounds.height - canvasBounds.height) / 2;

        return { offsetY, offsetX, canvasBounds, parentBounds };
    };

    const handleDragStart: React.MouseEventHandler = (e) => {
        if (currentTab != "crop") return;

        const rect = cropBoxRef.current!.getBoundingClientRect();
        const offsetX = e.pageX - rect.left - rect.width / 2;
        const offsetY = e.pageY - rect.top - rect.height / 2;

        const cornerThreshold = 20;

        const isNearLeftOrRightEdge =
            e.pageX < rect.left + cornerThreshold ||
            e.pageX > rect.right - cornerThreshold;
        const isNearTopOrBottomEdge =
            e.pageY < rect.top + cornerThreshold ||
            e.pageY > rect.bottom - cornerThreshold;

        if (isNearLeftOrRightEdge && isNearTopOrBottomEdge) {
            setIsGrowing(true);
            setStartX(e.pageX);
            setStartY(e.pageY);
            setBeforeGrowthWidth(cropBox.width);
            setBeforeGrowthHeight(cropBox.height);
            return;
        }

        setIsDragging(true);
        setStartX(e.pageX - offsetX);
        setStartY(e.pageY - offsetY);
    };

    const handleDrag: React.MouseEventHandler = (e) => {
        if (!isDragging && !isGrowing) return;

        const dx = e.pageX - startX;
        const dy = e.pageY - startY;

        const { offsetX, offsetY, canvasBounds } = getCanvasBoundsOffsets();

        if (isGrowing) {
            setCropBox((prev) => {
                const newWidth = Math.min(
                    beforeGrowthWidth + dx,
                    canvasBounds.width - prev.x + offsetX,
                );
                const newHeight = Math.min(
                    beforeGrowthHeight + dy,
                    canvasBounds.height - prev.y + offsetY,
                );

                return { ...prev, width: newWidth, height: newHeight };
            });
        } else {
            setCropBox((prev) => {
                let newX = prev.x + dx;
                let newY = prev.y + dy;

                newX = Math.max(
                    offsetX,
                    Math.min(newX, offsetX + canvasBounds.width - prev.width),
                );
                newY = Math.max(
                    offsetY,
                    Math.min(newY, offsetY + canvasBounds.height - prev.height),
                );

                return { ...prev, x: newX, y: newY };
            });
            setStartX(e.pageX);
            setStartY(e.pageY);
        }
    };

    const handleDragEnd: React.MouseEventHandler = () => {
        setStartX(0);
        setStartY(0);

        setIsGrowing(false);
        setIsDragging(false);
    };

    const resetCropBox = () => {
        const { offsetX, offsetY, canvasBounds } = getCanvasBoundsOffsets();
        if (!canvasBounds.width || !canvasBounds.height) return;
        setCropBox((prev) => {
            return {
                ...prev,
                x: offsetX,
                y: offsetY,
                height: canvasBounds.height,
                width: canvasBounds.width,
            };
        });
    };

    const adjustments = selectedLayer?.adjustments ?? defaultAdjustments;

    const setAdjustment =
        <K extends keyof EditorAdjustments>(key: K) =>
        (value: EditorAdjustments[K]) =>
            layers.changeSelected(
                { adjustments: { ...adjustments, [key]: value } },
                key,
            );

    // JPEG has no transparency.
    const background = mimeType == "image/jpeg" ? "#fff" : undefined;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!open || !canvas || !document) return;
        const revision = ++filterRevisionRef.current;
        const rendering = new Promise<void>((resolve, reject) => {
            requestAnimationFrame(() => {
                if (revision !== filterRevisionRef.current) {
                    resolve();
                    return;
                }
                void renderer
                    .render(canvas, document, {
                        background,
                        isCurrent: () => revision === filterRevisionRef.current,
                    })
                    .then(resolve, reject);
            });
        });
        filterRenderRef.current = rendering;
        void rendering.catch((e: unknown) => {
            if (!(e instanceof DOMException && e.name === "AbortError"))
                log.error("Error rendering layers", e);
        });
        return () => {
            filterRevisionRef.current++;
        };
    }, [open, document, background]);

    // Go back to the edited picture when there is something new to see in it.
    useEffect(() => {
        setShowOriginal(false);
    }, [open, document, currentTab, canvasLoading, editorBusy]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const parent = parentRef.current;
        if (!open || !canvas || !parent) return;
        const fitPreview = () => {
            const scale = Math.min(
                Math.max(0, parent.clientWidth - 16) / canvas.width,
                Math.max(0, parent.clientHeight - 16) / canvas.height,
            );
            if (!Number.isFinite(scale)) return;
            canvas.style.width = `${canvas.width * scale}px`;
            canvas.style.height = `${canvas.height * scale}px`;
        };
        fitPreview();
        const resizeObserver = new ResizeObserver(fitPreview);
        resizeObserver.observe(parent);
        const canvasObserver = new MutationObserver(fitPreview);
        canvasObserver.observe(canvas, {
            attributes: true,
            attributeFilter: ["width", "height"],
        });
        return () => {
            resizeObserver.disconnect();
            canvasObserver.disconnect();
        };
    }, [open, canvasLoading, fileURL]);

    useEffect(() => {
        if (!open || canvasLoading || !fileURL || currentTab != "crop") return;
        resetCropBox();
    }, [open, currentTab, canvasLoading, fileURL]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const parent = parentRef.current;
        if (
            !open ||
            canvasLoading ||
            !fileURL ||
            currentTab != "crop" ||
            !canvas ||
            !parent
        )
            return;
        const bounds = () => {
            const image = canvas.getBoundingClientRect();
            const container = parent.getBoundingClientRect();
            return {
                x: image.left - container.left,
                y: image.top - container.top,
                width: image.width,
                height: image.height,
            };
        };
        let previous = bounds();
        const observer = new ResizeObserver(() => {
            const next = bounds();
            const old = previous;
            previous = next;
            if (!next.width || !next.height) return;
            if (!old.width || !old.height) {
                setCropBox(next);
                return;
            }
            setCropBox((crop) => ({
                x: next.x + ((crop.x - old.x) / old.width) * next.width,
                y: next.y + ((crop.y - old.y) / old.height) * next.height,
                width: (crop.width / old.width) * next.width,
                height: (crop.height / old.height) * next.height,
            }));
        });
        observer.observe(parent);
        observer.observe(canvas);
        return () => observer.disconnect();
    }, [open, currentTab, canvasLoading, fileURL]);

    const loadCanvas = async () => {
        const revision = ++loadRevisionRef.current;
        try {
            setCanvasLoading(true);
            const photo = await openPhoto(file, onGenericError);
            if (revision !== loadRevisionRef.current) return;
            layers.load(photo.document);
            setFileURL(photo.url);
            setMIMEType(photo.mimeType);
            setStartX(0);
            setStartY(0);
            setIsDragging(false);
            setIsGrowing(false);
        } catch (e) {
            log.error("Error loading canvas", e);
        } finally {
            if (revision === loadRevisionRef.current) setCanvasLoading(false);
        }
    };

    useEffect(() => {
        if (!open || !file) return;
        void loadCanvas();
        return () => {
            loadRevisionRef.current++;
            filterRevisionRef.current++;
        };
    }, [open, file]);

    const handleClose = () => {
        loadRevisionRef.current++;
        filterRevisionRef.current++;
        layers.load(undefined);
        renderer.clear();
        releasePictures();
        setFileURL(undefined);
        setLayerTool((tool) => ({ ...tool, type: "move" }));
        onClose();
    };

    const handleCloseWithConfirmation = () => {
        if (layers.hasChanges) {
            showMiniDialog(confirmEditorCloseDialogAttributes(handleClose));
        } else {
            handleClose();
        }
    };

    const runEditorAction = async (action: () => Promise<void>) => {
        if (canvasLoading || actionBusyRef.current) return false;
        actionBusyRef.current = true;
        setEditorBusy(true);
        try {
            await action();
            return true;
        } catch (e) {
            if (!(e instanceof DOMException && e.name === "AbortError"))
                log.error("Error editing image", e);
            return false;
        } finally {
            actionBusyRef.current = false;
            setEditorBusy(false);
        }
    };

    const addPictures = <T,>(
        sources: T[],
        load: (source: T) => Promise<LayerPicture>,
        fileName: (source: T) => string,
    ) =>
        runEditorAction(async () => {
            try {
                const pictures = await Promise.all(
                    sources.map(async (source) => ({
                        name: nameAndExtension(fileName(source))[0],
                        picture: await load(source),
                    })),
                );
                layers.add(
                    pictures.map(({ picture, name }) =>
                        layerForPicture(document!, picture, name),
                    ),
                );
                setCurrentTab("layers");
                setLayerTool((tool) => ({ ...tool, type: "move" }));
            } catch (e) {
                onGenericError(e);
            }
        });

    const addFiles = (files: File[]) =>
        void addPictures(files, pictureFromFile, ({ name }) => name);

    const addFromEnte = async () =>
        addPictures(await onPickPhotos!(), pictureFromPhoto, fileFileName);

    const isBusy = canvasLoading || editorBusy;
    const isLayersTab = currentTab == "layers" && !showOriginal;

    const inputHandlers = useLayerInput({
        editorRef,
        disabled: !open || isBusy || !document,
        layers,
        canArrange: isLayersTab,
        onAddFiles: addFiles,
    });

    if (!open) {
        return <></>;
    }

    const handleTransform = (transform: EditorTransform) =>
        runEditorAction(() => {
            layers.change((document) => transformDocument(document, transform));
            return Promise.resolve();
        });

    const getEditedFile = async () => {
        const revision = loadRevisionRef.current;
        const canvas = await renderDocument(document!, {
            background,
            isCurrent: () => revision === loadRevisionRef.current,
        });
        return canvasToFile(canvas, fileFileName(file), mimeType);
    };

    const getLayersFile = async () => {
        if (!hasLayers(document!)) return undefined;
        await awaitLatestEditorRender(() => filterRenderRef.current);
        const fileName = fileFileName(file);
        return createLayersFile(
            `${nameAndExtension(fileName)[0]}-layers.jpeg`,
            document!,
            await canvasToFile(canvasRef.current!, fileName, "image/jpeg"),
        );
    };

    const downloadEditedPhoto = () =>
        runEditorAction(async () => {
            const edited = await getEditedFile();
            saveAsFileAndRevokeObjectURL(
                URL.createObjectURL(edited),
                edited.name,
            );
        });

    const saveCopyToEnte = () =>
        runEditorAction(async () => {
            const collections = await savedCollections();
            const collection = collections.find(
                (c) => c.id === file.collectionID,
            );
            if (onSaveEditedCopy(await getEditedFile(), collection!, file))
                handleClose();
        });

    const saveInPlace = () =>
        runEditorAction(async () => {
            try {
                const editedFile = withNameOf(file, await getEditedFile());
                const layersFile = await getLayersFile();
                if (await onSaveInPlace!(editedFile, file, layersFile))
                    handleClose();
            } catch (e) {
                onGenericError(e);
            }
        });

    const handleRevert = () => {
        if (!original) {
            layers.reset();
            return;
        }
        showMiniDialog(
            confirmRevertAttributes(async () => {
                await onRevertToOriginal!(file);
                handleClose();
            }),
        );
    };

    const hasUnsavedEdits = layers.hasChanges;
    const shownOriginalURL = original ? originalPictureURL : fileURL;

    const menuProps = {
        canvasRef,
        canvasLoading: canvasLoading || editorBusy,
        onTransform: handleTransform,
        setCurrentTab,
    };

    const hasManyLayers = !!document && document.layers.length > 1;
    const isPanelBeside =
        isWide && showControls && (hasManyLayers || currentTab == "layers");
    const layersPanel = document && (
        <LayersPanel
            {...{ document, layers }}
            onAddLayer={(event) => setAddMenuAnchor(event.currentTarget)}
        />
    );

    return (
        <Backdrop
            ref={editorRef}
            {...inputHandlers}
            slotProps={{
                root: {
                    "aria-hidden": false,
                    "aria-label": t("photo_editor"),
                    "aria-modal": true,
                    role: "dialog",
                },
            }}
            sx={[
                {
                    // The same frame as that of the gallery and the viewer.
                    backgroundColor: "#f4f4f4",
                    padding: { xs: "8px", sm: "11px" },
                    boxSizing: "border-box",
                    width: "100%",
                    display: "grid",
                    gap: "11px",
                    gridTemplateColumns: {
                        xs: "minmax(0, 1fr)",
                        md: [
                            isPanelBeside && "270px",
                            "minmax(0, 1fr)",
                            showControls && "minmax(0, 375px)",
                        ]
                            .filter(Boolean)
                            .join(" "),
                    },
                    gridTemplateRows: {
                        xs: showControls
                            ? "minmax(0, 1fr) minmax(0, 45%)"
                            : "minmax(0, 1fr)",
                        md: "minmax(0, 1fr)",
                    },
                    zIndex: "var(--mui-zIndex-modal)",
                },
                (theme) =>
                    theme.applyStyles("dark", { backgroundColor: "#161616" }),
            ]}
            open
        >
            {isPanelBeside && (
                <Box
                    component="aside"
                    inert={isBusy}
                    sx={[
                        editorControlsSx,
                        {
                            display: "flex",
                            flexDirection: "column",
                            height: "100%",
                            minHeight: 0,
                            p: 2,
                            pt: `calc(16px + ${windowButtonsHeight})`,
                            boxSizing: "border-box",
                            borderRadius: "20px",
                        },
                    ]}
                >
                    {layersPanel}
                </Box>
            )}
            <Box
                sx={{
                    position: "relative",
                    padding: "1rem",
                    width: "100%",
                    height: "100%",
                    boxSizing: "border-box",
                    borderRadius: "20px",
                    backgroundColor: "background.paper",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                }}
            >
                {!showControls && (
                    <IconButton
                        aria-label={t("toggle_controls")}
                        aria-expanded={false}
                        sx={{
                            position: "absolute",
                            top: "16px",
                            right: "16px",
                            zIndex: 1,
                            borderRadius: "12px",
                            bgcolor: "fill.faint",
                        }}
                        onClick={() => setShowControls(true)}
                    >
                        <MenuIcon />
                    </IconButton>
                )}
                {onSaveInPlace && (
                    <Stack
                        direction="row"
                        sx={{
                            flexShrink: 0,
                            justifyContent: "space-between",
                            mb: 1.5,
                            mt: windowButtonsHeight,
                            pr: showControls ? 0 : 6,
                        }}
                    >
                        <OriginalControls
                            isShown={showOriginal}
                            setIsShown={setShowOriginal}
                            disabled={isBusy || !fileURL}
                            canRevert={!!original || hasUnsavedEdits}
                            onRevert={handleRevert}
                        />
                        <UndoControls layers={layers} disabled={isBusy} />
                    </Stack>
                )}
                <Stack
                    direction="row"
                    onMouseUp={handleDragEnd}
                    onMouseMove={isDragging ? handleDrag : undefined}
                    onMouseDown={handleDragStart}
                    sx={{
                        width: "100%",
                        flex: 1,
                        minHeight: 0,
                        overflow: "hidden",
                        boxSizing: "border-box",
                        alignItems: "center",
                        justifyContent: "center",
                        position: "relative",
                    }}
                >
                    <Box
                        sx={{
                            position: "relative",
                            width: "100%",
                            height: "100%",
                            display: "flex",
                            flexDirection: "column",
                        }}
                    >
                        <Stack
                            ref={parentRef}
                            direction="row"
                            sx={{
                                flex: 1,
                                minHeight: 0,
                                width: "100%",
                                alignItems: "center",
                                justifyContent: "center",
                                position: "relative",
                            }}
                        >
                            {(!fileURL ||
                                canvasLoading ||
                                editorBusy ||
                                (showOriginal && !shownOriginalURL)) && (
                                <CircularProgress sx={{ zIndex: 1 }} />
                            )}
                            {showOriginal && shownOriginalURL && (
                                <img
                                    src={shownOriginalURL}
                                    alt={t("original")}
                                    draggable={false}
                                    style={{
                                        objectFit: "contain",
                                        width: "calc(100% - 16px)",
                                        height: "calc(100% - 16px)",
                                        position: "absolute",
                                    }}
                                />
                            )}

                            <canvas
                                ref={canvasRef}
                                style={{
                                    ...(!background && checkerboardSx),
                                    objectFit: "contain",
                                    maxWidth: "calc(100% - 16px)",
                                    maxHeight: "calc(100% - 16px)",
                                    display:
                                        !fileURL || canvasLoading
                                            ? "none"
                                            : "block",
                                    position: "absolute",
                                    // Hiding it like this keeps its size.
                                    visibility: showOriginal
                                        ? "hidden"
                                        : "visible",
                                }}
                            />
                            {isLayersTab && hasManyLayers && !isBusy && (
                                <LayerStage
                                    {...{ canvasRef, document, layers }}
                                    tool={layerTool}
                                />
                            )}
                            {currentTab == "crop" && !showOriginal && (
                                <FreehandCropRegion
                                    cropBox={cropBox}
                                    ref={cropBoxRef}
                                    setIsDragging={setIsDragging}
                                />
                            )}
                        </Stack>
                    </Box>
                </Stack>
            </Box>
            <Box
                component="aside"
                sx={[
                    editorControlsSx,
                    {
                        display: showControls ? "flex" : "none",
                        flexDirection: "column",
                        height: "100%",
                        minWidth: 0,
                        minHeight: 0,
                        overflowX: "hidden",
                        overflowY: { xs: "auto", md: "hidden" },
                        p: 2.5,
                        boxSizing: "border-box",
                        borderRadius: "20px",
                    },
                ]}
            >
                <Stack
                    direction="row"
                    sx={{ justifyContent: "space-between", flexShrink: 0 }}
                >
                    <IconButton
                        disabled={editorBusy}
                        aria-label={t("hide")}
                        sx={editorIconButtonSx}
                        onClick={() => {
                            setShowControls(false);
                        }}
                    >
                        <ChevronRightIcon />
                    </IconButton>
                    <Stack direction="row" spacing={1}>
                        <IconButton
                            aria-label={t("reset")}
                            title={t("reset")}
                            sx={editorIconButtonSx}
                            disabled={canvasLoading || editorBusy}
                            onClick={layers.reset}
                        >
                            <RestartAltIcon />
                        </IconButton>
                        <IconButton
                            disabled={editorBusy}
                            aria-label={t("close")}
                            sx={editorIconButtonSx}
                            onClick={handleCloseWithConfirmation}
                        >
                            <CloseIcon />
                        </IconButton>
                    </Stack>
                </Stack>
                <Stack direction="row" sx={{ mt: 2, mb: 2, flexShrink: 0 }}>
                    <Tabs
                        sx={{
                            width: "100%",
                            "& .MuiTab-root": {
                                flex: "1 1 auto",
                                minWidth: 0,
                                px: 0.5,
                                textTransform: "none",
                            },
                        }}
                        value={currentTab}
                        onChange={(_, value: OperationTab) => {
                            if (canvasLoading || actionBusyRef.current) return;
                            setCurrentTab(value);
                        }}
                    >
                        <Tab
                            label={t("crop")}
                            value="crop"
                            disabled={canvasLoading || editorBusy}
                        />
                        <Tab
                            label={t("transform")}
                            value="transform"
                            disabled={canvasLoading || editorBusy}
                        />
                        <Tab
                            label={t("colors")}
                            value="colors"
                            disabled={canvasLoading || editorBusy}
                        />
                        <Tab
                            label={t("filters")}
                            value="filters"
                            disabled={canvasLoading || editorBusy}
                        />
                        <Tab
                            label={t("layers")}
                            value="layers"
                            disabled={canvasLoading || editorBusy}
                        />
                    </Tabs>
                </Stack>
                <Box
                    inert={canvasLoading || editorBusy}
                    sx={{
                        flex: { xs: "0 0 auto", md: "1 1 auto" },
                        minHeight: 0,
                        overflowY: { xs: "visible", md: "auto" },
                        pr: 0.5,
                    }}
                >
                    {currentTab == "crop" && (
                        <CropMenu
                            {...menuProps}
                            cropBoxRef={cropBoxRef}
                            resetCropBox={resetCropBox}
                        />
                    )}
                    {currentTab == "transform" && (
                        <TransformMenu {...menuProps} />
                    )}
                    {(currentTab == "colors" || currentTab == "filters") &&
                        hasManyLayers && (
                            <Typography
                                noWrap
                                sx={{ mb: 1.5, color: "text.muted" }}
                            >
                                {t("changes_layer", {
                                    name: selectedLayer?.name,
                                })}
                            </Typography>
                        )}
                    {currentTab == "filters" && (
                        <ImageEditorFilters
                            fileURL={selectedLayer?.picture.url}
                            selected={adjustments.preset}
                            adjustments={adjustments}
                            previewCanvasRef={canvasRef}
                            disabled={canvasLoading || editorBusy}
                            onSelect={setAdjustment("preset")}
                        />
                    )}
                    {currentTab == "colors" && (
                        <ColoursMenu
                            {...adjustments}
                            setBrightness={setAdjustment("brightness")}
                            setContrast={setAdjustment("contrast")}
                            setSaturation={setAdjustment("saturation")}
                            setBlur={setAdjustment("blur")}
                            setInvert={setAdjustment("invert")}
                        />
                    )}
                    {currentTab == "layers" && document && (
                        <Stack spacing={2.5}>
                            {!isPanelBeside && layersPanel}
                            <LayerMenu
                                {...{ document, layers }}
                                tool={layerTool}
                                onChangeTool={setLayerTool}
                                onAddLayer={(event) =>
                                    setAddMenuAnchor(event.currentTarget)
                                }
                            />
                        </Stack>
                    )}
                </Box>
                <Stack spacing={1} sx={{ pt: 2, flexShrink: 0 }}>
                    {file.metadata.fileType == FileType.livePhoto && (
                        <Typography
                            variant="small"
                            sx={{ color: "text.muted", textAlign: "center" }}
                        >
                            {t("edited_live_photo_hint")}
                        </Typography>
                    )}
                    {onSaveInPlace && (
                        <Button
                            sx={editorActionSx(true)}
                            color="accent"
                            variant="contained"
                            startIcon={<CheckIcon />}
                            disabled={isBusy || !hasUnsavedEdits}
                            onClick={saveInPlace}
                        >
                            {t("save")}
                        </Button>
                    )}
                    <Button
                        sx={editorActionSx(!onSaveInPlace)}
                        startIcon={<SaveOutlinedIcon />}
                        disabled={isBusy || !hasUnsavedEdits}
                        onClick={saveCopyToEnte}
                    >
                        {t("save_a_copy_to_ente")}
                    </Button>
                    <Button
                        sx={editorActionSx(false)}
                        startIcon={<DownloadIcon />}
                        disabled={isBusy || !hasUnsavedEdits}
                        onClick={downloadEditedPhoto}
                    >
                        {t("download_edited")}
                    </Button>
                </Stack>
            </Box>
            <AddLayerMenu
                anchorEl={addMenuAnchor}
                onClose={() => setAddMenuAnchor(null)}
                onAddFiles={addFiles}
                onAddFromEnte={onPickPhotos && addFromEnte}
            />
        </Backdrop>
    );
};

// The window buttons of the Mac app lie on top of the page.
const windowButtonsHeight = "max(0px, env(titlebar-area-height, 0px) - 20px)";

const confirmEditorCloseDialogAttributes = (
    onConfirm: () => void,
): MiniDialogAttributes => ({
    title: t("discard_changes"),
    message: t("discard_changes_message"),
    continue: { text: t("discard"), color: "critical", action: onConfirm },
});

const canvasToFile = async (
    canvas: HTMLCanvasElement,
    originalFileName: string,
    originalMIMEType?: string,
): Promise<File> => {
    // PNG is guaranteed; preserve JPEG or WebP when possible.
    let [mimeType, extension] = ["image/png", "png"];
    switch (originalMIMEType) {
        case "image/jpeg":
            mimeType = originalMIMEType;
            extension = "jpeg";
            break;
        case "image/webp":
            mimeType = originalMIMEType;
            extension = "webp";
            break;
        default:
            break;
    }

    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mimeType),
    );
    if (!blob) throw new Error("Failed to encode edited image");

    const [originalName] = nameAndExtension(originalFileName);
    const fileName = `${originalName}-edited.${extension}`;

    log.debug(() => ["canvas => file", { blob, type: blob.type, mimeType }]);

    return new File([blob], fileName);
};

// The edited file, named like the file whose place it takes. Only the extension
// changes, and only if the format did: a HEIC photo becomes a JPEG.
const withNameOf = (file: EnteFile, editedFile: File) => {
    const fileName = fileFileName(file);
    const [name] = nameAndExtension(fileName);
    const [, extension] = nameAndExtension(editedFile.name);
    const isSameFormat =
        lowercaseExtension(fileName)?.replace("jpg", "jpeg") == extension;
    return new File(
        [editedFile],
        isSameFormat ? fileName : fileNameFromComponents([name, extension]),
    );
};

interface CommonMenuProps {
    canvasRef: RefObject<HTMLCanvasElement | null>;
    canvasLoading: boolean;
    onTransform: (transform: EditorTransform) => Promise<boolean>;
    setCurrentTab: (tab: OperationTab) => void;
}

type CropMenuProps = CommonMenuProps & {
    cropBoxRef: RefObject<HTMLDivElement | null>;
    resetCropBox: () => void;
};

const CropMenu: React.FC<CropMenuProps> = ({
    canvasRef,
    canvasLoading,
    onTransform,
    setCurrentTab,
    cropBoxRef,
    resetCropBox,
}) => (
    <>
        <RowButtonGroupTitle>{t("freehand")}</RowButtonGroupTitle>
        <RowButtonGroup sx={{ mb: "0.5rem" }}>
            <RowButton
                disabled={canvasLoading}
                startIcon={<CropIcon />}
                label={t("apply_crop")}
                onClick={async () => {
                    const canvas = canvasRef.current;
                    if (!cropBoxRef.current || !canvas) return;
                    const { x1, x2, y1, y2 } = getCropRegionArgs(
                        cropBoxRef.current,
                        canvas,
                    );
                    const clamp = (value: number) =>
                        Math.max(0, Math.min(1, value));
                    if (
                        await onTransform({
                            type: "crop",
                            left: clamp(x1 / canvas.width),
                            top: clamp(y1 / canvas.height),
                            right: clamp(x2 / canvas.width),
                            bottom: clamp(y2 / canvas.height),
                        })
                    ) {
                        resetCropBox();
                        setCurrentTab("transform");
                    }
                }}
            />
        </RowButtonGroup>
    </>
);

const getCropRegionArgs = (
    cropBoxEle: HTMLDivElement,
    canvasEle: HTMLCanvasElement,
) => {
    const cropBoxRect = cropBoxEle.getBoundingClientRect();
    const canvasRect = canvasEle.getBoundingClientRect();

    const displayScale = canvasEle.width / canvasRect.width;

    const x1 = (cropBoxRect.left - canvasRect.left) * displayScale;
    const y1 = (cropBoxRect.top - canvasRect.top) * displayScale;
    const x2 = x1 + cropBoxRect.width * displayScale;
    const y2 = y1 + cropBoxRect.height * displayScale;

    return { x1, x2, y1, y2 };
};

interface FreehandCropRegionProps {
    cropBox: CropBoxProps;
    setIsDragging: (v: boolean) => void;
}

const FreehandCropRegion = forwardRef(
    (
        { cropBox, setIsDragging }: FreehandCropRegionProps,
        ref: Ref<HTMLDivElement>,
    ) => {
        return (
            <>
                <CropOverlayRegionTemplate
                    sx={{ top: 0, left: 0, right: 0, height: `${cropBox.y}px` }}
                />

                <CropOverlayRegionTemplate
                    sx={{
                        bottom: 0,
                        left: 0,
                        right: 0,
                        height: `calc(100% - ${cropBox.y + cropBox.height}px)`,
                    }}
                />

                <CropOverlayRegionTemplate
                    sx={{
                        top: `${cropBox.y}px`,
                        left: 0,
                        width: `${cropBox.x}px`,
                        height: `${cropBox.height}px`,
                    }}
                />

                <CropOverlayRegionTemplate
                    sx={{
                        top: `${cropBox.y}px`,
                        right: 0,
                        width: `calc(100% - ${cropBox.x + cropBox.width}px)`,
                        height: `${cropBox.height}px`,
                    }}
                />

                <div
                    style={{
                        display: "grid",
                        position: "absolute",
                        left: `${cropBox.x}px`,
                        top: `${cropBox.y}px`,
                        width: `${cropBox.width}px`,
                        height: `${cropBox.height}px`,
                        border: "1px solid white",
                        gridTemplateColumns: "1fr 1fr 1fr",
                        gridTemplateRows: "1fr 1fr 1fr",
                        gap: "0px",
                    }}
                    ref={ref}
                >
                    {Array.from({ length: 9 }).map((_, index) => (
                        <Box
                            key={index}
                            sx={{
                                border: "1px solid",
                                borderColor: "white",
                                boxSizing: "border-box",
                                pointerEvents: "none",
                            }}
                        ></Box>
                    ))}

                    <Box
                        sx={{
                            position: "absolute",
                            height: "10px",
                            width: "10px",
                            backgroundColor: "white",
                            border: "1px solid",
                            borderColor: "black",
                            right: "-5px",
                            bottom: "-5px",
                            cursor: "se-resize",
                        }}
                        onMouseDown={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                        }}
                    ></Box>
                </div>
            </>
        );
    },
);

const CropOverlayRegionTemplate = styled("div")({
    position: "absolute",
    backgroundColor: "rgba(0 0 0 / 0.5)",
    pointerEvents: "none",
});

const RowButtonGroup = styled(BaseRowButtonGroup)(({ theme }) => ({
    backgroundColor: theme.vars.palette.secondary.main,
    borderRadius: 20,
    overflow: "hidden",
    "& > button, & > button:not(:last-of-type), & > button:not(:first-of-type)":
        {
            borderRadius: 0,
            minHeight: 58,
            backgroundColor: "transparent",
            "&:hover": { backgroundColor: theme.vars.palette.secondary.dark },
            "&.Mui-focusVisible": {
                outline: "2px solid",
                outlineColor: "var(--mui-palette-text-base)",
                outlineOffset: -2,
            },
        },
}));

const presetAspectRatios = [
    { width: 1, height: 1 },
    { width: 16, height: 9 },
    { width: 3, height: 2 },
    { width: 16, height: 10 },
    { width: 4, height: 5 },
    { width: 9, height: 16 },
    { width: 2, height: 3 },
    { width: 10, height: 16 },
];

const TransformMenu: React.FC<CommonMenuProps> = ({
    canvasLoading,
    onTransform,
}) => {
    return (
        <Stack spacing={2.5}>
            <Box>
                <RowButtonGroupTitle>{t("aspect_ratio")}</RowButtonGroupTitle>
                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                        gap: 1,
                    }}
                >
                    {presetAspectRatios.map(({ width, height }) => (
                        <RowButtonGroup key={`${width}:${height}`}>
                            <RowButton
                                disabled={canvasLoading}
                                onClick={() =>
                                    void onTransform({
                                        type: "aspect-ratio",
                                        width,
                                        height,
                                    })
                                }
                                startIcon={
                                    <Box
                                        sx={{
                                            width: 26,
                                            height: 26,
                                            display: "grid",
                                            placeItems: "center",
                                        }}
                                    >
                                        <Box
                                            sx={{
                                                width:
                                                    22 *
                                                    Math.min(1, width / height),
                                                height:
                                                    22 *
                                                    Math.min(1, height / width),
                                                border: "1.5px solid",
                                                borderColor: "text.muted",
                                                borderRadius: "3px",
                                            }}
                                        />
                                    </Box>
                                }
                                label={
                                    width === height
                                        ? t("square")
                                        : `${width}:${height}`
                                }
                            />
                        </RowButtonGroup>
                    ))}
                </Box>
            </Box>
            <Box>
                <RowButtonGroupTitle>{t("rotation")}</RowButtonGroupTitle>
                <RowButtonGroup>
                    <RowButton
                        disabled={canvasLoading}
                        label={t("rotate_left") + " 90°"}
                        onClick={() =>
                            void onTransform({
                                type: "rotate",
                                direction: "left",
                            })
                        }
                    />
                    <RowButtonDivider />
                    <RowButton
                        disabled={canvasLoading}
                        label={t("rotate_right") + " 90°"}
                        onClick={() =>
                            void onTransform({
                                type: "rotate",
                                direction: "right",
                            })
                        }
                    />
                </RowButtonGroup>
            </Box>
            <Box>
                <RowButtonGroupTitle>{t("flip")}</RowButtonGroupTitle>
                <RowButtonGroup>
                    <RowButton
                        disabled={canvasLoading}
                        label={t("flip_horizontally")}
                        onClick={() =>
                            void onTransform({
                                type: "flip",
                                direction: "horizontal",
                            })
                        }
                    />
                    <RowButtonDivider />
                    <RowButton
                        disabled={canvasLoading}
                        label={t("flip_vertically")}
                        onClick={() =>
                            void onTransform({
                                type: "flip",
                                direction: "vertical",
                            })
                        }
                    />
                </RowButtonGroup>
            </Box>
        </Stack>
    );
};

interface ColoursMenuProps {
    brightness: number;
    contrast: number;
    saturation: number;
    blur: number;
    invert: boolean;
    setBrightness: (v: number) => void;
    setContrast: (v: number) => void;
    setSaturation: (v: number) => void;
    setBlur: (v: number) => void;
    setInvert: (v: boolean) => void;
}

const ColoursMenu: React.FC<ColoursMenuProps> = (props) => (
    <Box sx={{ pt: 2.5 }}>
        <RowButtonGroupTitle>{t("colors")}</RowButtonGroupTitle>
        <RowButtonGroup>
            {(
                [
                    [
                        "brightness",
                        props.brightness,
                        props.setBrightness,
                        200,
                        10,
                    ],
                    ["contrast", props.contrast, props.setContrast, 200, 10],
                    [
                        "saturation",
                        props.saturation,
                        props.setSaturation,
                        200,
                        10,
                    ],
                    ["blur", props.blur, props.setBlur, 10, 1],
                ] as const
            ).map(([label, value, onChange, max, step]) => (
                <Fragment key={label}>
                    <RowSlider
                        label={t(label)}
                        value={value}
                        onChange={onChange}
                        min={0}
                        max={max}
                        step={step}
                        unit={label === "blur" ? "" : "%"}
                    />
                    <RowButtonDivider />
                </Fragment>
            ))}
            <RowSwitch
                checked={props.invert}
                label={t("invert_colors")}
                onClick={() => props.setInvert(!props.invert)}
            />
        </RowButtonGroup>
    </Box>
);
