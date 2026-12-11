/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled } from "@api/PluginManager";
import { definePluginSettings } from "@api/Settings";
import NoReplyMentionPlugin from "@plugins/noReplyMention";
import { Devs, EquicordDevs } from "@utils/constants";
import { copyWithToast, insertTextIntoChatInputBox } from "@utils/discord";
import { Logger } from "@utils/Logger";
import definePlugin, { makeRange, OptionType } from "@utils/types";
import type { Channel, Message } from "@vencord/discord-types";
import { ApplicationIntegrationType, MessageFlags } from "@vencord/discord-types/enums";
import { AuthenticationStore, Constants, EditMessageStore, FluxDispatcher, MessageActions, MessageTypeSets, PermissionsBits, PermissionStore, PinActions, RestAPI, showToast,WindowStore } from "@webpack/common";

import { AdditionalReactEmojisSetting, MAX_ADDITIONAL_REACT_EMOJIS, ReactEmojiSetting } from "./ReactEmojiSetting";

type Modifier = "NONE" | "SHIFT" | "CTRL" | "ALT" | "BACKSPACE" | "DELETE";
type ClickAction = "NONE" | "DELETE" | "COPY_LINK" | "COPY_ID" | "COPY_CONTENT" | "COPY_USER_ID" | "EDIT" | "REPLY" | "REACT" | "OPEN_THREAD" | "OPEN_TAB" | "EDIT_REPLY" | "QUOTE" | "PIN";

const logger = new Logger("MessageClickActions");
const ADDITIONAL_REACTION_DELAY_MS = 300; // discord seems to rate limit this for 300ms but that might not be constant

const actions: { label: string; value: ClickAction; }[] = [
    { label: "なし", value: "NONE" },
    { label: "削除", value: "DELETE" },
    { label: "リンクをコピー", value: "COPY_LINK" },
    { label: "IDをコピー", value: "COPY_ID" },
    { label: "内容をコピー", value: "COPY_CONTENT" },
    { label: "ユーザーIDをコピー", value: "COPY_USER_ID" },
    { label: "編集", value: "EDIT" },
    { label: "返信", value: "REPLY" },
    { label: "リアクション", value: "REACT" },
    { label: "スレッドを開く", value: "OPEN_THREAD" },
    { label: "タブを開く", value: "OPEN_TAB" }
];

const doubleClickOwnActions: { label: string; value: ClickAction; }[] = [
    { label: "なし", value: "NONE" },
    { label: "削除", value: "DELETE" },
    { label: "返信", value: "REPLY" },
    { label: "編集", value: "EDIT" },
    { label: "引用", value: "QUOTE" },
    { label: "内容をコピー", value: "COPY_CONTENT" },
    { label: "リンクをコピー", value: "COPY_LINK" },
    { label: "IDをコピー", value: "COPY_ID" },
    { label: "ユーザーIDをコピー", value: "COPY_USER_ID" },
    { label: "リアクション", value: "REACT" },
    { label: "ピン留め", value: "PIN" }
];

const doubleClickOthersActions: { label: string; value: ClickAction; }[] = [
    { label: "なし", value: "NONE" },
    { label: "削除", value: "DELETE" },
    { label: "返信", value: "REPLY" },
    { label: "引用", value: "QUOTE" },
    { label: "内容をコピー", value: "COPY_CONTENT" },
    { label: "リンクをコピー", value: "COPY_LINK" },
    { label: "IDをコピー", value: "COPY_ID" },
    { label: "ユーザーIDをコピー", value: "COPY_USER_ID" },
    { label: "リアクション", value: "REACT" },
    { label: "ピン留め", value: "PIN" }
];

const modifiers: { label: string; value: Modifier; }[] = [
    { label: "なし", value: "NONE" },
    { label: "Shift", value: "SHIFT" },
    { label: "Ctrl", value: "CTRL" },
    { label: "Alt", value: "ALT" }
];

const singleClickModifiers: { label: string; value: Modifier; }[] = [
    { label: "Backspace", value: "BACKSPACE" },
    { label: "Delete", value: "DELETE" },
    ...modifiers
];

