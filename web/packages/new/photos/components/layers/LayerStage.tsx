import { Box } from "@mui/material";
import { t } from "i18next";
import React, { useEffect, useRef, useState } from "react";
import {
    normalizedRotation,
    type Layer,
    type LayerDocument,
    type LayerStroke,
} from "./document";
import {
    framePoint,
    isInLayer,
    pointInPicture,
    resizeLayer,
    rotatePoint,
    snapLayer,
    type Guides,
    type Point,
} from "./geometry";
import type { Layers } from "./use-layers";

export interface LayerTool {
    type: "move" | LayerStroke["mode"];
    // The diameter of the brush on the screen.
    brushSize: number;
    // In percent.
    brushSoftness: number;
}

interface LayerStageProps {
    // Shows the document.
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    document: LayerDocument;
    layers: Layers;
    tool: LayerTool;
}

// What happens while the pointer moves with a pressed button.
type Gesture = (points: Point[], event: React.PointerEvent) => void;

const handles: Point[] = [
    { x: -1, y: -1 },
    { x: 0, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: 0 },
];

// All distances here are pixels on the screen.
const snapDistance = 6;
const minMoveDistance = 3;
const rotationGripDistance = 28;

// Lies on top of the photo in the editor, to move, resize, turn and erase layers
// right there.
export const LayerStage: React.FC<LayerStageProps> = ({
    canvasRef,
    document,
    layers,
    tool,
}) => {
    const { selectedLayer } = layers;
    const isBrush = tool.type != "move";

    const stageRef = useRef<SVGSVGElement>(null);
    const [photo, setPhoto] = useState({ left: 0, top: 0, scale: 0 });
    const [size, setSize] = useState({ width: 0, height: 0 });
    const gestureRef = useRef<Gesture | undefined>(undefined);
    const [guides, setGuides] = useState<Guides>({});
    const [brushPosition, setBrushPosition] = useState<Point>();

    useEffect(() => {
        const canvas = canvasRef.current;
        const stage = stageRef.current;
        if (!canvas || !stage) return;
        const measure = () => {
            const canvasBounds = canvas.getBoundingClientRect();
            const stageBounds = stage.getBoundingClientRect();
            setPhoto({
                left: canvasBounds.left - stageBounds.left,
                top: canvasBounds.top - stageBounds.top,
                scale: canvasBounds.width / document.width,
            });
            setSize({ width: stageBounds.width, height: stageBounds.height });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(canvas);
        observer.observe(stage);
        return () => observer.disconnect();
    }, [canvasRef, document.width, document.height]);

    const { scale } = photo;

    const toStage = ({ x, y }: Point): Point => ({
        x: photo.left + x * scale,
        y: photo.top + y * scale,
    });

    const positionOf = ({
        clientX,
        clientY,
    }: MouseEvent | React.MouseEvent) => {
        const { left, top } = stageRef.current!.getBoundingClientRect();
        return { x: clientX - left, y: clientY - top };
    };

    const toDocument = (event: MouseEvent | React.MouseEvent): Point => {
        const { x, y } = positionOf(event);
        return { x: (x - photo.left) / scale, y: (y - photo.top) / scale };
    };

    const move = (layer: Layer, start: Point): Gesture => {
        let isMoving = false;
        return (points, { metaKey, ctrlKey }) => {
            const point = points.at(-1)!;
            const [dx, dy] = [point.x - start.x, point.y - start.y];
            isMoving ||= Math.hypot(dx, dy) * scale >= minMoveDistance;
            if (!isMoving) return;
            const { guides, ...position } = snapLayer(
                document,
                { ...layer, x: layer.x + dx, y: layer.y + dy },
                metaKey || ctrlKey ? 0 : snapDistance / scale,
            );
            setGuides(guides);
            layers.changeLayer(layer.id, position, "move");
        };
    };

    const resize = (layer: Layer, handle: Point, start: Point): Gesture => {
        const corner = framePoint(layer, handle);
        return (points, { shiftKey }) => {
            const { x, y } = points.at(-1)!;
            const point = {
                x: corner.x + x - start.x,
                y: corner.y + y - start.y,
            };
            layers.changeLayer(
                layer.id,
                resizeLayer(layer, handle, point, !shiftKey),
                "resize",
            );
        };
    };

    const rotate = (layer: Layer, start: Point): Gesture => {
        const angleOf = ({ x, y }: Point) =>
            (Math.atan2(y - layer.y, x - layer.x) * 180) / Math.PI;
        return (points, { shiftKey }) => {
            const angle =
                layer.rotation + angleOf(points.at(-1)!) - angleOf(start);
            const step = shiftKey ? 15 : 90;
            const nearest = Math.round(angle / step) * step;
            const isNear = shiftKey || Math.abs(angle - nearest) < 2;
            layers.changeLayer(
                layer.id,
                { rotation: normalizedRotation(isNear ? nearest : angle) },
                "rotate",
            );
        };
    };

    const paint = (layer: Layer, mode: LayerStroke["mode"]): Gesture => {
        const { strokes } = layer;
        const points: number[] = [];
        const stroke = {
            mode,
            size: tool.brushSize / scale / layer.width,
            softness: tool.brushSoftness / 100,
        };
        return (newPoints) => {
            for (const point of newPoints) {
                const { x, y } = pointInPicture(layer, point);
                points.push(+x.toFixed(5), +y.toFixed(5));
            }
            layers.changeLayer(
                layer.id,
                { strokes: [...strokes, { ...stroke, points: [...points] }] },
                "paint",
            );
        };
    };

    const canMove = (layer: Layer) => layer.isVisible && !layer.isLocked;

    const startGesture = (
        event: React.PointerEvent,
        start: Point,
    ): Gesture | undefined => {
        if (tool.type != "move") {
            if (!selectedLayer?.isVisible) return undefined;
            const gesture = paint(selectedLayer, tool.type);
            gesture([start], event);
            return gesture;
        }

        const { grip } = (event.target as SVGElement).dataset;
        if (selectedLayer && grip == "rotation") {
            return rotate(selectedLayer, start);
        }
        if (selectedLayer && grip) {
            return resize(selectedLayer, handles[Number(grip)]!, start);
        }

        // The selected layer can be moved even if others are on top of it.
        const layer =
            selectedLayer &&
            canMove(selectedLayer) &&
            isInLayer(selectedLayer, start)
                ? selectedLayer
                : document.layers.findLast(
                      (layer) => canMove(layer) && isInLayer(layer, start),
                  );
        if (!layer) return undefined;
        layers.select(layer.id);
        return move(layer, start);
    };

    const handlePointerDown = (event: React.PointerEvent) => {
        if (event.button || !scale) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        gestureRef.current = startGesture(event, toDocument(event));
    };

    const handlePointerMove = (event: React.PointerEvent) => {
        if (isBrush) setBrushPosition(positionOf(event));
        if (!gestureRef.current) return;
        // Fast lines need all points, also those between two frames. Older
        // versions of Safari don't have them.
        const { nativeEvent } = event;
        const events =
            "getCoalescedEvents" in nativeEvent
                ? nativeEvent.getCoalescedEvents()
                : [];
        gestureRef.current(
            (events.length ? events : [event]).map(toDocument),
            event,
        );
    };

    const handlePointerEnd = () => {
        gestureRef.current = undefined;
        setGuides({});
    };

    const guideStart = toStage({ x: 0, y: 0 });
    const guideEnd = toStage({ x: document.width, y: document.height });

    return (
        <Box
            component="svg"
            ref={stageRef}
            role="application"
            aria-label={t("layers")}
            sx={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                touchAction: "none",
                cursor: isBrush ? "none" : "default",
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onPointerLeave={() => setBrushPosition(undefined)}
        >
            {selectedLayer && !isBrush && (
                <LayerFrame
                    layer={selectedLayer}
                    stageSize={size}
                    {...{ scale, toStage }}
                />
            )}
            {guides.x !== undefined && (
                <GuideLine
                    x1={toStage({ x: guides.x, y: 0 }).x}
                    x2={toStage({ x: guides.x, y: 0 }).x}
                    y1={guideStart.y}
                    y2={guideEnd.y}
                />
            )}
            {guides.y !== undefined && (
                <GuideLine
                    x1={guideStart.x}
                    x2={guideEnd.x}
                    y1={toStage({ x: 0, y: guides.y }).y}
                    y2={toStage({ x: 0, y: guides.y }).y}
                />
            )}
            {isBrush && brushPosition && (
                <g fill="none" pointerEvents="none">
                    <circle
                        cx={brushPosition.x}
                        cy={brushPosition.y}
                        r={tool.brushSize / 2}
                        stroke="#000"
                        strokeOpacity={0.6}
                        strokeWidth={3}
                    />
                    <circle
                        cx={brushPosition.x}
                        cy={brushPosition.y}
                        r={tool.brushSize / 2}
                        stroke="#fff"
                        strokeWidth={1.5}
                    />
                </g>
            )}
        </Box>
    );
};

const GuideLine: React.FC<React.SVGProps<SVGLineElement>> = (props) => (
    <line
        {...props}
        stroke="var(--mui-palette-accent-main)"
        strokeWidth={1}
        pointerEvents="none"
    />
);

interface LayerFrameProps {
    layer: Layer;
    scale: number;
    stageSize: { width: number; height: number };
    toStage: (point: Point) => Point;
}

const LayerFrame: React.FC<LayerFrameProps> = ({
    layer,
    scale,
    stageSize,
    toStage,
}) => {
    const { width, height, rotation, isLocked, isVisible } = layer;
    const canChange = isVisible && !isLocked;

    const corners = handles
        .filter(({ x, y }) => x && y)
        .map((corner) => toStage(framePoint(layer, corner)))
        .map(({ x, y }) => `${x},${y}`)
        .join(" ");

    // The grip for turning is above the layer, or inside if there is no space.
    const top = toStage(framePoint(layer, { x: 0, y: -1 }));
    const up = rotatePoint({ x: 0, y: -rotationGripDistance }, rotation);
    const above = { x: top.x + up.x, y: top.y + up.y };
    const isAboveVisible =
        above.x > 8 &&
        above.y > 8 &&
        above.x < stageSize.width - 8 &&
        above.y < stageSize.height - 8;
    const rotationGrip = isAboveVisible
        ? above
        : { x: top.x - up.x, y: top.y - up.y };

    return (
        <g>
            <polygon
                points={corners}
                fill="transparent"
                stroke="#000"
                strokeOpacity={0.4}
                strokeWidth={3}
                cursor={canChange ? "move" : "default"}
            />
            <polygon
                points={corners}
                fill="none"
                stroke="#fff"
                strokeWidth={1}
                strokeDasharray={canChange ? undefined : "4 4"}
                pointerEvents="none"
            />
            {canChange && (
                <>
                    <line
                        x1={top.x}
                        y1={top.y}
                        x2={rotationGrip.x}
                        y2={rotationGrip.y}
                        stroke="#fff"
                        pointerEvents="none"
                    />
                    <circle
                        cx={rotationGrip.x}
                        cy={rotationGrip.y}
                        r={6}
                        fill="#fff"
                        stroke="#000"
                        strokeOpacity={0.5}
                    />
                    <circle
                        data-grip="rotation"
                        cx={rotationGrip.x}
                        cy={rotationGrip.y}
                        r={14}
                        fill="transparent"
                        cursor="grab"
                    />
                </>
            )}
            {canChange &&
                handles.map((handle, i) => {
                    // Leave some space between the handles of a small layer.
                    if (!handle.x && width * scale < 48) return undefined;
                    if (!handle.y && height * scale < 48) return undefined;
                    const { x, y } = toStage(framePoint(layer, handle));
                    return (
                        <g
                            key={i}
                            transform={`translate(${x} ${y}) rotate(${rotation})`}
                        >
                            <rect
                                x={-4.5}
                                y={-4.5}
                                width={9}
                                height={9}
                                fill="#fff"
                                stroke="#000"
                                strokeOpacity={0.5}
                            />
                            <rect
                                data-grip={i}
                                x={-11}
                                y={-11}
                                width={22}
                                height={22}
                                fill="transparent"
                                cursor={resizeCursor(handle, rotation)}
                            />
                        </g>
                    );
                })}
        </g>
    );
};

const resizeCursor = ({ x, y }: Point, rotation: number) => {
    const angle = (Math.atan2(y, x) * 180) / Math.PI + rotation;
    const cursors = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
    return cursors[((Math.round(angle / 45) % 4) + 4) % 4];
};
