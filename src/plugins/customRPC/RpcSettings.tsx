/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./settings.css";

import { isPluginEnabled } from "@api/PluginManager";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { PlusIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { resolveError } from "@components/settings/tabs/plugins/components/Common";
import { debounce } from "@shared/debounce";
import { classNameFactory } from "@utils/css";
import { confirmAction } from "@utils/discord";
import { ActivityType } from "@vencord/discord-types/enums";
import { Select, TextInput, useState } from "@webpack/common";

import CustomRPCPlugin, { ActivityConfig, ActivityPreview, RpcProfile, selectedProfile, selectProfile, setRpc, settings, TimestampMode } from ".";

const cl = classNameFactory("vc-customRPC-settings-");

type SettingsKey = keyof ActivityConfig;

interface TextOption<T> {
    settingsKey: SettingsKey;
    label: string;
    disabled?: boolean;
    transform?: (value: string) => T;
    isValid?: (value: T) => true | string;
}

interface SelectOption<T> {
    settingsKey: SettingsKey;
    label: string;
    disabled?: boolean;
    options: { label: string; value: T; default?: boolean; }[];
}

const makeValidator = (maxLength: number, isRequired = false) => (value: string) => {
    if (isRequired && !value) return "この項目は必須です。";
    if (value.length > maxLength) return `${maxLength} 文字以内で入力してください。`;
    return true;
};

const maxLength128 = makeValidator(128);

function isAppIdValid(value: string) {
    if (value && !/^\d{16,21}$/.test(value)) {
        return "有効な Discord ID を入力してください。";
    }
    return true;
}

const updateRPC = debounce(() => {
    if (isPluginEnabled(CustomRPCPlugin.name)) {
        setRpc();
    }
});

function editProfile(changes: Partial<RpcProfile>) {
    const selected = selectedProfile()!;
    settings.store.profiles = settings.plain.profiles!.map(profile =>
        profile.id === selected.id ? { ...profile, ...changes } : profile
    );
    updateRPC();
}

function isStreamLinkValid(value: string) {
    if (!/https?:\/\/(www\.)?(twitch\.tv|youtube\.com)\/\w+/.test(value)) return "配信リンクには有効な URL を入力してください。";
    if (value && value.length > 512) return "配信リンクは512文字以内で入力してください。";
    return true;
}

function parseNumber(value: string) {
    return value ? parseInt(value, 10) : 0;
}

function isNumberValid(value: number) {
    if (isNaN(value)) return "数値を入力してください。";
    if (value < 0) return "正の数値を入力してください。";
    return true;
}

function isUrlValid(value: string) {
    if (value && !/^https?:\/\/.+/.test(value)) return "有効な URL を入力してください。";
    return true;
}

function isImageKeyValid(value: string) {
    if (/https?:\/\/(cdn|media)\.discordapp\.(com|net)\//.test(value)) return "Discord のリンクは使えません。代わりに Imgur の画像リンクを使ってください。";
    if (/https?:\/\/(?!i\.)?imgur\.com\//.test(value)) return "Imgur のリンクは画像への直接リンクにしてください（例: https://i.imgur.com/...）。画像を右クリックして「画像アドレスをコピー」を選んでください";
    if (/https?:\/\/(?!media\.)?tenor\.com\//.test(value)) return "Tenor のリンクは画像への直接リンクにしてください（例: https://media.tenor.com/...）。GIF を右クリックして「画像アドレスをコピー」を選んでください";
    return true;
}

function PairSetting<T>(props: { data: [TextOption<T>, TextOption<T>]; }) {
    const [left, right] = props.data;

    return (
        <div className={cl("pair")}>
            <SingleSetting {...left} />
            <SingleSetting {...right} />
        </div>
    );
}

function SingleSetting<T>({ settingsKey, label, disabled, isValid, transform }: TextOption<T>) {
    const [state, setState] = useState(selectedProfile()![settingsKey] ?? "");
    const [error, setError] = useState<string | null>(null);

    function handleChange(newValue: any) {
        if (transform) newValue = transform(newValue);

        const valid = isValid?.(newValue) ?? true;

        setState(newValue);
        setError(resolveError(valid));

        if (valid === true) {
            editProfile({ [settingsKey]: newValue });
        }
    }

    return (
        <div className={cl("single", { disabled })}>
            <Heading>{label}</Heading>
            <TextInput
                type="text"
                placeholder={"値を入力"}
                value={state}
                onChange={handleChange}
                disabled={disabled}
            />
            {error && <Paragraph className={cl("error")}>{error}</Paragraph>}
        </div>
    );
}

function SelectSetting<T>({ settingsKey, label, options, disabled }: SelectOption<T>) {
    return (
        <div className={cl("single", { disabled })}>
            <Heading>{label}</Heading>
            <Select
                placeholder={"選択してください"}
                options={options}
                maxVisibleItems={5}
                closeOnSelect={true}
                select={v => {
                    editProfile({ [settingsKey]: v });
                }}
                isSelected={v => v === selectedProfile()![settingsKey]}
                serialize={v => String(v)}
                isDisabled={disabled}
            />
        </div>
    );
}

export function RPCSettings() {
    const { profiles = [] } = settings.use(["profiles", "selectedProfileId"]);
    const profile = selectedProfile();

    function addProfile() {
        const id = crypto.randomUUID();
        const newProfile = { id, label: "新しいプロフィール" };
        settings.store.profiles = [...(settings.plain.profiles ?? []), newProfile];
        selectProfile(id);
    }

    function deleteProfile(target: RpcProfile) {
        confirmAction({
            title: "プロフィールを削除",
            subtitle: `「${target.label}」を削除しますか？`,
            confirmText: "削除",
            onConfirm() {
                settings.store.profiles = settings.plain.profiles!.filter(p => p.id !== target.id);
                selectProfile(selectedProfile()?.id);
            }
        });
    }

    return (
        <div className={cl("root")}>
            <Heading>プロフィール</Heading>
            <Select
                placeholder="プロフィールを選択"
                options={[
                    ...profiles.map(p => ({ label: p.label || "名前のないプロフィール", value: p.id })),
                    { label: "プロフィールを追加", value: "add" }
                ]}
                renderOptionLabel={({ label, value }) => value === "add"
                    ? <Flex alignItems="center" gap=".5em"><PlusIcon width={16} height={16} />{label}</Flex>
                    : label
                }
                select={id => {
                    if (id === "add") {
                        addProfile();
                    } else {
                        selectProfile(id);
                    }
                }}
                isSelected={id => id === profile?.id}
                serialize={id => id}
                closeOnSelect
            />
            {profile && (
                <Card key={profile.id} className={cl("root")} defaultPadding>
                    <Heading>プロフィール名</Heading>
                    <TextInput value={profile.label} onChange={label => editProfile({ label })} />

                    <ActivityPreview profile={profile} />
                    <ActivityEditor profile={profile} />

                    <Button variant="dangerSecondary" onClick={() => deleteProfile(profile)}>
                        プロフィールを削除
                    </Button>
                </Card>
            )}
        </div>
    );
}

function ActivityEditor({ profile: s }: { profile: RpcProfile; }) {
    return (
        <div className={cl("root")}>
            <SelectSetting
                settingsKey="type"
                label="アクティビティの種類"
                options={[
                    {
                        label: "プレイ中",
                        value: ActivityType.PLAYING,
                        default: true
                    },
                    {
                        label: "配信中",
                        value: ActivityType.STREAMING
                    },
                    {
                        label: "聴いている",
                        value: ActivityType.LISTENING
                    },
                    {
                        label: "視聴中",
                        value: ActivityType.WATCHING
                    },
                    {
                        label: "対戦中",
                        value: ActivityType.COMPETING
                    }
                ]}
            />

            <PairSetting data={[
                { settingsKey: "appID", label: "アプリケーション ID（任意）", isValid: isAppIdValid },
                { settingsKey: "appName", label: "アプリケーション名", isValid: makeValidator(128, true) },
            ]} />

            <PairSetting data={[
                { settingsKey: "details", label: "詳細（1行目）", isValid: maxLength128 },
                { settingsKey: "detailsURL", label: "詳細 URL", isValid: isUrlValid },
            ]} />

            <PairSetting data={[
                { settingsKey: "state", label: "状態（2行目）", isValid: maxLength128 },
                { settingsKey: "stateURL", label: "状態 URL", isValid: isUrlValid },
            ]} />

            <SingleSetting
                settingsKey="streamLink"
                label="配信リンク（Twitch または YouTube、アクティビティの種類が配信中の場合のみ）"
                disabled={s.type !== ActivityType.STREAMING}
                isValid={isStreamLinkValid}
            />

            <PairSetting data={[
                {
                    settingsKey: "partySize",
                    label: "パーティー人数",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.type !== ActivityType.PLAYING,
                },
                {
                    settingsKey: "partyMaxSize",
                    label: "パーティー最大人数",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.type !== ActivityType.PLAYING,
                },
            ]} />

            <Divider />

            <PairSetting data={[
                { settingsKey: "imageBig", label: "大きい画像の URL/キー", isValid: isImageKeyValid },
                { settingsKey: "imageBigTooltip", label: "大きい画像のテキスト", isValid: maxLength128 },
            ]} />
            <SingleSetting settingsKey="imageBigURL" label="大きい画像のクリック先 URL" isValid={isUrlValid} />

            <PairSetting data={[
                { settingsKey: "imageSmall", label: "小さい画像の URL/キー", isValid: isImageKeyValid },
                { settingsKey: "imageSmallTooltip", label: "小さい画像のテキスト", isValid: maxLength128 },
            ]} />
            <SingleSetting settingsKey="imageSmallURL" label="小さい画像のクリック先 URL" isValid={isUrlValid} />

            <Divider />

            <PairSetting data={[
                { settingsKey: "buttonOneText", label: "ボタン1のテキスト", isValid: makeValidator(31) },
                { settingsKey: "buttonOneURL", label: "ボタン1の URL", isValid: isUrlValid },
            ]} />
            <PairSetting data={[
                { settingsKey: "buttonTwoText", label: "ボタン2のテキスト", isValid: makeValidator(31) },
                { settingsKey: "buttonTwoURL", label: "ボタン2の URL", isValid: isUrlValid },
            ]} />

            <Divider />

            <SelectSetting
                settingsKey="timestampMode"
                label="タイムスタンプモード"
                options={[
                    {
                        label: "なし",
                        value: TimestampMode.NONE,
                        default: true
                    },
                    {
                        label: "Discord を開いてから",
                        value: TimestampMode.NOW
                    },
                    {
                        label: "現在の時刻と同じ（24時間経ってもリセットされません）",
                        value: TimestampMode.TIME
                    },
                    {
                        label: "カスタム",
                        value: TimestampMode.CUSTOM
                    }
                ]}
            />

            <PairSetting data={[
                {
                    settingsKey: "startTime",
                    label: "開始タイムスタンプ（ミリ秒）",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.timestampMode !== TimestampMode.CUSTOM,
                },
                {
                    settingsKey: "endTime",
                    label: "終了タイムスタンプ（ミリ秒）",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.timestampMode !== TimestampMode.CUSTOM,
                },
            ]} />
        </div>
    );
}
