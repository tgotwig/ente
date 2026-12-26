import React from "react";
import { frameHandles, type Point } from "./geometry";

interface FrameHandleProps {
    // Its place in the list of handles, which is also in the data of the target.
    index: number;
    // On the screen.
    position: Point;
    rotation?: number;
}

// The square at a corner or an edge of a frame, to resize the frame.
export const FrameHandle: React.FC<FrameHandleProps> = ({
    index,
    position: { x, y },
    rotation = 0,
}) => (
    <g transform={`translate(${x} ${y}) rotate(${rotation})`}>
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
            data-grip={index}
            x={-11}
            y={-11}
            width={22}
            height={22}
            fill="transparent"
            cursor={resizeCursor(frameHandles[index]!, rotation)}
        />
    </g>
);

const resizeCursor = ({ x, y }: Point, rotation: number) => {
    const angle = (Math.atan2(y, x) * 180) / Math.PI + rotation;
    const cursors = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
    return cursors[((Math.round(angle / 45) % 4) + 4) % 4];
};
