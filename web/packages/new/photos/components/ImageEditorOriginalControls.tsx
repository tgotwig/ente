import CompareIcon from "@mui/icons-material/Compare";
import HistoryIcon from "@mui/icons-material/History";
import { Button, IconButton, Stack } from "@mui/material";
import { t } from "i18next";
import { useRef } from "react";
import { editorIconButtonSx } from "./ImageEditor.styles";

// Presses longer than this show the original until the button is released.
const holdDurationMs = 300;

interface OriginalControlsProps {
    isShown: boolean;
    setIsShown: (isShown: boolean) => void;
    disabled: boolean;
    canRevert: boolean;
    onRevert: () => void;
}

export const OriginalControls: React.FC<OriginalControlsProps> = ({
    isShown,
    setIsShown,
    disabled,
    canRevert,
    onRevert,
}) => {
    const pressRef = useRef<{ time: number; wasShown: boolean } | undefined>(
        undefined,
    );

    const handlePress = (event: React.PointerEvent) => {
        if (event.button) return;
        pressRef.current = { time: Date.now(), wasShown: isShown };
        setIsShown(true);
    };

    const handleRelease = () => {
        if (!pressRef.current) return;
        const { time, wasShown } = pressRef.current;
        pressRef.current = undefined;
        setIsShown(!wasShown && Date.now() - time < holdDurationMs);
    };

    const handleCancel = () => {
        if (pressRef.current) setIsShown(false);
        pressRef.current = undefined;
    };

    const handleClick = (event: React.MouseEvent) => {
        const isFromKeyboard = !event.detail;
        if (isFromKeyboard) setIsShown(!isShown);
    };

    return (
        <Stack
            direction="row"
            spacing={1}
            sx={{
                flexShrink: 0,
                mb: 1.5,
                // Keep a distance to the window buttons of the Mac app.
                mt: "max(0px, env(titlebar-area-height, 0px) - 20px)",
            }}
        >
            <IconButton
                aria-label={t("show_original")}
                aria-pressed={isShown}
                title={t("show_original")}
                disabled={disabled}
                sx={[
                    editorIconButtonSx,
                    isShown && {
                        color: "common.white",
                        bgcolor: "accent.main",
                        "&:hover": { bgcolor: "accent.dark" },
                    },
                ]}
                onPointerDown={handlePress}
                onPointerUp={handleRelease}
                onPointerLeave={handleCancel}
                onPointerCancel={handleCancel}
                onClick={handleClick}
            >
                <CompareIcon />
            </IconButton>
            <Button
                disabled={disabled || !canRevert}
                startIcon={<HistoryIcon />}
                sx={[
                    editorIconButtonSx,
                    { width: "auto", px: 2, fontSize: 14, fontWeight: 600 },
                ]}
                onClick={onRevert}
            >
                {t("revert_to_original")}
            </Button>
        </Stack>
    );
};
