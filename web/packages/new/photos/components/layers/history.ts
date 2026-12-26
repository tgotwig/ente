import type { LayerDocument } from "./document";

interface Version {
    document: LayerDocument;
    selectedID: string | undefined;
}

export interface LayersState {
    current: Version | undefined;
    // The document as it was opened.
    loaded: LayerDocument | undefined;
    past: Version[];
    future: Version[];
    // Changes with the same key are one step, as long as nothing ends it.
    stepKey: string | undefined;
}

export type LayersAction =
    | { type: "load"; document: LayerDocument | undefined }
    | {
          type: "change";
          update: (document: LayerDocument) => LayerDocument;
          selectedID?: string;
          stepKey?: string;
      }
    | { type: "endStep" }
    | { type: "select"; id: string }
    | { type: "undo" }
    | { type: "redo" };

export const initialLayersState: LayersState = {
    current: undefined,
    loaded: undefined,
    past: [],
    future: [],
    stepKey: undefined,
};

const maxSteps = 200;

const withValidSelection = ({ document, selectedID }: Version): Version => ({
    document,
    selectedID: document.layers.some(({ id }) => id == selectedID)
        ? selectedID
        : document.layers.at(-1)?.id,
});

export const layersReducer = (
    state: LayersState,
    action: LayersAction,
): LayersState => {
    const { current, past, future } = state;

    if (action.type == "load") {
        const { document } = action;
        return {
            ...initialLayersState,
            loaded: document,
            current:
                document &&
                withValidSelection({ document, selectedID: undefined }),
        };
    }
    if (!current) return state;

    switch (action.type) {
        case "change": {
            const { stepKey } = action;
            const document = action.update(current.document);
            if (document == current.document) return state;
            const isSameStep = !!stepKey && stepKey == state.stepKey;
            return {
                ...state,
                current: withValidSelection({
                    document,
                    selectedID: action.selectedID ?? current.selectedID,
                }),
                past: isSameStep ? past : [...past, current].slice(-maxSteps),
                future: [],
                stepKey,
            };
        }
        case "endStep":
            return state.stepKey ? { ...state, stepKey: undefined } : state;
        case "select":
            return current.selectedID == action.id
                ? state
                : {
                      ...state,
                      current: withValidSelection({
                          ...current,
                          selectedID: action.id,
                      }),
                  };
        case "undo": {
            const previous = past.at(-1);
            if (!previous) return state;
            return {
                ...state,
                current: previous,
                past: past.slice(0, -1),
                future: [current, ...future],
                stepKey: undefined,
            };
        }
        case "redo": {
            const [next, ...rest] = future;
            if (!next) return state;
            return {
                ...state,
                current: next,
                past: [...past, current],
                future: rest,
                stepKey: undefined,
            };
        }
    }
};
