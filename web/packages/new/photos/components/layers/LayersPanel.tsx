import AddIcon from "@mui/icons-material/Add";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import {
    Box,
    ButtonBase,
    Checkbox,
    Divider,
    IconButton,
    InputBase,
    ListItemText,
    MenuItem,
    Select,
    Slider,
    Stack,
    Typography,
} from "@mui/material";
import { ContextMenu, ContextMenuItem } from "ente-base/components/ContextMenu";
import log from "ente-base/log";
import { t } from "i18next";
import React, { useEffect, useRef, useState } from "react";
import { editorIconButtonSx } from "../ImageEditor.styles";
import {
    blendModeGroups,
    duplicateLayer,
    insertLayer,
    reorderLayer,
    type BlendMode,
    type Layer,
    type LayerDocument,
} from "./document";
import { renderLayerThumbnail } from "./render";
import { checkerboardSx } from "./styles";
import type { Layers } from "./use-layers";

interface LayersPanelProps {
    document: LayerDocument;
    layers: Layers;
    onAddLayer: (event: React.MouseEvent<HTMLElement>) => void;
}

// The list of all layers, with the settings that say how the selected one is
// mixed with those below.
export const LayersPanel: React.FC<LayersPanelProps> = ({
    document,
    layers,
    onAddLayer,
}) => {
    const { selectedLayer } = layers;
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [renamedID, setRenamedID] = useState<string>();
    const [dropPosition, setDropPosition] = useState<number>();
    const draggedIDRef = useRef<string | undefined>(undefined);

    // The first one in the list is the one on top.
    const list = document.layers.toReversed();

    const handleDrop = () => {
        const id = draggedIDRef.current;
        if (id && dropPosition !== undefined) {
            const position = list.findIndex((layer) => layer.id == id);
            const newPosition =
                dropPosition > position ? dropPosition - 1 : dropPosition;
            layers.change(
                (document) =>
                    reorderLayer(
                        document,
                        id,
                        document.layers.length - 1 - newPosition,
                    ),
                { selectedID: id },
            );
        }
        handleDragEnd();
    };

    const handleDragEnd = () => {
        draggedIDRef.current = undefined;
        setDropPosition(undefined);
    };

    const handleMenu = (action: (layer: Layer) => void) => () => {
        setMenuAnchor(null);
        if (selectedLayer) action(selectedLayer);
    };

    return (
        <Stack sx={{ minHeight: 0, gap: 1.5 }}>
            <Stack direction="row" sx={{ alignItems: "center", gap: 1 }}>
                <Typography sx={{ flex: 1, pl: 0.5, fontWeight: 600 }}>
                    {t("layers")}
                </Typography>
                <IconButton
                    aria-label={t("more")}
                    title={t("more")}
                    aria-haspopup="menu"
                    sx={editorIconButtonSx}
                    onClick={(event) => setMenuAnchor(event.currentTarget)}
                >
                    <MoreHorizIcon />
                </IconButton>
                <IconButton
                    aria-label={t("add_layer")}
                    title={t("add_layer")}
                    aria-haspopup="menu"
                    sx={editorIconButtonSx}
                    onClick={onAddLayer}
                >
                    <AddIcon />
                </IconButton>
            </Stack>
            {selectedLayer && (
                <BlendingControls layer={selectedLayer} {...{ layers }} />
            )}
            <Divider sx={{ "&&": { ml: 0 } }} />
            <Box
                role="list"
                aria-label={t("layers")}
                sx={{ minHeight: 0, overflowY: "auto", mx: -1, px: 1, pb: 1 }}
                onDragOver={(event) => {
                    if (draggedIDRef.current) event.preventDefault();
                }}
                onDrop={handleDrop}
            >
                {list.map((layer, i) => (
                    <LayerRow
                        key={layer.id}
                        layer={layer}
                        isSelected={layer == selectedLayer}
                        isRenamed={layer.id == renamedID}
                        dropLine={
                            dropPosition == i
                                ? "above"
                                : dropPosition == i + 1 && i == list.length - 1
                                  ? "below"
                                  : undefined
                        }
                        onSelect={() => layers.select(layer.id)}
                        onChange={(changes) =>
                            layers.changeLayer(layer.id, changes)
                        }
                        onRename={setRenamedID}
                        onDragStart={() => {
                            draggedIDRef.current = layer.id;
                        }}
                        onDragOver={(isUpperHalf) => {
                            if (draggedIDRef.current)
                                setDropPosition(isUpperHalf ? i : i + 1);
                        }}
                        onDragEnd={handleDragEnd}
                    />
                ))}
            </Box>
            <ContextMenu
                anchorEl={menuAnchor}
                open={!!menuAnchor}
                onClose={() => setMenuAnchor(null)}
            >
                <ContextMenuItem
                    onClick={handleMenu(({ id }) => setRenamedID(id))}
                >
                    <ListItemText>{t("rename")}</ListItemText>
                </ContextMenuItem>
                <ContextMenuItem
                    onClick={handleMenu((layer) => {
                        const name = t("copy_of_layer", { name: layer.name });
                        const copy = duplicateLayer(layer, name);
                        layers.change(
                            (document) => insertLayer(document, copy, layer.id),
                            { selectedID: copy.id },
                        );
                    })}
                >
                    <ListItemText>{t("duplicate_layer")}</ListItemText>
                </ContextMenuItem>
                <ContextMenuItem
                    onClick={handleMenu(({ isLocked }) =>
                        layers.changeSelected({ isLocked: !isLocked }),
                    )}
                >
                    <ListItemText>
                        {t(
                            selectedLayer?.isLocked
                                ? "unlock_layer"
                                : "lock_layer",
                        )}
                    </ListItemText>
                </ContextMenuItem>
                <ContextMenuItem
                    destructive
                    disabled={list.length < 2}
                    onClick={handleMenu(layers.removeSelected)}
                >
                    <ListItemText>{t("delete")}</ListItemText>
                </ContextMenuItem>
            </ContextMenu>
        </Stack>
    );
};

