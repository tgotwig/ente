import AddIcon from "@mui/icons-material/Add";
import AlignHorizontalCenterIcon from "@mui/icons-material/AlignHorizontalCenter";
import AlignHorizontalLeftIcon from "@mui/icons-material/AlignHorizontalLeft";
import AlignHorizontalRightIcon from "@mui/icons-material/AlignHorizontalRight";
import AlignVerticalBottomIcon from "@mui/icons-material/AlignVerticalBottom";
import AlignVerticalCenterIcon from "@mui/icons-material/AlignVerticalCenter";
import AlignVerticalTopIcon from "@mui/icons-material/AlignVerticalTop";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import FlipIcon from "@mui/icons-material/Flip";
import LinkIcon from "@mui/icons-material/Link";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import VerticalAlignBottomIcon from "@mui/icons-material/VerticalAlignBottom";
import VerticalAlignTopIcon from "@mui/icons-material/VerticalAlignTop";
import {
    Box,
    Button,
    ButtonBase,
    IconButton,
    Stack,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import { RowSlider } from "ente-base/components/RowButton";
import { t } from "i18next";
import React, { useState } from "react";
import { editorIconButtonSx } from "../ImageEditor.styles";
import {
    normalizedRotation,
    reorderLayer,
    type Layer,
    type LayerDocument,
} from "./document";
import {
    alignLayer,
    layerBounds,
    setLayerPosition,
    type LayerEdge,
} from "./geometry";
import type { LayerTool } from "./LayerStage";
import { NumberField } from "./NumberField";
import type { Layers } from "./use-layers";

interface LayerMenuProps {
    document: LayerDocument;
    layers: Layers;
    tool: LayerTool;
    onChangeTool: (tool: LayerTool) => void;
    onAddLayer: (event: React.MouseEvent<HTMLElement>) => void;
}

// Everything that can be done with the selected layer.
export const LayerMenu: React.FC<LayerMenuProps> = ({
    document,
    layers,
    tool,
    onChangeTool,
    onAddLayer,
}) => {
    const { selectedLayer: layer } = layers;
    if (!layer) return undefined;

    if (document.layers.length < 2) {
        return (
            <Stack sx={{ gap: 1.5 }}>
                <Button
                    startIcon={<AddIcon />}
                    aria-haspopup="menu"
                    sx={menuButtonSx}
                    onClick={onAddLayer}
                >
                    {t("add_layer")}
                </Button>
                <Typography variant="small" sx={{ color: "text.muted", px: 1 }}>
                    {t("add_layer_hint")}
                </Typography>
            </Stack>
        );
    }

    return (
        <Stack sx={{ gap: 2 }}>
            <ToggleButtonGroup
                exclusive
                fullWidth
                value={tool.type}
                sx={toolButtonsSx}
                onChange={(_, type: LayerTool["type"] | null) => {
                    if (type) onChangeTool({ ...tool, type });
                }}
            >
                <ToggleButton disableRipple value="move">
                    {t("move_layer")}
                </ToggleButton>
                <ToggleButton disableRipple value="erase">
                    {t("erase")}
                </ToggleButton>
                <ToggleButton disableRipple value="restore">
                    {t("bring_back_erased")}
                </ToggleButton>
            </ToggleButtonGroup>
            {tool.type == "move" ? (
                <ArrangeControls {...{ document, layers, layer }} />
            ) : (
                <BrushControls {...{ layers, layer, tool, onChangeTool }} />
            )}
        </Stack>
    );
};

const menuButtonSx = {
    height: 38,
    px: 1.5,
    borderRadius: "12px",
    color: "text.base",
    bgcolor: "secondary.main",
    fontSize: 14,
    fontWeight: 600,
    whiteSpace: "nowrap",
    "&:hover": { bgcolor: "secondary.dark" },
};

const toolButtonsSx = {
    p: "3px",
    borderRadius: "12px",
    bgcolor: "secondary.main",
    "& .MuiToggleButton-root": {
        height: 32,
        p: 0,
        border: 0,
        fontSize: 14,
        fontWeight: 600,
        textTransform: "none",
        color: "text.muted",
        "&&": { borderRadius: "10px" },
        "&.Mui-selected, &.Mui-selected:hover": {
            color: "text.base",
            bgcolor: "background.paper",
        },
    },
};

interface LayerControlsProps {
    layers: Layers;
    layer: Layer;
}

const ArrangeControls: React.FC<
    LayerControlsProps & { document: LayerDocument }
> = ({ document, layers, layer }) => {
    const [keepProportions, setKeepProportions] = useState(true);

    const { changeSelected } = layers;
    const { isLocked, width, height, rotation, picture } = layer;
    const { left, top } = layerBounds(layer);
    const topIndex = document.layers.length - 1;
    const index = document.layers.indexOf(layer);

    const moveTo = (index: number) => () =>
        layers.change((document) => reorderLayer(document, layer.id, index), {
            selectedID: layer.id,
        });

    const setWidth = (value: number) => {
        const width = Math.max(1, value);
        changeSelected({
            width,
            height: keepProportions
                ? (layer.height * width) / layer.width
                : layer.height,
        });
    };

    const setHeight = (value: number) => {
        const height = Math.max(1, value);
        changeSelected({
            height,
            width: keepProportions
                ? (layer.width * height) / layer.height
                : layer.width,
        });
    };

    // As small as possible, but without a gap.
    const fillPhoto = () => {
        const { image } = picture;
        const scale = Math.max(
            document.width / image.width,
            document.height / image.height,
        );
        changeSelected({
            x: document.width / 2,
            y: document.height / 2,
            width: image.width * scale,
            height: image.height * scale,
            rotation: 0,
        });
    };

    return (
        <>
            <Stack direction="row" sx={{ gap: 0.75 }}>
                {(
                    [
                        ["layer_back", VerticalAlignBottomIcon, 0],
                        ["layer_front", VerticalAlignTopIcon, topIndex],
                        ["layer_backward", ArrowDownwardIcon, index - 1],
                        ["layer_forward", ArrowUpwardIcon, index + 1],
                    ] as const
                ).map(([label, Icon, newIndex]) => (
                    <ButtonBase
                        key={label}
                        disabled={
                            newIndex == index ||
                            newIndex < 0 ||
                            newIndex > topIndex
                        }
                        sx={orderButtonSx}
                        onClick={moveTo(newIndex)}
                    >
                        <Icon sx={{ fontSize: 20 }} />
                        <Typography variant="small">{t(label)}</Typography>
                    </ButtonBase>
                ))}
            </Stack>
            {isLocked && (
                <Stack
                    direction="row"
                    sx={{ alignItems: "center", gap: 1, pl: 1 }}
                >
                    <Typography
                        variant="small"
                        sx={{ flex: 1, color: "text.muted" }}
                    >
                        {t("layer_is_locked")}
                    </Typography>
                    <Button
                        sx={menuButtonSx}
                        onClick={() => changeSelected({ isLocked: false })}
                    >
                        {t("unlock_layer")}
                    </Button>
                </Stack>
            )}
            <Stack
                inert={isLocked}
                sx={{ gap: 1.5, opacity: isLocked ? 0.4 : 1 }}
            >
                <Stack direction="row" sx={{ gap: 0.75 }}>
                    {alignments.map(([edge, label, Icon]) => (
                        <IconButton
                            key={edge}
                            aria-label={t(label)}
                            title={t(label)}
                            sx={[editorIconButtonSx, { flex: 1 }]}
                            onClick={() =>
                                changeSelected(
                                    alignLayer(document, layer, edge),
                                )
                            }
                        >
                            <Icon sx={{ fontSize: 20 }} />
                        </IconButton>
                    ))}
                </Stack>
                <Box sx={numbersSx}>
                    <NumberField
                        label={t("width_letter")}
                        title={t("width")}
                        value={width}
                        unit="px"
                        onChange={setWidth}
                    />
                    <IconButton
                        aria-label={t("keep_proportions")}
                        aria-pressed={keepProportions}
                        title={t("keep_proportions")}
                        sx={{
                            p: 0,
                            color: keepProportions
                                ? "accent.main"
                                : "text.faint",
                        }}
                        onClick={() => setKeepProportions(!keepProportions)}
                    >
                        {keepProportions ? <LinkIcon /> : <LinkOffIcon />}
                    </IconButton>
                    <NumberField
                        label={t("height_letter")}
                        title={t("height")}
                        value={height}
                        unit="px"
                        onChange={setHeight}
                    />
                    <Stack
                        direction="row"
                        sx={{ gridColumn: "1 / -1", gap: 0.75 }}
                    >
                        <Button
                            sx={[menuButtonSx, { flex: 1 }]}
                            onClick={() =>
                                changeSelected({
                                    width: picture.image.width,
                                    height: picture.image.height,
                                })
                            }
                        >
                            {t("original_size")}
                        </Button>
                        <Button
                            sx={[menuButtonSx, { flex: 1 }]}
                            onClick={fillPhoto}
                        >
                            {t("fill_photo")}
                        </Button>
                    </Stack>
                    <NumberField
                        label="X"
                        value={left}
                        unit="px"
                        onChange={(left) =>
                            changeSelected(setLayerPosition(layer, { left }))
                        }
                    />
                    <span />
                    <NumberField
                        label="Y"
                        value={top}
                        unit="px"
                        onChange={(top) =>
                            changeSelected(setLayerPosition(layer, { top }))
                        }
                    />
                    <NumberField
                        label={t("angle")}
                        value={rotation}
                        unit="°"
                        onChange={(angle) =>
                            changeSelected({
                                rotation: normalizedRotation(angle),
                            })
                        }
                    />
                    <span />
                    <Stack direction="row" sx={{ gap: 0.75 }}>
                        <IconButton
                            aria-label={t("flip_horizontally")}
                            title={t("flip_horizontally")}
                            sx={[editorIconButtonSx, { flex: 1 }]}
                            onClick={() =>
                                changeSelected({ flipX: !layer.flipX })
                            }
                        >
                            <FlipIcon sx={{ fontSize: 20 }} />
                        </IconButton>
                        <IconButton
                            aria-label={t("flip_vertically")}
                            title={t("flip_vertically")}
                            sx={[editorIconButtonSx, { flex: 1 }]}
                            onClick={() =>
                                changeSelected({ flipY: !layer.flipY })
                            }
                        >
                            <FlipIcon
                                sx={{
                                    fontSize: 20,
                                    transform: "rotate(90deg)",
                                }}
                            />
                        </IconButton>
                    </Stack>
                </Box>
            </Stack>
        </>
    );
};

// Two columns with a button between them.
const numbersSx = {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 30px minmax(0, 1fr)",
    columnGap: 0.75,
    rowGap: 1.5,
};

const orderButtonSx = {
    flex: 1,
    minWidth: 0,
    height: 54,
    flexDirection: "column",
    gap: 0.5,
    fontFamily: "inherit",
    borderRadius: "12px",
    bgcolor: "secondary.main",
    "&:hover": { bgcolor: "secondary.dark" },
    "&.Mui-disabled": { color: "action.disabled" },
    "&.Mui-focusVisible": {
        outline: "1px solid var(--mui-palette-accent-main)",
        outlineOffset: 2,
    },
};

const alignments: [LayerEdge, string, typeof AlignHorizontalLeftIcon][] = [
    ["left", "align_left", AlignHorizontalLeftIcon],
    ["center", "align_center", AlignHorizontalCenterIcon],
    ["right", "align_right", AlignHorizontalRightIcon],
    ["top", "align_top", AlignVerticalTopIcon],
    ["middle", "align_middle", AlignVerticalCenterIcon],
    ["bottom", "align_bottom", AlignVerticalBottomIcon],
];

type BrushControlsProps = LayerControlsProps &
    Pick<LayerMenuProps, "tool" | "onChangeTool">;

const BrushControls: React.FC<BrushControlsProps> = ({
    layers,
    layer: { name, strokes },
    tool,
    onChangeTool,
}) => (
    <>
        <Typography variant="small" sx={{ color: "text.muted", px: 1 }}>
            {t(tool.type == "erase" ? "erase_hint" : "bring_back_erased_hint", {
                name,
            })}
        </Typography>
        <Box sx={{ borderRadius: "20px", bgcolor: "secondary.main", py: 0.5 }}>
            <RowSlider
                label={t("brush_size")}
                value={tool.brushSize}
                min={2}
                max={300}
                step={1}
                unit=" px"
                onChange={(brushSize) => onChangeTool({ ...tool, brushSize })}
            />
            <RowSlider
                label={t("brush_softness")}
                value={tool.brushSoftness}
                min={0}
                max={100}
                step={5}
                unit="%"
                onChange={(brushSoftness) =>
                    onChangeTool({ ...tool, brushSoftness })
                }
            />
        </Box>
        <Button
            disabled={!strokes.length}
            sx={menuButtonSx}
            onClick={() => layers.changeSelected({ strokes: [] })}
        >
            {t("bring_back_all")}
        </Button>
    </>
);
