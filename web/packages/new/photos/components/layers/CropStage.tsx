import { Box } from "@mui/material";
import { t } from "i18next";
import React, { useLayoutEffect, useRef, useState } from "react";
import { moveCrop, resizeCrop, uncroppedArea } from "./crop";
import { cropDocument, type LayerDocument } from "./document";
import { FrameHandle } from "./FrameHandle";
import { frameHandles, type Area, type Point } from "./geometry";
import type { Layers } from "./use-layers";

interface CropStageProps {
    document: LayerDocument;
    layers: Layers;
    disabled: boolean;
}

interface Drag {
    // Everything as it was at the start.
    document: LayerDocument;
    limits: Area;
    scale: number;
    pointer: Point;
    // The whole frame is moved if there is none.
    handle?: Point;
}

// The distance of the photo to the edges of the stage, in pixels on the screen.
const margin = 8;
const minFrameSize = 32;

// Lies on top of the uncropped photo in the editor, to choose the part of it that
// stays.
export const CropStage: React.FC<CropStageProps> = ({
    document,
    layers,
    disabled,
}) => {
    const stageRef = useRef<SVGSVGElement>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const dragRef = useRef<Drag | undefined>(undefined);

    useLayoutEffect(() => {
        const stage = stageRef.current!;
        const measure = () => {
            const { width, height } = stage.getBoundingClientRect();
            setSize({ width, height });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(stage);
        return () => observer.disconnect();
    }, []);

    const area = uncroppedArea(document);
    const scale = Math.max(
        0,
        Math.min(
            (size.width - 2 * margin) / area.width,
            (size.height - 2 * margin) / area.height,
        ),
    );

    const photo = {
        left: (size.width - area.width * scale) / 2,
        top: (size.height - area.height * scale) / 2,
        width: area.width * scale,
        height: area.height * scale,
    };
    const frame = {
        left: photo.left - area.left * scale,
        top: photo.top - area.top * scale,
        width: document.width * scale,
        height: document.height * scale,
    };

    const handlePointerDown = (event: React.PointerEvent) => {
        const { grip } = (event.target as SVGElement).dataset;
        if (event.button || !scale || !grip) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = {
            document,
            limits: area,
            scale,
            pointer: { x: event.clientX, y: event.clientY },
            handle: grip == "move" ? undefined : frameHandles[Number(grip)],
        };
    };

    const handlePointerMove = (event: React.PointerEvent) => {
        if (!dragRef.current) return;
        const { document, limits, scale, pointer, handle } = dragRef.current;
        const crop = {
            left: 0,
            top: 0,
            width: document.width,
            height: document.height,
        };
        const distance = {
            x: (event.clientX - pointer.x) / scale,
            y: (event.clientY - pointer.y) / scale,
        };
        const newCrop = handle
            ? resizeCrop(crop, handle, distance, limits, {
                  minSize: minFrameSize / scale,
                  keepProportions: event.shiftKey,
              })
            : moveCrop(crop, distance, limits);
        layers.change(() => cropDocument(document, newCrop), { kind: "crop" });
    };

    const handlePointerEnd = () => {
        dragRef.current = undefined;
    };

    return (
        <Box
            component="svg"
            ref={stageRef}
            role="application"
            aria-label={t("crop")}
            sx={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                touchAction: "none",
                pointerEvents: disabled ? "none" : "auto",
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
        >
            <path
                d={rectanglePath(photo) + rectanglePath(frame)}
                fillRule="evenodd"
                fill="#000"
                fillOpacity={0.5}
                pointerEvents="none"
            />
            <g fill="none" pointerEvents="none">
                <path
                    d={rectanglePath(frame)}
                    stroke="#000"
                    strokeOpacity={0.4}
                    strokeWidth={3}
                />
                <path d={thirdsPath(frame)} stroke="#fff" strokeOpacity={0.5} />
                <path d={rectanglePath(frame)} stroke="#fff" />
            </g>
            <rect
                data-grip="move"
                x={frame.left}
                y={frame.top}
                width={frame.width}
                height={frame.height}
                fill="transparent"
                cursor="move"
            />
            {frameHandles.map(({ x, y }, i) => (
                <FrameHandle
                    key={i}
                    index={i}
                    position={{
                        x: frame.left + ((1 + x) / 2) * frame.width,
                        y: frame.top + ((1 + y) / 2) * frame.height,
                    }}
                />
            ))}
        </Box>
    );
};

const rectanglePath = ({ left, top, width, height }: Area) =>
    `M${left} ${top}h${width}v${height}h${-width}z`;

const thirdsPath = ({ left, top, width, height }: Area) =>
    [1 / 3, 2 / 3]
        .map(
            (part) =>
                `M${left + part * width} ${top}v${height}` +
                `M${left} ${top + part * height}h${width}`,
        )
        .join("");