const pressedModifiers = new Set<Modifier>();
const keydown = (e: KeyboardEvent) => {
    const mod = modifierFromKey(e);
    if (mod) pressedModifiers.add(mod);
    if (e.key === "Backspace") pressedModifiers.add("BACKSPACE");
    if (e.key === "Delete") pressedModifiers.add("DELETE");
};
const keyup = (e: KeyboardEvent) => {
    const mod = modifierFromKey(e);
    if (mod) pressedModifiers.delete(mod);
    if (e.key === "Backspace") pressedModifiers.delete("BACKSPACE");
    if (e.key === "Delete") pressedModifiers.delete("DELETE");
};
const focusChanged = () => {
    if (!WindowStore.isFocused()) {
        pressedModifiers.clear();
    }
};

let lastMouseDownTime = 0;
const onMouseDown = () => {
    const now = Date.now();

    // TODO: this logic is messy but it works so eh
    if (mouseDownCount >= 1 && now - lastMouseDownTime < settings.store.clickTimeout) {
        if (singleClickTimeout) {
            clearTimeout(singleClickTimeout);
            singleClickTimeout = null;
        }
        doubleClickDetected = true;
        secondMouseDownTime = now;
    }

    mouseDownCount++;
    lastMouseDownTime = now;
};

function modifierFromKey(e: KeyboardEvent): Modifier | null {
    if (e.key === "Shift") return "SHIFT";
    if (e.key === "Control") return "CTRL";
    if (e.key === "Alt") return "ALT";
    return null;
}

function isModifierPressed(modifier: Modifier): boolean {
    if (modifier === "NONE") return pressedModifiers.size === 0;
    return pressedModifiers.has(modifier);
}

let doubleClickTimeout: ReturnType<typeof setTimeout> | null = null;
let singleClickTimeout: ReturnType<typeof setTimeout> | null = null;
let pendingDoubleClickAction: (() => void) | null = null;
let doubleClickFired = false;

let mouseDownCount = 0;
let doubleClickDetected = false;
let secondMouseDownTime = 0;

export const settings = definePluginSettings({
    singleClickAction: {
        type: OptionType.SELECT,
        description: "シングルクリック時のアクション（自分のメッセージ）",
        options: actions,
        default: "DELETE"
    },
    singleClickModifier: {
        type: OptionType.SELECT,
        description: "シングルクリックアクションに必要な修飾キー（自分のメッセージ）",
        options: singleClickModifiers,
        default: "BACKSPACE"
    },
    singleClickOthersAction: {
        type: OptionType.SELECT,
        description: "シングルクリック時のアクション（他人のメッセージ）",
        options: actions,
        default: "DELETE"
    },
    singleClickOthersModifier: {
        type: OptionType.SELECT,
        description: "シングルクリックアクションに必要な修飾キー（他人のメッセージ）",
        options: singleClickModifiers,
        default: "BACKSPACE"
    },
    doubleClickAction: {
        type: OptionType.SELECT,
        description: "ダブルクリック時のアクション（自分のメッセージ）",
        options: doubleClickOwnActions,
        default: "EDIT"
    },
    doubleClickOthersAction: {
        type: OptionType.SELECT,
        description: "ダブルクリック時のアクション（他人のメッセージ）",
        options: doubleClickOthersActions,
        default: "REPLY"
    },
    doubleClickModifier: {
        type: OptionType.SELECT,
        description: "ダブルクリックアクションに必要な修飾キー",
        options: modifiers,
        default: "NONE"
    },
    tripleClickAction: {
        type: OptionType.SELECT,
        description: "トリプルクリック時のアクション",
        options: actions,
        default: "REACT"
    },
    tripleClickModifier: {
        type: OptionType.SELECT,
        description: "トリプルクリックアクションに必要な修飾キー",
        options: modifiers,
        default: "NONE"
    },
    reactEmoji: {
        type: OptionType.COMPONENT,
        description: "リアクションアクションに使用する絵文字。",
        component: ReactEmojiSetting,
        default: "💀"
    },
    addAdditionalReacts: {
        type: OptionType.BOOLEAN,
        description: "設定した追加のリアクション絵文字も追加します",
        default: false
    },
    additionalReactEmojis: {
        type: OptionType.COMPONENT,
        description: `React アクション使用時に追加する絵文字（カンマ/改行区切り、最大 ${MAX_ADDITIONAL_REACT_EMOJIS} 個）`,
        component: AdditionalReactEmojisSetting,
        get hidden() {
            return !settings.store.addAdditionalReacts;
        },
        default: ""
    },
    disableInDms: {
        type: OptionType.BOOLEAN,
        description: "DMですべてのクリックアクションを無効にします",
        default: false
    },
    disableInSystemDms: {
        type: OptionType.BOOLEAN,
        description: "システム DM ですべてのクリックアクションを無効にします",
        default: true
    },
    clickTimeout: {
        type: OptionType.NUMBER,
        description: "ダブルクリック/トリプルクリックを区別するタイムアウト（ミリ秒）",
        markers: makeRange(100, 500, 50),
        default: 300
    },
    doubleClickHoldThreshold: {
        type: OptionType.NUMBER,
        description: "ダブルクリックアクションの最大長押し時間（ミリ秒）。これより長く押すとテキスト選択ができます",
        markers: makeRange(50, 500, 50),
        default: 150
    },
    deferDoubleClickForTriple: {
        type: OptionType.BOOLEAN,
        description: "トリプルクリックアクションを許可するためにダブルクリックを遅延させます（オフにするとトリプルクリックが無効になります）",
        default: false
    },
    selectionHoldTimeout: {
        type: OptionType.NUMBER,
        description: "テキスト選択を許可するタイムアウト（ミリ秒）",
        markers: makeRange(100, 1000, 100),
        default: 300
    },
    quoteWithReply: {
        type: OptionType.BOOLEAN,
        description: "引用時に、メッセージへの返信も行います",
        default: true
    },
    useSelectionForQuote: {
        type: OptionType.BOOLEAN,
        description: "引用時に、選択中のテキストがあればそれを使用します",
        default: false
    }
});

