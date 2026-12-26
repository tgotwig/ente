import { useEffect, useMemo, useReducer } from "react";
import {
    insertLayer,
    removeLayer,
    updateLayer,
    type Layer,
    type LayerDocument,
} from "./document";
import { initialLayersState, layersReducer } from "./history";

export type Layers = ReturnType<typeof useLayers>;

// The layers of the photo that is open in the editor.
export const useLayers = () => {
    const [state, dispatch] = useReducer(layersReducer, initialLayersState);

    useEffect(() => {
        // Everything that happens until a button or key is released is one step.
        const endStep = () => dispatch({ type: "endStep" });
        const events = ["pointerup", "pointercancel", "keyup"];
        for (const event of events) window.addEventListener(event, endStep);
        return () => {
            for (const event of events)
                window.removeEventListener(event, endStep);
        };
    }, []);

    return useMemo(() => {
        const { current, loaded, past, future } = state;
        const document = current?.document;
        const selectedLayer = document?.layers.find(
            ({ id }) => id == current?.selectedID,
        );

        const changeLayer = (
            id: string,
            changes: Partial<Layer>,
            kind?: string,
        ) =>
            dispatch({
                type: "change",
                update: (document) => updateLayer(document, id, changes),
                stepKey: kind && `${kind} ${id}`,
            });

        return {
            document,
            selectedLayer,
            hasChanges: document != loaded,
            canUndo: past.length > 0,
            canRedo: future.length > 0,
            load: (document: LayerDocument | undefined) =>
                dispatch({ type: "load", document }),
            // Go back to the document as it was opened.
            reset: () =>
                dispatch({
                    type: "change",
                    update: (document) => loaded ?? document,
                }),
            undo: () => dispatch({ type: "undo" }),
            redo: () => dispatch({ type: "redo" }),
            select: (id: string) => dispatch({ type: "select", id }),
            // Changes of the same kind are one step for undo.
            change: (
                update: (document: LayerDocument) => LayerDocument,
                {
                    selectedID,
                    kind,
                }: { selectedID?: string; kind?: string } = {},
            ) =>
                dispatch({ type: "change", update, selectedID, stepKey: kind }),
            changeLayer,
            changeSelected: (changes: Partial<Layer>, kind?: string) => {
                if (selectedLayer) changeLayer(selectedLayer.id, changes, kind);
            },
            // Select the layer below then. The last layer has to stay.
            removeSelected: () => {
                if (!document || !selectedLayer) return;
                const { layers } = document;
                if (layers.length < 2) return;
                const { id } = selectedLayer;
                const index = layers.indexOf(selectedLayer);
                dispatch({
                    type: "change",
                    update: (document) => removeLayer(document, id),
                    selectedID: layers[index ? index - 1 : 1]!.id,
                });
            },
            // Add layers above the selected one.
            add: (layers: Layer[]) => {
                let belowID = selectedLayer?.id;
                for (const layer of layers) {
                    const id = belowID;
                    dispatch({
                        type: "change",
                        update: (document) => insertLayer(document, layer, id),
                        selectedID: layer.id,
                        stepKey: layers[0]?.id,
                    });
                    belowID = layer.id;
                }
            },
        };
    }, [state]);
};
