import RedoIcon from "@mui/icons-material/Redo";
import UndoIcon from "@mui/icons-material/Undo";
import { IconButton, Stack } from "@mui/material";
import { t } from "i18next";
import React from "react";
import { editorIconButtonSx } from "../ImageEditor.styles";
import type { Layers } from "./use-layers";

interface UndoControlsProps {
    layers: Layers;
    disabled: boolean;
}

export const UndoControls: React.FC<UndoControlsProps> = ({
    layers: { canUndo, canRedo, undo, redo },
    disabled,
}) => (
    <Stack direction="row" spacing={1}>
        <IconButton
            aria-label={t("undo")}
            title={t("undo")}
            sx={editorIconButtonSx}
            disabled={disabled || !canUndo}
            onClick={undo}
        >
            <UndoIcon />
        </IconButton>
        <IconButton
            aria-label={t("redo")}
            title={t("redo")}
            sx={editorIconButtonSx}
            disabled={disabled || !canRedo}
            onClick={redo}
        >
            <RedoIcon />
        </IconButton>
    </Stack>
);