function showWarning(message: string) {
    showToast({
        text: message,
        variant: "critical",
        duration: 3000
    });
}

function clearClickTimeouts() {
    if (doubleClickTimeout) {
        clearTimeout(doubleClickTimeout);
        doubleClickTimeout = null;
    }
    if (singleClickTimeout) {
        clearTimeout(singleClickTimeout);
        singleClickTimeout = null;
    }
}

function resetClickState() {
    mouseDownCount = 0;
    doubleClickDetected = false;
    secondMouseDownTime = 0;
}

function normalizeEmoji(emoji: string): string | null {
    const trimmed = emoji.trim();
    if (!trimmed) return null;

    const customMatch = trimmed.match(/^(?:<(?:(a):)?|:)?([\w-]+?)(?:~\d+)?:([0-9]+)>?$/);
    if (customMatch) {
        return `${customMatch[2]}:${customMatch[3]}`;
    }

    return trimmed;
}

function getConfiguredReactionEmojis() {
    const baseEmoji = normalizeEmoji(settings.store.reactEmoji);
    const configured = [baseEmoji];

    if (settings.store.addAdditionalReacts) {
        const extra = settings.store.additionalReactEmojis
            .split(/[\n,]/g)
            .map(normalizeEmoji)
            .filter((emoji): emoji is string => Boolean(emoji))
            .slice(0, MAX_ADDITIONAL_REACT_EMOJIS);
        configured.push(...extra);
    }

    return Array.from(new Set(configured.filter((emoji): emoji is string => Boolean(emoji))));
}

const canSend = (channel: Channel) =>
    !channel.guild_id || PermissionStore.can(PermissionsBits.SEND_MESSAGES, channel);

const canDelete = (msg: Message, channel: Channel) => {
    const myId = AuthenticationStore.getId();
    return msg.author.id === myId ||
        PermissionStore.can(PermissionsBits.MANAGE_MESSAGES, channel) ||
        msg.interactionMetadata?.authorizing_integration_owners?.[ApplicationIntegrationType.USER_INSTALL] === myId;
};

const canReply = (msg: Message) =>
    MessageTypeSets.REPLYABLE.has(msg.type) && !msg.hasFlag(MessageFlags.EPHEMERAL);

async function toggleReaction(channelId: string, messageId: string, emoji: string, channel: Channel, msg: Message) {
    const emojiParam = normalizeEmoji(emoji);
    if (!emojiParam) return;

    if (channel.guild_id && (!PermissionStore.can(PermissionsBits.ADD_REACTIONS, channel) || !PermissionStore.can(PermissionsBits.READ_MESSAGE_HISTORY, channel))) {
        showWarning("リアクションできません：権限がありません");
        return;
    }

    const hasReacted = msg.reactions?.some(r => {
        const reactionEmoji = r.emoji.id
            ? `${r.emoji.name}:${r.emoji.id}`
            : r.emoji.name;
        return r.me && reactionEmoji === emojiParam;
    });

    try {
        if (hasReacted) {
            await RestAPI.del({
                url: Constants.Endpoints.REACTION(channelId, messageId, emojiParam, "@me")
            });
        } else {
            await RestAPI.put({
                url: Constants.Endpoints.REACTION(channelId, messageId, emojiParam, "@me")
            });
        }
    } catch (e) {
        logger.error("Failed to toggle reaction:", e);
    }
}

