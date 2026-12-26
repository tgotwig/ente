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
    onRevert: () => void;
    disabled?: boolean;
    canRevert?: boolean;
    // Without the text.
    isCompact?: boolean;
}

export const OriginalControls: React.FC<OriginalControlsProps> = ({
    isShown,
    setIsShown,
    onRevert,
    disabled = false,
    canRevert = true,
    isCompact = false,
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

    const revertButtonProps = {
        disabled: disabled || !canRevert,
        onClick: onRevert,
    };

    return (
        <Stack direction="row" spacing={1}>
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
            {isCompact ? (
                <IconButton
                    aria-label={t("revert_to_original")}
                    title={t("revert_to_original")}
                    sx={editorIconButtonSx}
                    {...revertButtonProps}
                >
                    <HistoryIcon />
                </IconButton>
            ) : (
                <Button
                    startIcon={<HistoryIcon />}
                    sx={[
                        editorIconButtonSx,
                        {
                            width: "auto",
                            px: 2,
                            fontSize: 14,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                        },
                    ]}
                    {...revertButtonProps}
                >
                    {t("revert_to_original")}
                </Button>
            )}
        </Stack>
    );
};
