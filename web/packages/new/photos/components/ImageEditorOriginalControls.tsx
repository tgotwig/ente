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

    const handlePress = () => {
        pressRef.current = { time: Date.now(), wasShown: isShown };
        setIsShown(true);
    };

    const handleLeave = () => {
        if (pressRef.current) setIsShown(false);
        pressRef.current = undefined;
    };

    // Clicks from the keyboard come without a press.
    const handleClick = () => {
        const { time, wasShown } = pressRef.current ?? {
            time: Date.now(),
            wasShown: isShown,
        };
        pressRef.current = undefined;
        setIsShown(!wasShown && Date.now() - time < holdDurationMs);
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
                onPointerLeave={handleLeave}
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
