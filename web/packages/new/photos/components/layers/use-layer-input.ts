import React, { useEffect, useEffectEvent } from "react";
import type { Layers } from "./use-layers";

interface UseLayerInputProps {
    editorRef: React.RefObject<HTMLElement | null>;
    disabled: boolean;
    layers: Layers;
    // Whether the selected layer can be moved right now.
    canArrange: boolean;
    onAddFiles: (files: File[]) => void;
}

// Everything that reaches the editor from outside: keys, dropped and pasted
// pictures. The gallery behind it would react to them too, so they end here.
export const useLayerInput = ({
    editorRef,
    disabled,
    layers,
    canArrange,
    onAddFiles,
}: UseLayerInputProps) => {
    // Menus and dialogs are not a part of the editor, and text fields have their
    // own undo.
    const isForEditor = ({ target }: Event) =>
        !disabled &&
        (target == document.body ||
            (target instanceof Element &&
                !!editorRef.current?.contains(target) &&
                !target.closest(textFields)));

    const moveSelected = (dx: number, dy: number) => {
        const layer = layers.selectedLayer!;
        layers.changeSelected({ x: layer.x + dx, y: layer.y + dy }, "move");
    };

    const runShortcut = (event: KeyboardEvent) => {
        const { key, altKey, ctrlKey, metaKey, shiftKey, target } = event;
        if (altKey) return false;
        if (ctrlKey || metaKey) {
            if (key.toLowerCase() == "z") {
                if (shiftKey) layers.redo();
                else layers.undo();
                return true;
            }
            if (key == "y" && ctrlKey) {
                layers.redo();
                return true;
            }
            return false;
        }

        if (!canArrange || !layers.selectedLayer || isArrowKeyUser(target)) {
            return false;
        }
        const distance = shiftKey ? 10 : 1;
        switch (key) {
            case "ArrowLeft":
                moveSelected(-distance, 0);
                return true;
            case "ArrowRight":
                moveSelected(distance, 0);
                return true;
            case "ArrowUp":
                moveSelected(0, -distance);
                return true;
            case "ArrowDown":
                moveSelected(0, distance);
                return true;
            case "Backspace":
            case "Delete":
                layers.removeSelected();
                return true;
            default:
                return false;
        }
    };

    const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (!isForEditor(event) || !runShortcut(event)) return;
        event.preventDefault();
        event.stopPropagation();
    });

    const handlePaste = useEffectEvent((event: ClipboardEvent) => {
        const files = picturesIn(event.clipboardData);
        if (!files.length || !isForEditor(event)) return;
        event.preventDefault();
        onAddFiles(files);
    });

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
        const onPaste = (event: ClipboardEvent) => handlePaste(event);
        window.addEventListener("keydown", onKeyDown, { capture: true });
        window.addEventListener("paste", onPaste);
        return () => {
            window.removeEventListener("keydown", onKeyDown, { capture: true });
            window.removeEventListener("paste", onPaste);
        };
    }, []);

    const keepFiles = (event: React.DragEvent) => {
        // Not for layers that are dragged to another place in the list.
        if (!event.dataTransfer.types.includes("Files")) return false;
        event.preventDefault();
        event.stopPropagation();
        return true;
    };

    return {
        onDragEnter: keepFiles,
        onDragOver: keepFiles,
        onDragLeave: keepFiles,
        onDrop: (event: React.DragEvent) => {
            if (!keepFiles(event) || disabled) return;
            const files = picturesIn(event.dataTransfer);
            if (files.length) onAddFiles(files);
        },
    };
};

const textFields =
    'input:not([type="range"], [type="checkbox"]), textarea, [contenteditable="true"]';

const isArrowKeyUser = (target: EventTarget | null) =>
    target instanceof Element &&
    !!target.closest('input, [role="tablist"], [role="combobox"]');

// Some systems don't know the type of HEIC pictures.
const picturesIn = (data: DataTransfer | null) =>
    [...(data?.files ?? [])].filter(
        ({ type, name }) =>
            type.startsWith("image/") || /\.hei[cf]$/i.test(name),
    );