async function addReaction(channelId: string, messageId: string, emoji: string, channel: Channel) {
    const emojiParam = normalizeEmoji(emoji);
    if (!emojiParam) return;

    if (channel.guild_id && (!PermissionStore.can(PermissionsBits.ADD_REACTIONS, channel) || !PermissionStore.can(PermissionsBits.READ_MESSAGE_HISTORY, channel))) {
        showWarning("リアクションできません：権限がありません");
        return;
    }

    try {
        await RestAPI.put({
            url: Constants.Endpoints.REACTION(channelId, messageId, emojiParam, "@me")
        });
    } catch (e) {
        logger.error("Failed to add reaction:", e);
    }
}

async function reactWithConfiguredEmojis(channel: Channel, msg: Message) {
    const [primaryEmoji, ...additionalEmojis] = getConfiguredReactionEmojis();
    if (!primaryEmoji) return;

    await toggleReaction(channel.id, msg.id, primaryEmoji, channel, msg);

    for (const emoji of additionalEmojis) {
        await new Promise<void>(resolve => setTimeout(resolve, ADDITIONAL_REACTION_DELAY_MS));
        await addReaction(channel.id, msg.id, emoji, channel);
    }
}

function getMessageLink(msg: Message, channel: Channel) {
    const guildId = channel.guild_id ?? "@me";
    return `${window.location.origin}/channels/${guildId}/${channel.id}/${msg.id}`;
}

function copyLink(msg: Message, channel: Channel) {
    copyWithToast(getMessageLink(msg, channel), "Link copied!");
}

function togglePin(channel: Channel, msg: Message) {
    if (!PermissionStore.can(PermissionsBits.MANAGE_MESSAGES, channel)) {
        showWarning("ピン留めできません：権限がありません");
        return;
    }

    if (msg.pinned) {
        PinActions.unpinMessage(channel, msg.id);
    } else {
        PinActions.pinMessage(channel, msg.id);
    }
}

function quoteMessage(channel: Channel, msg: Message, isShiftPress: boolean) {
    if (!canReply(msg)) {
        showWarning("このメッセージタイプは引用できません");
        return;
    }

    let { content } = msg;
    if (settings.store.useSelectionForQuote) {
        const selection = window.getSelection()?.toString().trim();
        if (selection && msg.content?.includes(selection)) {
            content = selection;
        }
    }
    if (!content) return;

    const quoteText = content.split("\n").map(line => `> ${line}`).join("\n") + "\n";

    insertTextIntoChatInputBox(quoteText);

    if (settings.store.quoteWithReply) {
        FluxDispatcher.dispatch({
            type: "CREATE_PENDING_REPLY",
            channel,
            message: msg,
            shouldMention: isPluginEnabled(NoReplyMentionPlugin.name)
                ? NoReplyMentionPlugin.shouldMention(msg, isShiftPress)
                : false,
            showMentionToggle: isPluginEnabled(NoReplyMentionPlugin.name)
                ? NoReplyMentionPlugin.showMentionToggle(!channel.isPrivate?.(), channel, msg)
                : !channel.isPrivate?.()
        });
    }
}

function openInNewTab(msg: Message, channel: Channel) {
    VencordNative.native.openExternal(getMessageLink(msg, channel));
}

function openInThread(msg: Message, channel: Channel) {
    FluxDispatcher.dispatch({
        type: "OPEN_THREAD_FLOW_MODAL",
        channelId: channel.id,
        messageId: msg.id
    });
}

