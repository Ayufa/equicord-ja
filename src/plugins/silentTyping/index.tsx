/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { plugins } from "@api/PluginManager";
import { definePluginSettings } from "@api/Settings";
import { EyeSlashIcon } from "@components/Icons";
import { openPluginModal } from "@components/settings";
import { Devs, EquicordDevs } from "@utils/constants";
import { useForceUpdater } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import { Channel } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu, MessageStore, React, SelectedChannelStore, useEffect, UserStore } from "@webpack/common";

const rerenderListeners = new Set<() => void>();

function triggerChatToggleRerender() {
    for (const listener of rerenderListeners) {
        listener();
    }
}

const settings = definePluginSettings({
    enabledGlobally: {
        type: OptionType.BOOLEAN,
        description: "自分の入力中インジケーターの機能を全体で切り替える。",
        default: true,
    },
    hideChatBoxTypingIndicators: {
        type: OptionType.BOOLEAN,
        description: "チャットバーの上に表示される他のユーザーの入力中インジケーターを非表示にします。",
        default: false,
    },
    hideMembersListTypingIndicators: {
        type: OptionType.BOOLEAN,
        description: "メンバーリストの他のユーザーの入力中インジケーターを非表示にします。",
        default: false,
    },
    hideDmListTypingIndicators: {
        type: OptionType.BOOLEAN,
        description: "DMリストの会話の入力中インジケーターを非表示にする。",
        default: false,
    },
    chatIcon: {
        type: OptionType.BOOLEAN,
        description: "その場でプラグインを変更できるアイコンをチャットバーに表示する。",
        default: true,
    },
    chatIconLeftClickAction: {
        type: OptionType.SELECT,
        description: "チャットアイコンを左クリックしたときの動作。",
        options: [
            { label: "入力中表示を全体で切り替え", value: "global" },
            { label: "入力中表示をチャンネルで切り替え", value: "channel", default: true },
            { label: "入力中表示をサーバーで切り替え", value: "guild" },
            { label: "プラグイン設定を開く", value: "settings" }
        ]
    },
    chatIconMiddleClickAction: {
        type: OptionType.SELECT,
        description: "チャットアイコンを中クリックしたときの動作。",
        options: [
            { label: "入力中表示を全体で切り替え", value: "global" },
            { label: "入力中表示をチャンネルで切り替え", value: "channel" },
            { label: "入力中表示をサーバーで切り替え", value: "guild" },
            { label: "プラグイン設定を開く", value: "settings", default: true }
        ]
    },
    chatIconRightClickAction: {
        type: OptionType.SELECT,
        description: "チャットアイコンを右クリックしたときの動作。",
        options: [
            { label: "入力中表示を全体で切り替え", value: "global", default: true },
            { label: "入力中表示をチャンネルで切り替え", value: "channel" },
            { label: "入力中表示をサーバーで切り替え", value: "guild" },
            { label: "プラグイン設定を開く", value: "settings" }
        ]
    },
    chatContextMenu: {
        type: OptionType.BOOLEAN,
        description: "チャットのコンテキストメニューに、その場でプラグイン設定を変更できるドロップダウンを表示する。",
        default: true
    },
    defaultHidden: {
        type: OptionType.BOOLEAN,
        description: "有効にすると、下の \"Disabled Locations\" に記載されていない DM／チャンネル／サーバーでは、あなたの入力中状態が他のユーザーから隠されます。無効にすると、下の \"Enabled Locations\" に記載されていない DM／チャンネル／サーバーでは、あなたの入力中状態が他のユーザーに表示されます。",
        default: true,
    },
    alwaysEnableInActiveVoiceChat: {
        type: OptionType.BOOLEAN,
        description: "接続中のボイスチャンネルで入力しているときは、常に入力中インジケーターの表示を許可する。",
        default: false
    },
    temporaryEnableThresholdServers: {
        type: OptionType.NUMBER,
        description: "サーバーのチャンネルでメッセージを送信した後、この秒数の間だけ入力中インジケーターの表示を一時的に許可する。そのチャンネルですでに入力中インジケーターが表示されている場合、この設定は効果がありません。",
        default: 0,
    },
    temporaryEnableThresholdDirectMessages: {
        type: OptionType.NUMBER,
        description: "DM またはグループ DM でメッセージを送信した後、この秒数の間だけ入力中インジケーターの表示を一時的に許可する。そのチャンネルですでに入力中インジケーターが表示されている場合、この設定は効果がありません。",
        default: 0,
    },
    enabledLocations: {
        type: OptionType.STRING,
        description: "これらの ID に対して機能を有効にする。DM ID、チャンネル ID、サーバー ID のカンマ区切りリストを受け付けます。\"Default Hidden\" が無効な場合にのみ使用されます。",
        default: "",
    },
    disabledLocations: {
        type: OptionType.STRING,
        description: "これらの ID に対して機能を無効にする。DM ID、チャンネル ID、サーバー ID のカンマ区切りリストを受け付けます。\"Default Hidden\" が有効な場合にのみ使用されます。",
        default: "",
    },
});

