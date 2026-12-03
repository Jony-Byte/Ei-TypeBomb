"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import LearningDiagnosticCopy from "@/components/game/offline/LearningDiagnosticCopy";
import MorphDialog from "@/components/ui/MorphDialog";
import Toggle from "@/components/ui/Toggle";

type Props = {
    backgroundMusic: boolean;
    soundEffects: boolean;
    readQuestion?: boolean;
    readAnswer?: boolean;
    onReadQuestionChange?: (value: boolean) => void;
    onReadAnswerChange?: (value: boolean) => void;
    onBackgroundMusicChange: (value: boolean) => void;
    onSoundEffectsChange: (value: boolean) => void;
    getLearningDiagnostic?: () => string | null;
    studySettings?: {
        enabled: boolean; sequential: boolean; fullTest: boolean;
        onEnabledChange: (value: boolean) => void;
        onSequentialChange: (value: boolean) => void;
        onFullTestChange: (value: boolean) => void;
    };
    placement?: "inline" | "top-left";
};

export default function GameSettings({
    backgroundMusic,
    soundEffects,
    readQuestion,
    readAnswer,
    onReadQuestionChange,
    onReadAnswerChange,
    onBackgroundMusicChange,
    onSoundEffectsChange,
    placement = "inline",
    getLearningDiagnostic,
    studySettings,
}: Readonly<Props>) {
    const [showSettings, setShowSettings] = useState(false);

    return (
        <div
            className={
                placement === "top-left"
                    ? "fixed left-4 top-4 z-20 w-18"
                    : "w-20 shrink-0"
            }
        >
            <MorphDialog
                button={
                    <Button
                        onClick={() => setShowSettings(!showSettings)}
                        padding="small"
                        iconName="settings"
                        className="w-full"
                    >
                        設定
                    </Button>
                }
                title="設定"
                alignment="vertical"
                open={showSettings}
                onClose={() => setShowSettings(false)}
            >
                <div className="flex w-full items-center justify-between pl-3">
                    <div data-cursor="text">BGM</div>
                    <Toggle
                        checked={backgroundMusic}
                        onChange={onBackgroundMusicChange}
                    />
                </div>
                <div className="flex w-full items-center justify-between pl-3">
                    <div data-cursor="text">効果音</div>
                    <Toggle
                        checked={soundEffects}
                        onChange={onSoundEffectsChange}
                    />
                </div>
                {onReadQuestionChange && readQuestion !== undefined && (
                    <div className="flex w-full items-center justify-between pl-3">
                        <div data-cursor="text">読み上げ（問題）</div>
                        <Toggle
                            checked={readQuestion}
                            onChange={onReadQuestionChange}
                        />
                    </div>
                )}
                {onReadAnswerChange && readAnswer !== undefined && (
                    <div className="flex w-full items-center justify-between pl-3">
                        <div data-cursor="text">読み上げ（解答）</div>
                        <Toggle
                            checked={readAnswer}
                            onChange={onReadAnswerChange}
                        />
                    </div>
                )}
                {process.env.NEXT_PUBLIC_BETA_ENVIRONMENT === "true" && studySettings && (
                    <>
                        <div className="flex w-full items-center justify-between pl-3">
                            <div data-cursor="text">実験モード</div>
                            <Toggle checked={studySettings.enabled} onChange={studySettings.onEnabledChange} />
                        </div>
                        {studySettings.enabled && (
                            <>
                                <div className="flex w-full items-center justify-between pl-3">
                                    <div data-cursor="text">順番出題</div>
                                    <Toggle checked={studySettings.sequential} onChange={studySettings.onSequentialChange} />
                                </div>
                                <div className="flex w-full items-center justify-between pl-3">
                                    <div data-cursor="text">全単語テスト</div>
                                    <Toggle checked={studySettings.fullTest} onChange={studySettings.onFullTestChange} />
                                </div>
                            </>
                        )}
                    </>
                )}
                {process.env.NEXT_PUBLIC_BETA_ENVIRONMENT === "true" &&
                    getLearningDiagnostic && (
                        <LearningDiagnosticCopy
                            getDiagnostic={getLearningDiagnostic}
                            label="出題診断をコピー"
                        />
                    )}
                <Button
                    className="w-full"
                    variant="primary"
                    iconName="check"
                    onClick={() => setShowSettings(false)}
                >
                    完了
                </Button>
            </MorphDialog>
        </div>
    );
}