async function executeAction(
    action: ClickAction,
    msg: Message,
    channel: Channel,
    event: MouseEvent,
    triggerModifier: Modifier = "NONE"
) {
    const myId = AuthenticationStore.getId();
    const isMe = msg.author.id === myId;

    switch (action) {
        case "DELETE":
            if (!canDelete(msg, channel)) return;

            if (msg.deleted) {
                FluxDispatcher.dispatch({
                    type: "MESSAGE_DELETE",
                    channelId: channel.id,
                    id: msg.id,
                    mlDeleted: true
                });
            } else {
                MessageActions.deleteMessage(channel.id, msg.id);
            }
            event.preventDefault();
            break;

        case "COPY_LINK":
            copyLink(msg, channel);
            event.preventDefault();
            break;

        case "COPY_ID":
            copyWithToast(msg.id, "Message ID copied!");
            event.preventDefault();
            break;

        case "COPY_CONTENT":
            copyWithToast(msg.content || "", "Message content copied!");
            event.preventDefault();
            break;

        case "COPY_USER_ID":
            copyWithToast(msg.author.id, "User ID copied!");
            event.preventDefault();
            break;

        case "EDIT":
            if (!isMe) return;
            if (EditMessageStore.isEditing(channel.id, msg.id) || msg.state !== "SENT") return;
            MessageActions.startEditMessage(channel.id, msg.id, msg.content);
            event.preventDefault();
            break;

        case "REPLY":
            if (!canReply(msg)) return;
            if (!canSend(channel)) return;

            const isShiftPress = event.shiftKey && triggerModifier !== "SHIFT";
            const shouldMention = isPluginEnabled(NoReplyMentionPlugin.name)
                ? NoReplyMentionPlugin.shouldMention(msg, isShiftPress)
                : !isShiftPress;

            FluxDispatcher.dispatch({
                type: "CREATE_PENDING_REPLY",
                channel,
                message: msg,
                shouldMention,
                showMentionToggle: isPluginEnabled(NoReplyMentionPlugin.name)
                    ? NoReplyMentionPlugin.showMentionToggle(channel.guild_id !== null, channel, msg)
                    : channel.guild_id !== null
            });
            event.preventDefault();
            break;

        case "EDIT_REPLY":
            if (isMe) {
                if (EditMessageStore.isEditing(channel.id, msg.id) || msg.state !== "SENT") return;
                MessageActions.startEditMessage(channel.id, msg.id, msg.content);
            } else {
                if (!canReply(msg)) return;
                if (!canSend(channel)) return;

                const shouldMentionReply = isPluginEnabled(NoReplyMentionPlugin.name)
                    ? NoReplyMentionPlugin.shouldMention(msg, false)
                    : true;

                FluxDispatcher.dispatch({
                    type: "CREATE_PENDING_REPLY",
                    channel,
                    message: msg,
                    shouldMention: shouldMentionReply,
                    showMentionToggle: isPluginEnabled(NoReplyMentionPlugin.name)
                        ? NoReplyMentionPlugin.showMentionToggle(channel.guild_id !== null, channel, msg)
                        : channel.guild_id !== null
                });
            }
            event.preventDefault();
            break;

        case "QUOTE":
            quoteMessage(channel, msg, event.shiftKey && triggerModifier !== "SHIFT");
            event.preventDefault();
            break;

        case "PIN":
            togglePin(channel, msg);
            event.preventDefault();
            break;

        case "REACT":
            await reactWithConfiguredEmojis(channel, msg);
            event.preventDefault();
            break;

        case "OPEN_THREAD":
            openInThread(msg, channel);
            event.preventDefault();
            break;

        case "OPEN_TAB":
            openInNewTab(msg, channel);
            event.preventDefault();
            break;

        case "NONE":
            break;
    }
}