function toggleGlobal(): void {
    settings.store.enabledGlobally = !settings.store.enabledGlobally;
}

function toggleLocation(locationId: string, effectiveList: string[], defaultHidden: boolean): void {
    if (effectiveList.includes(locationId)) {
        effectiveList.splice(effectiveList.indexOf(locationId), 1);
    } else {
        effectiveList.push(locationId);
    }

    if (defaultHidden) {
        settings.store.disabledLocations = effectiveList.join(", ");
    } else {
        settings.store.enabledLocations = effectiveList.join(", ");
    }
}

const SilentTypingChatToggle: ChatBarButtonFactory = ({ channel, type }) => {
    const {
        enabledGlobally,
        chatIcon,
        defaultHidden,
    } = settings.use([
        "enabledGlobally",
        "chatIcon",
        "defaultHidden",
        "enabledLocations",
        "disabledLocations",
        "alwaysEnableInActiveVoiceChat",
        "temporaryEnableThresholdServers",
        "temporaryEnableThresholdDirectMessages",
        "chatIconLeftClickAction",
        "chatIconMiddleClickAction",
        "chatIconRightClickAction",
    ]);

    const forceUpdate = useForceUpdater();

    useEffect(() => {
        rerenderListeners.add(forceUpdate);

        return () => {
            rerenderListeners.delete(forceUpdate);
        };
    }, []);

    const validChat = ["normal", "sidebar"].some(x => type.analyticsName === x);

    if (!validChat || !chatIcon) return null;

    const effectiveList = getEffectiveList();
    const isLocallyDisallowed = isExplicitlyDisallowed(channel);
    const allowedLocallyImplicitly = isImplicitlyAllowed(channel);
    const location = channel.guild_id && effectiveList.includes(channel.guild_id) ? "サーバー" : effectiveList.includes(channel.id) ? "チャンネル" : "全体";

    const tooltip = enabledGlobally ? (
        allowedLocallyImplicitly === 1
            ? "接続中のボイスチャンネルのチャットでは入力中が常に表示されます"
            : allowedLocallyImplicitly === 2
                ? "最近のメッセージにより、このチャンネルでは入力中が一時的に表示されます"
                : isLocallyDisallowed
                    ? `Typing Hidden (${location})` : `Typing Visible (${location})`
    ) : "入力中は表示（全体）";

    function performAction(action: string): void {
        switch (action) {
            case "global":
                toggleGlobal();
                break;
            case "channel":
                toggleLocation(channel.id, effectiveList, defaultHidden);
                break;
            case "guild":
                channel.guild_id ? toggleLocation(channel.guild_id, effectiveList, defaultHidden) : null;
                break;
            case "settings":
                openPluginModal(plugins.SilentTyping);
                break;
        }
    }

    return (
        <ChatBarButton
            tooltip={tooltip}
            onClick={e => {
                if (e.button === 0) {
                    performAction(settings.store.chatIconLeftClickAction);
                }
            }}
            onAuxClick={e => {
                if (e.button === 1) {
                    performAction(settings.store.chatIconMiddleClickAction);
                }
            }}
            onContextMenu={e => {
                if (e.button === 2) {
                    performAction(settings.store.chatIconRightClickAction);
                }
            }}>
            <svg width="20" height="20" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style={{ scale: "1.2" }}>
                <path fill="currentColor" mask={`url(#silent-typing-msg-mask-${channel.id})`} d="M18.333 15.556H1.667a1.667 1.667 0 0 1 -1.667 -1.667v-10a1.667 1.667 0 0 1 1.667 -1.667h16.667a1.667 1.667 0 0 1 1.667 1.667v10a1.667 1.667 0 0 1 -1.667 1.667M4.444 6.25V4.861a0.417 0.417 0 0 0 -0.417 -0.417H2.639a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417H5.973a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m-11.667 3.333V8.194a0.417 0.417 0 0 0 -0.417 -0.417H4.306a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417H7.639a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m-11.667 3.333v-1.389a0.417 0.417 0 0 0 -0.417 -0.417H2.639a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m10 0v-1.389a0.417 0.417 0 0 0 -0.417 -0.417H5.973a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h8.056a0.417 0.417 0 0 0 0.417 -0.417m3.333 0v-1.389a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417" transform="translate(2, 3)" />
                {(isLocallyDisallowed && !allowedLocallyImplicitly) && (
                    <>
                        <mask id={`silent-typing-msg-mask-${channel.id}`}>
                            <path fill="#fff" d="M0 0h24v24H0Z"></path>
                            <path stroke="#000" strokeWidth="5.99068" d="M0 24 24 0" transform="translate(-2, -3)"></path>
                        </mask>
                        <path fill="var(--status-danger)" d="m21.178 1.70703 1.414 1.414L4.12103 21.593l-1.414-1.415L21.178 1.70703Z" />
                    </>
                )}
            </svg>
        </ChatBarButton>
    );
};

