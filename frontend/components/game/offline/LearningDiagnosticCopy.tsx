"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";

type Props = {
    getDiagnostic: () => string | null;
    label: string;
};

export default function LearningDiagnosticCopy({ getDiagnostic, label }: Props) {
    const [feedback, setFeedback] = useState<{ copied: boolean; message: string } | null>(null);
    const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => () => clearTimeout(resetTimer.current), []);

    const copy = async () => {
        try {
            const json = getDiagnostic();
            if (json) {
                await navigator.clipboard.writeText(json);
                setFeedback({ copied: true, message: "出題診断をコピーしました。" });
            } else {
                setFeedback({ copied: false, message: "コピーできる出題診断がまだありません。" });
            }
        } catch {
            setFeedback({
                copied: false,
                message: "コピーできませんでした。ブラウザの権限を確認して再試行してください。",
            });
        } finally {
            clearTimeout(resetTimer.current);
            resetTimer.current = setTimeout(() => setFeedback(null), 3000);
        }
    };

    return (
        <>
            <Button
                className="w-full"
                onClick={copy}
                iconName={feedback === null ? "clipboardPen" : feedback.copied ? "check" : "x"}
            >
                {label}
            </Button>
            <p role="status" className="sr-only">{feedback?.message}</p>
        </>
    );
}