interface BlendingControlsProps {
    layer: Layer;
    layers: Layers;
}

const BlendingControls: React.FC<BlendingControlsProps> = ({
    layer: { blendMode, opacity },
    layers,
}) => (
    <Stack direction="row" sx={{ alignItems: "center", gap: 2 }}>
        <Select<BlendMode>
            value={blendMode}
            variant="standard"
            disableUnderline
            inputProps={{ "aria-label": t("blend_mode") }}
            MenuProps={{ slotProps: { paper: { sx: { maxHeight: 420 } } } }}
            sx={{
                flex: 1,
                minWidth: 0,
                height: 38,
                pl: 1.5,
                fontSize: 14,
                borderRadius: "12px",
                bgcolor: "secondary.main",
                "& .MuiSelect-select:focus": { bgcolor: "transparent" },
            }}
            onChange={(event) =>
                layers.changeSelected({ blendMode: event.target.value })
            }
        >
            {blendModeGroups.flatMap((group, i) => [
                ...(i ? [<Divider key={group[0]} />] : []),
                ...group.map((mode) => (
                    <MenuItem key={mode} value={mode} sx={{ fontSize: 14 }}>
                        {t(`blend_${mode}`)}
                    </MenuItem>
                )),
            ])}
        </Select>
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
                <Typography variant="small">{t("opacity")}</Typography>
                <Typography
                    variant="small"
                    sx={{
                        color: "text.muted",
                        fontVariantNumeric: "tabular-nums",
                    }}
                >
                    {opacity}%
                </Typography>
            </Stack>
            <Slider
                aria-label={t("opacity")}
                value={opacity}
                sx={{
                    width: "calc(100% - 14px)",
                    mx: "7px",
                    py: "9px",
                    height: 4,
                    color: "accent.main",
                    "& .MuiSlider-thumb": {
                        width: 14,
                        height: 14,
                        bgcolor: "common.white",
                    },
                }}
                onChange={(_, value) =>
                    layers.changeSelected({ opacity: value }, "opacity")
                }
            />
        </Box>
    </Stack>
);

interface LayerRowProps {
    layer: Layer;
    isSelected: boolean;
    isRenamed: boolean;
    // Where a dragged layer would land.
    dropLine: "above" | "below" | undefined;
    onSelect: () => void;
    onChange: (changes: Partial<Layer>) => void;
    onRename: (id: string | undefined) => void;
    onDragStart: () => void;
    onDragOver: (isUpperHalf: boolean) => void;
    onDragEnd: () => void;
}

