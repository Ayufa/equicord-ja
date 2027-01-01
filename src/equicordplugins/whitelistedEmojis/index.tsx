/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { addContextMenuPatch, NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { DataStore } from "@api/index";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { PlusIcon, TrashIcon } from "@components/Icons";
import { Devs } from "@utils/constants";
import definePlugin, { OptionType } from "@utils/types";
import { chooseFile, saveFile } from "@utils/web";
import { CustomEmoji, ToastVariant, UnicodeEmoji } from "@vencord/discord-types";
import { Alerts, EmojiStore, GuildStore, IconUtils, Menu, showToast as originalShowToast, useEffect, useState } from "@webpack/common";
import { JSX } from "react";

import { ContextMenuEmoji, SavedEmoji, Target } from "./types";

const DATA_COLLECTION_NAME = "whitelisted-emojis";

let cache_allowedList: ContextMenuEmoji[] = [];
const cacheListeners = new Set<() => void>();
let writeChain: Promise<unknown> = Promise.resolve();

const getAllowedList = async (): Promise<ContextMenuEmoji[]> => (await DataStore.get<ContextMenuEmoji[]>(DATA_COLLECTION_NAME)) ?? [];

function notifyCacheChange() {
    for (const listener of cacheListeners) listener();
}

function withWriteLock<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = writeChain.catch(() => undefined).then(fn);
    writeChain = next;
    return next;
}

async function setAllowedList(newList: ContextMenuEmoji[]) {
    await DataStore.set(DATA_COLLECTION_NAME, newList);
    cache_allowedList = newList;
    notifyCacheChange();
}

function isItemAllowed(item: (CustomEmoji | UnicodeEmoji)) {
    if ("uniqueName" in item) {
        return cache_allowedList.some(emoji => emoji.name === item.uniqueName);
    }
    return cache_allowedList.some(emoji => emoji.name === item.name);
}

function itemAlreadyInList(item: ContextMenuEmoji) {
    return cache_allowedList.some(emoji => emoji.name === item.name);
}

function buildSaveData(item: ContextMenuEmoji): SavedEmoji {
    const saveData: SavedEmoji = {
        type: "emoji",
        id: item.id,
        name: item.name,
        surrogates: item.surrogates,
    };

    if (!item.surrogates) {
        const emojiData = EmojiStore.getCustomEmojiById(item.id);
        if (emojiData?.guildId) {
            saveData.url = IconUtils.getEmojiURL({ id: emojiData.id, animated: !!emojiData.animated, size: 64 });
            saveData.guildId = emojiData.guildId;
            saveData.animated = emojiData.animated;
        }
    }

    return saveData;
}

function showToast(text: string, variant: ToastVariant = "success") {
    if (settings.store.disableToasts) return;
    originalShowToast({ text, variant, duration: 3000, position: "bottom" });
}

function addBulkToAllowedList(items: ContextMenuEmoji[]) {
    return withWriteLock(async () => {
        const validItemsToAdd = items.filter(item => !itemAlreadyInList(item)).map(buildSaveData);
        await setAllowedList([...cache_allowedList, ...validItemsToAdd]);

        showToast(`${validItemsToAdd.length}個の絵文字をリストに追加しました。${items.length - validItemsToAdd.length}個は既にリストにありました`);
    });
}

function removeBulkFromAllowedList(items: ContextMenuEmoji[]) {
    return withWriteLock(async () => {
        const itemsToRemove = items.filter(item => itemAlreadyInList(item));
        await setAllowedList(cache_allowedList.filter(emoji => !itemsToRemove.some(item => item.name === emoji.name)));

        showToast(`${itemsToRemove.length}個の絵文字をリストから削除しました`);
    });
}

function addToAllowedList(item: ContextMenuEmoji) {
    return withWriteLock(async () => {
        if (itemAlreadyInList(item)) {
            showToast(`「${item.name}」は既にリストにあります`, "critical");
            return;
        }

        await setAllowedList([...cache_allowedList, buildSaveData(item)]);
        showToast(`「${item.name}」をリストに追加しました`);
    });
}

function removeFromAllowedList(item: ContextMenuEmoji) {
    return withWriteLock(async () => {
        if (!itemAlreadyInList(item)) {
            showToast(`「${item.name}」はリストにありません`, "critical");
            return;
        }

        await setAllowedList(cache_allowedList.filter(emoji => emoji.name !== item.name));
        showToast(`「${item.name}」をリストから削除しました`);
    });
}

const expressionPickerPatch: NavContextMenuPatchCallback = (children, { target }: { target: Target; }) => {
    const { dataset } = target;

    if (!dataset) return;
    if (dataset.type !== "emoji") return;

    const emoji = dataset as ContextMenuEmoji;

    if ("name" in emoji) {
        children.push(buildMenuItems(emoji));
    }
};

const guildContextPatch: NavContextMenuPatchCallback = (children, { guild }: { guild: { id: string; name: string; }; }) => {
    children.push(buildGuildContextPatch(guild));
};

