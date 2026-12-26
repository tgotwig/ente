import DevicesIcon from "@mui/icons-material/Devices";
import PhotoLibraryOutlinedIcon from "@mui/icons-material/PhotoLibraryOutlined";
import { ListItemIcon, ListItemText } from "@mui/material";
import { ContextMenu, ContextMenuItem } from "ente-base/components/ContextMenu";
import { t } from "i18next";
import React, { useRef } from "react";

interface AddLayerMenuProps {
    anchorEl: HTMLElement | null;
    onClose: () => void;
    onAddFiles: (files: File[]) => void;
    onAddFromEnte?: () => void;
}

export const AddLayerMenu: React.FC<AddLayerMenuProps> = ({
    anchorEl,
    onClose,
    onAddFiles,
    onAddFromEnte,
}) => {
    const inputRef = useRef<HTMLInputElement>(null);

    return (
        <>
            <ContextMenu
                anchorEl={anchorEl}
                open={!!anchorEl}
                onClose={onClose}
            >
                {onAddFromEnte && (
                    <ContextMenuItem
                        onClick={() => {
                            onClose();
                            onAddFromEnte();
                        }}
                    >
                        <ListItemIcon>
                            <PhotoLibraryOutlinedIcon sx={{ fontSize: 20 }} />
                        </ListItemIcon>
                        <ListItemText>{t("from_ente")}</ListItemText>
                    </ContextMenuItem>
                )}
                <ContextMenuItem
                    onClick={() => {
                        onClose();
                        inputRef.current?.click();
                    }}
                >
                    <ListItemIcon>
                        <DevicesIcon sx={{ fontSize: 20 }} />
                    </ListItemIcon>
                    <ListItemText>{t("from_this_device")}</ListItemText>
                </ContextMenuItem>
            </ContextMenu>
            <input
                ref={inputRef}
                type="file"
                accept="image/*,.heic,.heif"
                multiple
                hidden
                onChange={({ target }) => {
                    onAddFiles([...(target.files ?? [])]);
                    // Else the same file could not be chosen again.
                    target.value = "";
                }}
            />
        </>
    );
};