const LayerRow: React.FC<LayerRowProps> = ({
    layer,
    isSelected,
    isRenamed,
    dropLine,
    onSelect,
    onChange,
    onRename,
    onDragStart,
    onDragOver,
    onDragEnd,
}) => {
    const { id, name, width, height, isVisible, isLocked } = layer;
    return (
        <Stack
            role="listitem"
            direction="row"
            draggable={!isRenamed}
            sx={{
                position: "relative",
                alignItems: "center",
                borderRadius: "12px",
                bgcolor: isSelected ? "secondary.main" : "transparent",
                "&:hover": { bgcolor: "secondary.main" },
                "&::before": dropLine && {
                    content: '""',
                    position: "absolute",
                    left: 0,
                    right: 0,
                    [dropLine == "above" ? "top" : "bottom"]: -1,
                    height: 2,
                    bgcolor: "accent.main",
                },
            }}
            onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                // Safari needs some data to start.
                event.dataTransfer.setData("text/plain", name);
                onDragStart();
            }}
            onDragOver={(event) => {
                const { top, height } =
                    event.currentTarget.getBoundingClientRect();
                onDragOver(event.clientY < top + height / 2);
            }}
            onDragEnd={onDragEnd}
        >
            <ButtonBase
                component="div"
                disableRipple
                aria-label={name}
                aria-pressed={isSelected}
                sx={{
                    flex: 1,
                    minWidth: 0,
                    justifyContent: "flex-start",
                    gap: 1.25,
                    p: 0.75,
                    borderRadius: "12px",
                    opacity: isVisible ? 1 : 0.5,
                    "&.Mui-focusVisible": {
                        outline: "1px solid var(--mui-palette-accent-main)",
                        outlineOffset: "-1px",
                    },
                }}
                onClick={onSelect}
                onDoubleClick={() => onRename(id)}
            >
                <LayerThumbnail {...{ layer }} />
                <Box sx={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                    {isRenamed ? (
                        <LayerNameInput
                            name={name}
                            onClose={(newName) => {
                                onRename(undefined);
                                if (newName && newName != name)
                                    onChange({ name: newName });
                            }}
                        />
                    ) : (
                        <Typography noWrap title={name}>
                            {name}
                        </Typography>
                    )}
                    <Typography
                        variant="small"
                        noWrap
                        sx={{ color: "text.muted" }}
                    >
                        {`${Math.round(width)} × ${Math.round(height)} px`}
                    </Typography>
                </Box>
            </ButtonBase>
            {isLocked && (
                <IconButton
                    aria-label={t("unlock_layer")}
                    title={t("unlock_layer")}
                    size="small"
                    sx={{ color: "text.muted" }}
                    onClick={() => onChange({ isLocked: false })}
                >
                    <LockOutlinedIcon sx={{ fontSize: 18 }} />
                </IconButton>
            )}
            <Checkbox
                checked={isVisible}
                size="small"
                slotProps={{ input: { "aria-label": t("show_layer") } }}
                title={t("show_layer")}
                sx={{ "&.Mui-checked": { color: "accent.main" } }}
                onChange={() => onChange({ isVisible: !isVisible })}
            />
        </Stack>
    );
};

const LayerNameInput: React.FC<{
    name: string;
    onClose: (newName?: string) => void;
}> = ({ name, onClose }) => {
    const [value, setValue] = useState(name);
    return (
        <InputBase
            autoFocus
            fullWidth
            value={value}
            sx={{ fontSize: 14, "& input": { p: 0, height: 20 } }}
            slotProps={{ input: { "aria-label": t("rename") } }}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setValue(event.target.value)}
            onBlur={() => onClose(value.trim())}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key == "Enter") onClose(value.trim());
                if (event.key == "Escape") onClose();
            }}
        />
    );
};

const thumbnailSize = 44;

const LayerThumbnail: React.FC<{ layer: Layer }> = ({ layer }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { picture, adjustments, strokes } = layer;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        let isCurrent = true;
        // Wait for a break, the photo itself is more important.
        const timeout = setTimeout(() => {
            void renderLayerThumbnail(
                canvas,
                2 * thumbnailSize,
                { picture, adjustments, strokes },
                () => isCurrent,
            ).catch((e: unknown) => {
                if (isCurrent) log.error("Error rendering a thumbnail", e);
            });
        }, 100);
        return () => {
            isCurrent = false;
            clearTimeout(timeout);
        };
    }, [picture, adjustments, strokes]);

    return (
        <Box
            sx={{
                display: "grid",
                placeItems: "center",
                width: thumbnailSize,
                height: thumbnailSize,
                flexShrink: 0,
            }}
        >
            <Box
                component="canvas"
                ref={canvasRef}
                width={1}
                height={1}
                sx={{
                    maxWidth: thumbnailSize,
                    maxHeight: thumbnailSize,
                    borderRadius: "4px",
                    ...checkerboardSx,
                }}
            />
        </Box>
    );
};