function SilentTypingChatIcon() {
    return (
        <svg width="20" height="20" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style={{ scale: "1.2" }}>
            <path fill="currentColor" d="M18.333 15.556H1.667a1.667 1.667 0 0 1 -1.667 -1.667v-10a1.667 1.667 0 0 1 1.667 -1.667h16.667a1.667 1.667 0 0 1 1.667 1.667v10a1.667 1.667 0 0 1 -1.667 1.667M4.444 6.25V4.861a0.417 0.417 0 0 0 -0.417 -0.417H2.639a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417H5.973a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V4.861a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V6.25a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m-11.667 3.333V8.194a0.417 0.417 0 0 0 -0.417 -0.417H4.306a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417H7.639a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m3.333 0V8.194a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V9.583a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m-11.667 3.333v-1.389a0.417 0.417 0 0 0 -0.417 -0.417H2.639a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417m10 0v-1.389a0.417 0.417 0 0 0 -0.417 -0.417H5.973a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h8.056a0.417 0.417 0 0 0 0.417 -0.417m3.333 0v-1.389a0.417 0.417 0 0 0 -0.417 -0.417h-1.389a0.417 0.417 0 0 0 -0.417 0.417V12.917a0.417 0.417 0 0 0 0.417 0.417h1.389a0.417 0.417 0 0 0 0.417 -0.417" transform="translate(2, 3)" />
        </svg>
    );
}

function getEffectiveList(): string[] {
    if (settings.store.defaultHidden) {
        if (!settings.store.disabledLocations) {
            settings.store.disabledLocations = "";
            return [];
        } else {
            return settings.store.disabledLocations.split(",").map(x => x.trim()).filter(Boolean);
        }
    } else {
        if (!settings.store.enabledLocations) {
            settings.store.enabledLocations = "";
            return [];
        } else {
            return settings.store.enabledLocations.split(",").map(x => x.trim()).filter(Boolean);
        }
    }
}

function isImplicitlyAllowed(channel: string | Channel): number {
    const resolvedChannel = typeof channel === "string" ? ChannelStore.getChannel(channel) : channel;

    if (!resolvedChannel) {
        return 0;
    }

    const connectedVoiceChannelID = SelectedChannelStore.getVoiceChannelId();
    const guildID = resolvedChannel.guild_id;

    if (settings.store.alwaysEnableInActiveVoiceChat && connectedVoiceChannelID === resolvedChannel.id) {
        return 1;
    }

    const addedThreshold = !guildID
        ? settings.store.temporaryEnableThresholdDirectMessages
        : settings.store.temporaryEnableThresholdServers;

    if (addedThreshold === 0) {
        return 0;
    }

    const lastMessage = MessageStore.getLastEditableMessage(resolvedChannel.id);
    const messageTimestamp = lastMessage?.timestamp?.getTime?.();

    if (messageTimestamp && Date.now() < messageTimestamp + (addedThreshold * 1000)) {
        return 2;
    }

    return 0;
}

function isExplicitlyDisallowed(channel: string | Channel): boolean {
    if (!settings.store.enabledGlobally) return false;

    const channelID = typeof channel === "string" ? channel : channel.id;
    const guildID = typeof channel === "string" ? ChannelStore.getChannel(channelID)?.guild_id : channel.guild_id;
    const effectiveChannels = getEffectiveList();

    if (settings.store.defaultHidden) {
        return !effectiveChannels.includes(guildID) && !effectiveChannels.includes(channelID);
    } else {
        return effectiveChannels.includes(guildID) || effectiveChannels.includes(channelID);
    }
}