const buildGuildContextPatch = (guild: { id: string; name: string; }) => {
    return (
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="add-white-list-guild-emojis"
                key="add-white-list-guild-emojis"
                label="サーバーの絵文字をすべて追加"
                icon={PlusIcon}
                leadingAccessory={{ type: "icon", icon: PlusIcon }}
                action={() => {
                    const emojis = EmojiStore.getGuildEmoji(guild.id);
                    addBulkToAllowedList(emojis.map(emoji => ({
                        type: "emoji",
                        id: emoji.id,
                        name: emoji.name
                    })));
                }}
            />
            <Menu.MenuItem
                id="remove-white-list-guild-emojis"
                key="remove-white-list-guild-emojis"
                label="サーバーの絵文字をすべて削除"
                icon={TrashIcon}
                leadingAccessory={{ type: "icon", icon: TrashIcon }}
                action={() => {
                    const emojis = EmojiStore.getGuildEmoji(guild.id);
                    removeBulkFromAllowedList(emojis.map(emoji => ({
                        type: "emoji",
                        id: emoji.id,
                        name: emoji.name
                    })));
                }}
            />
        </Menu.MenuGroup>
    );
};

function buildMenuItems(emoji: ContextMenuEmoji) {
    const isInList = itemAlreadyInList(emoji);
    return (
        <>
            <Menu.MenuSeparator />
            <Menu.MenuItem
                id="white-list-emoji"
                key="white-list-emoji"
                label={isInList ? "ホワイトリストから削除" : "ホワイトリストに追加"}
                icon={isInList ? TrashIcon : PlusIcon}
                leadingAccessory={{ type: "icon", icon: isInList ? TrashIcon : PlusIcon }}
                action={() => isInList ? removeFromAllowedList(emoji) : addToAllowedList(emoji)}
            />
        </>
    );
}

function useWhitelistedEmojis(): SavedEmoji[] {
    const [, forceUpdate] = useState(0);
    useEffect(() => {
        const listener = () => forceUpdate(v => v + 1);
        cacheListeners.add(listener);
        return () => void cacheListeners.delete(listener);
    }, []);
    return cache_allowedList as SavedEmoji[];
}

