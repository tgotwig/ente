import { InputBase, Stack, Typography } from "@mui/material";
import React, { useState } from "react";

interface NumberFieldProps {
    label: string;
    // The full name, if the label is only a letter.
    title?: string;
    value: number;
    unit: string;
    disabled?: boolean;
    onChange: (value: number) => void;
}

export const NumberField: React.FC<NumberFieldProps> = ({
    label,
    title,
    value,
    unit,
    disabled,
    onChange,
}) => {
    // What is typed, until it is confirmed.
    const [draft, setDraft] = useState<string>();

    const parsedDraft = draft?.trim()
        ? Number(draft.trim().replace(",", "."))
        : NaN;

    const confirm = () => {
        setDraft(undefined);
        if (Number.isFinite(parsedDraft) && parsedDraft != Math.round(value)) {
            onChange(parsedDraft);
        }
    };

    const handleKeyDown = (event: React.KeyboardEvent) => {
        switch (event.key) {
            case "Enter":
                confirm();
                break;
            case "Escape":
                setDraft(undefined);
                break;
            case "ArrowUp":
            case "ArrowDown": {
                event.preventDefault();
                const step = event.shiftKey ? 10 : 1;
                const current = Number.isFinite(parsedDraft)
                    ? parsedDraft
                    : Math.round(value);
                setDraft(undefined);
                onChange(current + (event.key == "ArrowUp" ? step : -step));
            }
        }
    };

    return (
        <Stack
            component="label"
            direction="row"
            title={title}
            sx={{
                minWidth: 0,
                height: 38,
                px: 1.5,
                gap: 1,
                alignItems: "center",
                borderRadius: "12px",
                bgcolor: "secondary.main",
                "&:focus-within": {
                    outline: "1px solid var(--mui-palette-accent-main)",
                },
            }}
        >
            <Typography variant="small" sx={{ color: "text.muted" }}>
                {label}
            </Typography>
            <InputBase
                value={draft ?? Math.round(value)}
                disabled={disabled}
                endAdornment={
                    <Typography
                        variant="small"
                        sx={{ color: "text.muted", ml: 0.5 }}
                    >
                        {unit}
                    </Typography>
                }
                slotProps={{
                    input: {
                        "aria-label": title ?? label,
                        inputMode: "decimal",
                        style: { textAlign: "right", padding: 0 },
                    },
                }}
                sx={{ flex: 1, minWidth: 0, fontSize: 14, color: "text.base" }}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={confirm}
                onKeyDown={handleKeyDown}
            />
        </Stack>
    );
};