const ChatBarContextCheckbox: NavContextMenuPatchCallback = children => {
    const {
        chatIcon,
        chatContextMenu,
        enabledGlobally,
        defaultHidden
    } = settings.use([
        "chatIcon",
        "chatContextMenu",
        "enabledGlobally",
        "defaultHidden",
        "hideChatBoxTypingIndicators",
        "hideMembersListTypingIndicators",
        "hideDmListTypingIndicators"
    ]);

    if (!chatContextMenu) return;

    const group = findGroupChildrenByChildId("submit-button", children as (React.ReactElement | null | undefined)[]);

    if (!group) return;

    const idx = group.findIndex(c => c?.props?.id === "submit-button");

    group.splice(idx >= 0 ? idx : 0, 0,
        <Menu.MenuItem
            id="vc-silent-typing"
            label="Silent Typing"
            icon={EyeSlashIcon}
            leadingAccessory={{ type: "icon", icon: EyeSlashIcon }}
        >
            <Menu.MenuCheckboxItem id="vc-silent-typing-enabled" label="有効" checked={enabledGlobally}
                action={() => settings.store.enabledGlobally = !settings.store.enabledGlobally} />
            <Menu.MenuCheckboxItem id="vc-silent-typing-chat-bar-indicators" label="チャットバーのインジケーター" checked={settings.store.hideChatBoxTypingIndicators}
                action={() => settings.store.hideChatBoxTypingIndicators = !settings.store.hideChatBoxTypingIndicators} />
            <Menu.MenuCheckboxItem id="vc-silent-typing-members-list-indicators" label="メンバーリストのインジケーター" checked={settings.store.hideMembersListTypingIndicators}
                action={() => settings.store.hideMembersListTypingIndicators = !settings.store.hideMembersListTypingIndicators} />
            <Menu.MenuCheckboxItem id="vc-silent-typing-dm-list-indicators" label="DMリストのインジケーター" checked={settings.store.hideDmListTypingIndicators}
                action={() => settings.store.hideDmListTypingIndicators = !settings.store.hideDmListTypingIndicators} />
            <Menu.MenuCheckboxItem id="vc-silent-typing-chat-icon" label="チャットアイコン" checked={chatIcon}
                action={() => settings.store.chatIcon = !settings.store.chatIcon} />
            <Menu.MenuCheckboxItem id="vc-silent-typing-default" label="デフォルトで非表示" checked={defaultHidden}
                action={() => settings.store.defaultHidden = !settings.store.defaultHidden} />
        </Menu.MenuItem>
    );
};

function shouldHideChatBarTypingIndicators(): boolean {
    return settings.use(["hideChatBoxTypingIndicators"]).hideChatBoxTypingIndicators;
}

function shouldHideMembersListTypingIndicators(): boolean {
    return settings.use(["hideMembersListTypingIndicators"]).hideMembersListTypingIndicators;
}

function shouldHideDmListTypingIndicators(): boolean {
    return settings.use(["hideDmListTypingIndicators"]).hideDmListTypingIndicators;
}