const WhiteListedEmojisComponent = (): JSX.Element => {
    const whitelistedEmojis = useWhitelistedEmojis();
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

    const handleRemoveEmoji = (emoji: SavedEmoji) => removeFromAllowedList(emoji);

    const handleRemoveAllEmojis = (guildId: string) => {
        const emojisToRemove = whitelistedEmojis.filter(emoji => emoji.guildId === guildId || (guildId === "default" && !emoji.guildId));
        return removeBulkFromAllowedList(emojisToRemove);
    };

    const toggleGroupCollapse = (guildId: string) => {
        setCollapsedGroups(prev => ({
            ...prev,
            [guildId]: !prev[guildId]
        }));
    };

    const groupedEmojis = whitelistedEmojis.reduce((groups, emoji) => {
        const groupKey = emoji.guildId || "default";
        if (!groups[groupKey]) {
            groups[groupKey] = [];
        }
        groups[groupKey].push(emoji);
        return groups;
    }, {} as Record<string, SavedEmoji[]>);

    return (
        <div className="emoji-container">
            {Object.entries(groupedEmojis).map(([guildId, emojis]) => (
                <div key={guildId} className="guild-section">
                    <div className="guild-header">
                        <h3 className="guild-name" onClick={() => toggleGroupCollapse(guildId)}>
                            {guildId === "default" ? "デフォルトの絵文字" : `${GuildStore.getGuild(guildId)?.name || `Guild ${guildId}`} Emojis`}
                        </h3>
                        <Button
                            className="remove-all-button"
                            size="small"
                            color="red"
                            onClick={() => handleRemoveAllEmojis(guildId)}
                        >
                            Remove All
                        </Button>
                    </div>
                    {!collapsedGroups[guildId] && (
                        <div className="guild-emojis">
                            {emojis.map(emoji => (
                                <div key={emoji.id || emoji.name} className="emoji-item">
                                    <span className="emoji-name">{emoji.name}</span>
                                    {emoji.surrogates ? (
                                        <span className="emoji-surrogate">{emoji.surrogates}</span>
                                    ) : (
                                        <img
                                            className="emoji-image"
                                            src={IconUtils.getEmojiURL({ id: emoji.id, animated: !!emoji.animated, size: 64 })}
                                            alt={emoji.name}
                                        />
                                    )}
                                    <Button
                                        className="remove-button"
                                        size="small"
                                        color="red"
                                        onClick={() => handleRemoveEmoji(emoji)}
                                    >
                                        Remove
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ))}
            {whitelistedEmojis.length === 0 && (
                <span className="no-emoji-message">ホワイトリストに絵文字がありません</span>
            )}
        </div>
    );
};

const exportEmojis = async () => {
    const fileName = "whitelisted-emojis.json";
    const emojis = await getAllowedList();
    const json = JSON.stringify({ emojis }, null, 4);

    if (IS_WEB || IS_EQUIBOP || IS_VESKTOP) {
        saveFile(new File([json], fileName, { type: "application/json" }));
    } else {
        DiscordNative.fileManager.saveWithDialog(new TextEncoder().encode(json), fileName);
    }

    showToast("絵文字をエクスポートしました");
};

const uploadEmojis = async () => {
    let data: string;

    if (IS_WEB || IS_EQUIBOP || IS_VESKTOP) {
        const file = await chooseFile("application/json");
        if (!file) return;
        data = await file.text();
    } else {
        const [file] = await DiscordNative.fileManager.openFiles({
            filters: [
                { name: "ホワイトリスト登録済み絵文字", extensions: ["json"] },
                { name: "all", extensions: ["*"] }
            ]
        });
        if (!file) return;
        data = new TextDecoder().decode(file.data);
    }

    await importEmojis(data);
};

const importEmojis = (data: string) => withWriteLock(async () => {
    try {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.emojis)) {
            await setAllowedList(parsed.emojis);
            showToast("絵文字をインポートしました");
        } else {
            showToast("無効なJSONデータ", "critical");
        }
    } catch (err) {
        showToast(`絵文字のインポートに失敗しました: ${err}`, "critical");
    }
});

const resetEmojis = () => withWriteLock(async () => {
    await setAllowedList([]);
    showToast("絵文字をリセットしました");
});

const settings = definePluginSettings({
    defaultEmojis: {
        type: OptionType.BOOLEAN,
        description: "ホワイトリストに登録されていないデフォルトのUnicode絵文字を自動補完から隠します。",
        default: true
    },
    serverEmojis: {
        type: OptionType.BOOLEAN,
        description: "ホワイトリストに登録されていないカスタムサーバー絵文字を自動補完から隠します。",
        default: true
    },
    disableToasts: {
        type: OptionType.BOOLEAN,
        description: "絵文字の追加や削除のときにトーストを表示しません。",
        default: false
    },
    whiteListedEmojis: {
        type: OptionType.COMPONENT,
        description: "ホワイトリスト登録済み絵文字",
        component: WhiteListedEmojisComponent
    },
    exportEmojis: {
        type: OptionType.COMPONENT,
        description: "絵文字をエクスポート",
        component: () => (
            <Button onClick={exportEmojis}>絵文字をエクスポート</Button>
        )
    },
    importEmojis: {
        type: OptionType.COMPONENT,
        description: "絵文字をインポート",
        component: () => (
            <Button onClick={() =>
                Alerts.show({
                    title: "本当によろしいですか？",
                    body: "現在のホワイトリストが上書きされます。",
                    confirmText: "インポート",
                    confirmColor: "danger",
                    cancelText: "キャンセル",
                    onConfirm: uploadEmojis
                })}>
                絵文字をインポート
            </Button>
        )
    },
    resetEmojis: {
        type: OptionType.COMPONENT,
        description: "絵文字をリセット",
        component: () => (
            <Button onClick={() =>
                Alerts.show({
                    title: "本当によろしいですか？",
                    body: "ホワイトリストからすべての絵文字が削除されます。",
                    confirmText: "リセット",
                    confirmColor: "danger",
                    cancelText: "キャンセル",
                    onConfirm: resetEmojis
                })}>
                絵文字をリセット
            </Button>
        )
    }
});

export default definePlugin({
    name: "WhitelistedEmojis",
    description: "ホワイトリストに登録した絵文字以外の、すべてのメッセージ絵文字を無効化できるようにします。",
    tags: ["Chat", "Emotes"],
    authors: [Devs.creations],
    patches: [
        {
            find: "queryEmojiResults({query:",
            replacement: {
                match: /\{emojis:\{unlocked:(\i)\}\}=\i\.\i\.queryEmojiResults\(\{.{0,200}\}\);/,
                replace: "$&$1=$self.filterEmojis($1);"
            }
        }
    ],
    settings: settings,
    async start() {
        cache_allowedList = await getAllowedList();
        notifyCacheChange();
        addContextMenuPatch("expression-picker", expressionPickerPatch);
        addContextMenuPatch("guild-context", guildContextPatch);
    },
    stop() {
        removeContextMenuPatch("expression-picker", expressionPickerPatch);
        removeContextMenuPatch("guild-context", guildContextPatch);
    },
    filterEmojis(emojis: (CustomEmoji | UnicodeEmoji)[]): (CustomEmoji | UnicodeEmoji)[] {
        let result = emojis;
        if (settings.store.defaultEmojis) {
            result = result.filter(e => !("uniqueName" in e) || isItemAllowed(e));
        }
        if (settings.store.serverEmojis) {
            result = result.filter(e => "uniqueName" in e || isItemAllowed(e));
        }
        return result;
    }
});