export default definePlugin({
    name: "MessageClickActions",
    description: "メッセージのクリックアクションをカスタマイズします。",
    tags: ["Chat", "Shortcuts"],
    authors: [Devs.Ven, EquicordDevs.keircn, EquicordDevs.ZcraftElite, EquicordDevs.omaw],
    isModified: true,

    settings,

    start() {
        document.addEventListener("keydown", keydown);
        document.addEventListener("keyup", keyup);
        document.addEventListener("mousedown", onMouseDown);
        WindowStore.addChangeListener(focusChanged);
    },

    stop() {
        document.removeEventListener("keydown", keydown);
        document.removeEventListener("keyup", keyup);
        document.removeEventListener("mousedown", onMouseDown);
        WindowStore.removeChangeListener(focusChanged);

        clearClickTimeouts();
        pendingDoubleClickAction = null;
        resetClickState();
    },

    onMessageClick(msg, channel, event) {
        let target = event.target as HTMLElement;
        if (target.nodeType === Node.TEXT_NODE) target = target.parentElement as HTMLElement;

        const myId = AuthenticationStore.getId();
        const isMe = msg.author.id === myId;
        const isDM = channel.isDM();
        const isSystemDM = channel.isSystemDM();

        if ((settings.store.disableInDms && isDM) || (settings.store.disableInSystemDms && isSystemDM)) return;

        const singleClickAction = isMe
            ? (settings.store.singleClickAction as ClickAction)
            : (settings.store.singleClickOthersAction as ClickAction);
        const doubleClickAction = isMe
            ? (settings.store.doubleClickAction as ClickAction)
            : (settings.store.doubleClickOthersAction as ClickAction);
        const tripleClickAction = settings.store.tripleClickAction as ClickAction;

        const singleClickModifier = isMe
            ? (settings.store.singleClickModifier as Modifier)
            : (settings.store.singleClickOthersModifier as Modifier);
        const doubleClickModifier = settings.store.doubleClickModifier as Modifier;
        const tripleClickModifier = settings.store.tripleClickModifier as Modifier;

        const isSingleClick = event.detail === 1 && event.button === 0;
        const isDoubleClick = event.detail === 2;
        const isTripleClick = event.detail === 3;

        if (Date.now() - lastMouseDownTime > settings.store.selectionHoldTimeout) {
            pressedModifiers.clear();
            resetClickState();
            return;
        }

        if (singleClickTimeout) {
            clearTimeout(singleClickTimeout);
            singleClickTimeout = null;
        }

        if (isTripleClick) {
            if (!settings.store.deferDoubleClickForTriple) {
                resetClickState();
                return;
            }
            if (doubleClickTimeout) {
                clearTimeout(doubleClickTimeout);
                doubleClickTimeout = null;
                pendingDoubleClickAction = null;
            }

            if (isModifierPressed(tripleClickModifier) && tripleClickAction !== "NONE") {
                executeAction(tripleClickAction, msg, channel, event, tripleClickModifier);
                pressedModifiers.clear();
            }
            doubleClickFired = false;
            resetClickState();
            return;
        }

        const canDoubleClick = (isModifierPressed(doubleClickModifier) || doubleClickModifier === "NONE") && doubleClickAction !== "NONE";
        const canTripleClick =
            settings.store.deferDoubleClickForTriple &&
            isModifierPressed(tripleClickModifier) &&
            tripleClickAction !== "NONE";
        const shouldDeferDoubleClick =
            canDoubleClick &&
            canTripleClick &&
            doubleClickModifier === tripleClickModifier;

        if (isDoubleClick) {
            doubleClickFired = true;

            if (singleClickTimeout) {
                clearTimeout(singleClickTimeout);
                singleClickTimeout = null;
            }

            const isQuickDoubleClick = !doubleClickDetected || (Date.now() - secondMouseDownTime < settings.store.doubleClickHoldThreshold);
            const executeDoubleClick = () => {
                if (!canSend(channel)) return;
                if (msg.deleted === true) return;
                if (canDoubleClick && isQuickDoubleClick) {
                    executeAction(doubleClickAction, msg, channel, event, doubleClickModifier);
                    pressedModifiers.clear();
                }
            };

            if (shouldDeferDoubleClick) {
                if (doubleClickTimeout) {
                    clearTimeout(doubleClickTimeout);
                }
                pendingDoubleClickAction = executeDoubleClick;
                doubleClickTimeout = setTimeout(() => {
                    pendingDoubleClickAction?.();
                    pendingDoubleClickAction = null;
                    doubleClickTimeout = null;
                }, settings.store.clickTimeout);
            } else {
                executeDoubleClick();
            }

            if (isQuickDoubleClick) {
                event.preventDefault();
            }

            resetClickState();
            return;
        }

        if (isSingleClick) {
            doubleClickFired = false;

            const executeSingleClick = () => {
                if (!doubleClickFired && !doubleClickDetected && isModifierPressed(singleClickModifier) && singleClickAction !== "NONE") {
                    executeAction(singleClickAction, msg, channel, event, singleClickModifier);
                    pressedModifiers.clear();
                }
                resetClickState();
            };

            const canDoubleClickWithCurrentModifier =
                doubleClickAction !== "NONE" &&
                (doubleClickModifier === "NONE" || isModifierPressed(doubleClickModifier));
            if (canDoubleClickWithCurrentModifier && singleClickModifier === "NONE") {
                singleClickTimeout = setTimeout(() => {
                    executeSingleClick();
                    singleClickTimeout = null;
                }, settings.store.clickTimeout);
            } else {
                executeSingleClick();
            }
        }
    },
});