export default definePlugin({
    name: "SilentTyping",
    authors: [Devs.Ven, Devs.Rini, Devs.ImBanana, EquicordDevs.Etorix],
    description: "入力中であることを隠します",
    dependencies: ["CommandsAPI", "ChatInputButtonAPI"],
    tags: ["チャット", "Privacy"],
    isModified: true,
    settings,

    shouldHideChatBarTypingIndicators,
    shouldHideMembersListTypingIndicators,
    shouldHideDmListTypingIndicators,

    contextMenus: {
        "textarea-context": ChatBarContextCheckbox
    },

    chatBarButton: {
        icon: SilentTypingChatIcon,
        render: SilentTypingChatToggle
    },

    flux: {
        VOICE_STATE_UPDATES({ voiceStates }) {
            const state = voiceStates?.[0];

            if (!state) {
                return;
            }

            if (state.userId !== UserStore.getCurrentUser().id) {
                return;
            }

            if (state.channelId === state.oldChannelId) {
                return;
            }

            if (settings.store.alwaysEnableInActiveVoiceChat) {
                triggerChatToggleRerender();
            }
        },

        MESSAGE_CREATE({ message }) {
            if (message.author.id === UserStore.getCurrentUser().id) {
                const threshold = message.guild_id
                    ? settings.store.temporaryEnableThresholdServers
                    : settings.store.temporaryEnableThresholdDirectMessages;

                if (threshold > 0) {
                    triggerChatToggleRerender();

                    setTimeout(() => {
                        triggerChatToggleRerender();
                    }, (threshold * 1000) + 25);
                }
            }
        }
    },

    patches: [
        {
            find: '.dispatch({type:"TYPING_START_LOCAL"',
            replacement: {
                match: /startTyping\(\i\){.+?},stop/,
                replace: "startTyping:$self.startTyping,stop"
            }
        },
        {
            find: "activityInviteEducationActivity:",
            group: true,
            replacement: [
                {
                    match: /(let{activityInviteEducationActivity)/,
                    replace: "const silentTypingShouldHideChatBarTypingIndicators=$self.shouldHideChatBarTypingIndicators();$1"
                },
                {
                    match: /("stop-animation".{0,150}?ref:\i,children:)/,
                    replace: "$1silentTypingShouldHideChatBarTypingIndicators?[]:"
                }
            ]
        },
        {
            find: "handleSetTypingRef:",
            replacement: {
                match: /isTyping:(\i)(,avatarDecorationSrc:[^}]{1,60}}=\i)/,
                replace: "isTyping:vcIsTyping$2,$1=!$self.shouldHideMembersListTypingIndicators()&&vcIsTyping"
            }
        },
        {
            find: "PrivateChannel.renderAvatar",
            replacement: {
                match: /return \i\.isMultiUserDM\(\)\?(?=.{0,60}?isTyping:(\i),)/,
                replace: "if($self.shouldHideDmListTypingIndicators())$1=false;$&"
            }
        },
    ],

    commands: [
        {
            name: "silent-typing",
            description: "チャットで自分の入力中インジケーターを非表示にします。",
            inputType: ApplicationCommandInputType.BUILT_IN,

            options: [
                {
                    name: "toggle",
                    description: "全体／チャンネル／サーバー単位で機能を切り替えます。",
                    required: false,
                    type: ApplicationCommandOptionType.STRING,
                    choices: [
                        { name: "全体", label: "全体", value: "global" },
                        { name: "チャンネル", label: "チャンネル", value: "channel" },
                        { name: "サーバー", label: "サーバー", value: "guild" },
                    ]
                },
                {
                    name: "chat-bar-indicators",
                    description: "チャットバーの上に表示される他のユーザーの入力中インジケーターを非表示にします。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                },
                {
                    name: "members-list-indicators",
                    description: "メンバーリストの他のユーザーの入力中インジケーターを非表示にします。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                },
                {
                    name: "dm-list-indicators",
                    description: "DMリストの会話の入力中インジケーターを非表示にする。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                },
                {
                    name: "chat-icon",
                    description: "その場でプラグインを切り替えられるアイコンをチャットバーに表示します。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                },
                {
                    name: "chat-context-menu",
                    description: "チャットのコンテキストメニューに、その場でプラグイン設定を切り替えられるドロップダウンを表示します。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                },
                {
                    name: "default-hidden",
                    description: "DM／チャンネル／サーバーで入力中表示をデフォルトで隠すかどうか。",
                    required: false,
                    type: ApplicationCommandOptionType.BOOLEAN,
                }
            ],

            execute: async (args, ctx) => {
                let updated = false;
                const location = findOption(args, "toggle");

                if (typeof location === "string") {
                    updated = true;

                    if (location === "global") {
                        toggleGlobal();
                    } else {
                        const locationId = location === "guild" ? ctx.channel.guild_id : ctx.channel.id;
                        toggleLocation(locationId, getEffectiveList(), settings.store.defaultHidden);
                    }
                }

                const hideMembersListTypingIndicators = findOption(args, "members-list-indicators");

                if (typeof hideMembersListTypingIndicators === "boolean") {
                    updated = true;
                    settings.store.hideMembersListTypingIndicators = hideMembersListTypingIndicators;
                }

                const hideDmListTypingIndicators = findOption(args, "dm-list-indicators");

                if (typeof hideDmListTypingIndicators === "boolean") {
                    updated = true;
                    settings.store.hideDmListTypingIndicators = hideDmListTypingIndicators;
                }

                const updateChatIcon = findOption(args, "chat-icon");

                if (typeof updateChatIcon === "boolean") {
                    updated = true;
                    settings.store.chatIcon = !!updateChatIcon;
                }

                const updateChatContextMenu = findOption(args, "chat-context-menu");

                if (typeof updateChatContextMenu === "boolean") {
                    updated = true;
                    settings.store.chatContextMenu = !!updateChatContextMenu;
                }

                const updateDefaultHidden = findOption(args, "default-hidden");

                if (typeof updateDefaultHidden === "boolean") {
                    updated = true;
                    settings.store.defaultHidden = !!updateDefaultHidden;
                }

                sendBotMessage(ctx.channel.id, {
                    content: updated ? "Silent typing settings updated." : "No changes made to silent typing settings.",
                });
            },
        }
    ],

    async startTyping(channelId: string) {
        if (isExplicitlyDisallowed(channelId) && !isImplicitlyAllowed(channelId)) {
            return;
        }

        FluxDispatcher.dispatch({ type: "TYPING_START_LOCAL", channelId });
    },
});
