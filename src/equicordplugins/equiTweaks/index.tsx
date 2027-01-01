/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { ApplicationCommandInputType, sendBotMessage } from "@api/Commands";
import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { HeaderBarButton } from "@api/HeaderBar";
import { addMessagePreSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import { isPluginEnabled } from "@api/PluginManager";
import { definePluginSettings, migratePluginSettings, migratePluginToSettings } from "@api/Settings";
import { Heading } from "@components/Heading";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, ShieldIcon, WarningIcon } from "@components/Icons";
import channelTabs from "@equicordplugins/channelTabs";
import customRPC from "@plugins/customRPC";
import { Devs, EquicordDevs } from "@utils/constants";
import { classNameFactory } from "@utils/css";
import definePlugin, { OptionType } from "@utils/types";
import { StandingState } from "@vencord/discord-types/enums";
import { findByCodeLazy } from "@webpack";
import { ApplicationCommandIndexStore, Clickable, Constants, ExpressionPickerStore, Menu, React, RestAPI, SafetyHubStore, SettingsRouter, UserGuildSettingsStore, UserStore, useStateFromStores, VoiceStateStore } from "@webpack/common";
import { ComponentType } from "react";

migratePluginSettings("EquiTweaks", "EquicordHelper");
migratePluginToSettings(true, "EquiTweaks", "NoBulletPoints", "noBulletPoints");
migratePluginToSettings(true, "EquiTweaks", "NoModalAnimation", "noModalAnimation");
migratePluginToSettings(true, "EquiTweaks", "GuildTagSettings", "disableAdoptTagPrompt");
migratePluginToSettings(true, "EquiTweaks", "ShowAllBadges", "showAllBadges");
migratePluginToSettings(true, "EquiTweaks", "GifPickerTyping", "gifPickerTyping");

interface FavoriteGif {
    url: string;
    order: number;
}

const cl = classNameFactory("vc-equitweaks-");
const fetchSafetyHub: () => Promise<void> = findByCodeLazy("SAFETY_HUB_FETCH_START");

const StandingConfig: Record<number, { label: string; hoverColor: string; Icon: ComponentType<any>; }> = {
    [StandingState.ALL_GOOD]: { label: "問題なし！", hoverColor: "var(--status-positive)", Icon: ShieldIcon },
    [StandingState.LIMITED]: { label: "制限あり", hoverColor: "var(--status-warning)", Icon: WarningIcon },
    [StandingState.VERY_LIMITED]: { label: "大幅な制限あり", hoverColor: "var(--orange-345)", Icon: WarningIcon },
    [StandingState.AT_RISK]: { label: "停止の危険あり", hoverColor: "var(--status-danger)", Icon: WarningIcon },
    [StandingState.SUSPENDED]: { label: "停止中", hoverColor: "var(--interactive-muted)", Icon: WarningIcon },
};

function StandingButton() {
    const standing = useStateFromStores([SafetyHubStore], () => SafetyHubStore.getAccountStanding());
    const isInitialized = useStateFromStores([SafetyHubStore], () => SafetyHubStore.isInitialized());
    const [hovered, setHovered] = React.useState(false);

    React.useEffect(() => {
        if (!isInitialized) fetchSafetyHub().catch(() => { });
    }, [isInitialized]);

    const config = StandingConfig[standing?.state] ?? StandingConfig[StandingState.ALL_GOOD];

    return (
        <div style={{ display: "contents" }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
            <HeaderBarButton
                tooltip={config.label}
                position="bottom"
                icon={props => <config.Icon {...props} color={hovered ? config.hoverColor : "currentColor"} />}
                onClick={() => SettingsRouter.openUserSettings("account_standing_panel")}
            />
        </div>
    );
}

function SettingsGroup({ id, name }: { id: string; name: string; }) {
    const [isOpen, setIsOpen] = React.useState(true);
    const Arrow = isOpen ? ChevronSmallUpIcon : ChevronSmallDownIcon;

    return (
        <Clickable
            className={cl("group", `group-${id}`, { "group-collapsed": !isOpen })}
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
        >
            <Heading tag="h4">{name}</Heading>
            <Arrow width={16} height={16} />
        </Clickable>
    );
}

const addAutoCorrectMenuItem: NavContextMenuPatchCallback = children => {
    const { enableAutoCorrect, autoCorrect } = settings.use(["enableAutoCorrect", "autoCorrect"]);
    if (!enableAutoCorrect) return;

    const group = findGroupChildrenByChildId("spellcheck-enabled", children, true);
    if (!group) return;

    const idx = group.findIndex(c => c?.props?.id?.includes("spellcheck-enabled"));
    group.splice(idx + 1, 0,
        <Menu.MenuCheckboxItem
            id="vc-enable-autocorrect"
            label="自動修正を有効化"
            checked={autoCorrect}
            action={() => settings.store.autoCorrect = !settings.store.autoCorrect}
        />
    );
};

const listener = async (channelId, msg) => {
    if (!settings.store.noBulletPoints) return;
    msg.content = textProcessing(msg.content);
};

const settings = definePluginSettings({
    chatGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="chat" name="チャット" />,
    },
    forceRoleIcon: {
        type: OptionType.BOOLEAN,
        description: "コンパクトモードでメッセージの横にロールアイコンを強制表示します",
        restartNeeded: true,
        default: false
    },
    restoreFileDownloadButton: {
        type: OptionType.BOOLEAN,
        description: "ファイルの右上にダウンロードボタンを復活させます",
        restartNeeded: true,
        default: false
    },
    noBulletPoints: {
        type: OptionType.BOOLEAN,
        description: "Markdownの箇条書きを入力するのを止めます（臭い）",
        restartNeeded: true,
        default: false
    },
    gifPickerTyping: {
        type: OptionType.BOOLEAN,
        description: "GIF ピッカーを開いている間、入力中として表示します",
        restartNeeded: true,
        default: false,
    },
    undoGifUnfavorite: {
        type: OptionType.BOOLEAN,
        description: "お気に入りを外したGIFを、GIFピッカーを閉じるまでグレー表示のままにして、再度お気に入り登録できるようにします",
        restartNeeded: true,
        default: false,
    },
    refreshSlashCommands: {
        type: OptionType.BOOLEAN,
        description: "クライアントを再起動せずに、新しく追加されたコマンドを表示するようスラッシュコマンドを更新します。",
        default: false,
    },
    enableAutoCorrect: {
        type: OptionType.BOOLEAN,
        description: "チャットボックスのコンテキストメニューに、ネイティブの自動修正とテキスト置換の切り替えを追加します",
        restartNeeded: true,
        default: false
    },
    autoCorrect: {
        type: OptionType.BOOLEAN,
        description: "メッセージエディターでネイティブの自動修正とテキスト置換を使用します",
        hidden: true,
        default: false
    },
    serversGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="servers" name="サーバー" />,
    },
    removeActivitySection: {
        type: OptionType.BOOLEAN,
        description: "メンバーリスト上のアクティビティセクションを削除します",
        restartNeeded: true,
        default: false,
    },
    hideVoiceIndicatorForMutedChannels: {
        type: OptionType.BOOLEAN,
        description: "アクティブなチャンネルだけがミュートされているとき、サーバーリストのボイスインジケーターを隠します",
        restartNeeded: true,
        default: false,
    },
    removeChannelSuggestions: {
        type: OptionType.BOOLEAN,
        description: "サーバーのサイドバーから「おすすめチャンネル」カテゴリを削除します",
        restartNeeded: true,
        default: false,
    },
    noOnboarding: {
        type: OptionType.BOOLEAN,
        description: "サーバーを言いくるめてオンボーディングをスキップします",
        restartNeeded: true,
        default: false,
    },
    disableAdoptTagPrompt: {
        type: OptionType.BOOLEAN,
        description: "タグを引き継ぐ確認プロンプトを無効化します",
        restartNeeded: true,
        default: false,
    },
    profilesGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="profiles" name="プロフィール" />,
    },
    showAllBadges: {
        type: OptionType.BOOLEAN,
        description: "残りを +n に折りたたまず、すべてのプロフィールバッジを表示します",
        restartNeeded: true,
        default: false,
    },
    showYourOwnActivityButtons: {
        type: OptionType.BOOLEAN,
        description: "Discordはなぜか自分のアクティビティボタンを隠します",
        restartNeeded: true,
        default: false,
    },
    miscGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="misc" name="その他" />,
    },
    accountStandingButton: {
        type: OptionType.BOOLEAN,
        description: "ヘッダーバーにアカウント状態ボタンを表示します",
        restartNeeded: true,
        default: false,
    },
    removeChannelTabs: {
        type: OptionType.BOOLEAN,
        description: "Discordのチャンネルタブを削除します",
        restartNeeded: true,
        default: false,
    },
    noMirroredCamera: {
        type: OptionType.BOOLEAN,
        description: "自分の画面でカメラが鏡像表示されるのを防ぎます",
        restartNeeded: true,
        default: false,
    },
    noModalAnimation: {
        type: OptionType.BOOLEAN,
        description: "モーダルを開閉するときの300msのアニメーションを削除します",
        restartNeeded: true,
        default: false
    },
    disableHolidayNotifications: {
        type: OptionType.BOOLEAN,
        description: "常にDiscordのデフォルト通知音を使用します",
        restartNeeded: true,
        default: false,
    },
    jsonGateway: {
        type: OptionType.BOOLEAN,
        description: "ゲートウェイ再接続時にJSONを強制します",
        restartNeeded: true,
        default: false,
    }
});

export default definePlugin({
    name: "EquiTweaks",
    description: "Discord向けの小さな調整と修正を集めたプラグインです。",
    tags: ["Appearance", "Commands", "Utility"],
    dependencies: ["CommandsAPI", "HeaderBarAPI"],
    authors: [
        Devs.thororen,
        Devs.nyx,
        EquicordDevs.Naibuu,
        EquicordDevs.keircn,
        Devs.SerStars,
        EquicordDevs.mart,
        EquicordDevs.omaw,
        Devs.Samwich,
        Devs.AutumnVN,
        EquicordDevs.auggeeo,
        EquicordDevs.secp192k1,
        EquicordDevs.tie,
        EquicordDevs.itzmeshadow999,
        EquicordDevs.luqenov,
        EquicordDevs.lethied
    ],
    settings,
    contextMenus: {
        "textarea-context": addAutoCorrectMenuItem
    },
    headerBarButton: {
        icon: ShieldIcon,
        render: () => (settings.store.accountStandingButton ? <StandingButton /> : null),
    },
    patches: [
        // When focused on voice channel or group chat voice call
        {
            find: ".STATUS_WARNING_BACKGROUND})})",
            predicate: () => settings.store.noMirroredCamera,
            replacement: {
                match: /mirror:\i/,
                replace: "mirror:!1"
            },
        },
        // Popout camera when not focused on voice channel
        {
            find: "this.handleReady})",
            all: true,
            predicate: () => settings.store.noMirroredCamera,
            replacement: {
                match: /(\[\i\.\i\]:)\i/,
                replace: "$1!1"
            },
        },
        // Overriding css on Preview Camera/Change Video Background popup
        {
            find: ".PREVIEW_CAMERA_MODAL,",
            replacement: {
                match: /className:\i.\i,(?=children:\()/,
                replace: "$&style:{transform: \"scalex(1)\"},"
            },
            predicate: () => settings.store.noMirroredCamera
        },
        // Remove Activity Section above Member List
        {
            find: ".getDebugImpressionCappingDisabled();",
            predicate: () => settings.store.removeActivitySection,
            replacement: {
                match: /null==\i\|\|0.{0,100}VIEW_CHANNEL\)&&/,
                replace: "true||$&"
            },
        },
        // Show your own activity buttons because discord removes them for who knows why
        {
            find: ".USER_PROFILE_ACTIVITY_BUTTONS),",
            predicate: () => settings.store.showYourOwnActivityButtons && !isPluginEnabled(customRPC.name),
            replacement: {
                match: /.getId\(\)===\i.id/,
                replace: "$& && false"
            }
        },
        // Force Role Icon
        {
            find: "#{intl::GUILD_COMMUNICATION_DISABLED_ICON_TOOLTIP_BODY}",
            predicate: () => settings.store.forceRoleIcon,
            replacement: {
                match: /(?<=\}\):null\].{0,150}\?2:)0(?=\})/,
                replace: "1"
            }
        },
        // Restore File Download Button
        {
            find: '"VISUAL_PLACEHOLDER":',
            predicate: () => settings.store.restoreFileDownloadButton,
            replacement: {
                match: /(\.downloadUrl,showDownload:)\i/,
                replace: "$1!0"
            }
        },
        // Removes Modal Animation
        {
            find: "DURATION_IN:",
            predicate: () => settings.store.noModalAnimation,
            replacement: {
                match: /300,/,
                replace: "0,",
            }
        },
        // Removes Modal Animation
        {
            find: '="ABOVE"',
            predicate: () => settings.store.noModalAnimation,
            replacement: {
                match: /\?\?300/,
                replace: "??0",
            }
        },
        // Removes Modal Animation
        {
            find: ".SWITCH_THUMB_BACKGROUND_SELECTED_DEFAULT)",
            predicate: () => settings.store.noModalAnimation,
            replacement: {
                match: /200:300/g,
                replace: "0:0",
            },
        },
        {
            find: "GuildTagAvailableCoachmark",
            replacement: {
                match: /return.{0,200}GUILD_TAG_COACHMARK_ASSET/g,
                replace: "return null;$&"
            },
            predicate: () => settings.store.disableAdoptTagPrompt
        },
        {
            find: 'persistKey="SoundpackStore"',
            predicate: () => settings.store.disableHolidayNotifications,
            replacement: {
                match: /(?<=getSoundpack\(\)\{return )\i\.soundpack/,
                replace: '"classic"'
            }
        },
        {
            find: "JSONEncoding",
            replacement: {
                match: /void 0!==\i\?\i:/,
                replace: ""
            },
            predicate: () => settings.store.jsonGateway
        },
        {
            find: "getRecipientId()):null;",
            replacement: [
                {
                    match: /("data-drop-hovering".{0,100}selected:(?:\i|!0),upperBadge:)(\i)(?=,lowerBadge:\i)/g,
                    replace: "$1$self.hasUnmutedVoiceChannel(arguments[0]?.guild?.id)?$2:null"
                },
                {
                    match: /return (\i)\.type===\i\.\i\.GUILD_VOICE/,
                    replace: "$&&&!$self.isChannelMuted($1?.guildId,$1?.id)"
                },
                {
                    match: /\.afkChannelId\).{0,80}.filter\((\i)=>\i\.type===\i\.\i\.VOICE/,
                    replace: "$&&&!$self.isChannelMuted($1?.guildId,$1?.channelId)"
                },
                {
                    match: /\.getAllApplicationStreams\(\).filter\((\i)=>\i\.guildId===\i/,
                    replace: "$&&&!$self.isChannelMuted($1?.guildId,$1?.channelId)"
                },
                {
                    match: /\.getEmbeddedActivitiesForGuild\((\i)\)(?=.{0,100}\.flatMap\(\i=>)/,
                    replace: "$&.filter(e=>!$self.isChannelMuted($1?.guildId,e?.channelId))"
                }
            ],
            predicate: () => settings.store.hideVoiceIndicatorForMutedChannels,
        },
        {
            find: 'type:"GUILD_ONBOARDING_PROMPTS_FETCH_START"',
            replacement: {
                match: /(?<="GUILD_ONBOARDING_PROMPTS_FETCH_SUCCESS",guildId:\i,\.\.\.\i)(?=\})/,
                replace: ",enabled:!1"
            },
            predicate: () => settings.store.noOnboarding
        },
        {
            find: '"placeholder-channel-id"',
            replacement: {
                match: /let\{selectedChannel:\i,activeJoinedRelevantThreads:\i\}.{0,30}\.GUILD_DIRECTORY\|\|/,
                replace: "return false;$&"
            },
            predicate: () => settings.store.removeChannelSuggestions
        },
        {
            find: "desktop-channel-tabs",
            replacement: {
                match: /enabled:!0(?=,newTabExperience:)/g,
                replace: "enabled:!1"
            },
            predicate: () => settings.store.removeChannelTabs
        },
        {
            find: '"data-channel-tab-id":',
            replacement: {
                match: /(?<=function \i\(\)\{)(?=let\{tabs:\i,activeTabId:)/,
                replace: "return null;"
            },
            predicate: () => settings.store.removeChannelTabs && !isPluginEnabled(channelTabs.name)
        },
        {
            find: 'displayName="ChannelTabsStore"',
            replacement: {
                match: /(?<=function \i\(\)\{)(?=return.{0,80}\}let \i=\[\],\i=null,)/,
                replace: "return 1;"
            },
            predicate: () => settings.store.removeChannelTabs && !isPluginEnabled(channelTabs.name)
        },
        {
            find: '"middle_click":0===',
            replacement: {
                match: /(?<=return )(?=null!=\i&&)/,
                replace: "!1&&"
            },
            predicate: () => settings.store.removeChannelTabs && !isPluginEnabled(channelTabs.name)
        },
        {
            find: '"UserProfileBadgeList"',
            replacement: {
                match: /(?<=let \i=)(\i)(\?0:Math\.max\(.{0,40}?return \i=)\1/,
                replace: "!0$2!0"
            },
            predicate: () => settings.store.showAllBadges
        },
        // Add opening profile functionality to some connections
        {
            find: "getPlatformUserUrl:",
            replacement: [
                {
                    match: /name:("(?:Xbox|Epic Games)").{0,180}enabled:!0/g,
                    replace: "$&,getPlatformUserUrl:e=>$self.getPlatformUrl($1, e)"
                }
            ]
        },
        {
            find: "getSlateEditor:()=>",
            replacement: {
                match: /spellCheck:\i(?=,autoFocus:)/,
                replace: "$&,autoCorrect:$self.useAutoCorrect()"
            },
            predicate: () => settings.store.enableAutoCorrect
        },
        {
            find: "onPasteCapture:this.handlePasteCapture",
            replacement: {
                match: /autoCorrect:"off"(?=,"data-can-focus":)/,
                replace: 'autoCorrect:this.props.autoCorrect??"off"'
            },
            predicate: () => settings.store.enableAutoCorrect
        },
        {
            find: "renderHeaderContent()",
            replacement: {
                match: /(?<=function \i\(\i\)\{let\{ref:\i,\.\.\.\i\}=\i;)(?=\i\.useEffect\(\(\)=>\(\i\.persistSearch)/,
                replace: "$self.useGifPickerTyping();"
            },
            predicate: () => settings.store.gifPickerTyping
        },
        {
            find: '"gif-trending"',
            replacement: {
                match: /(?<=function \i\(\i\)\{)(?=let\{ref:\i,\.\.\.\i\}=\i,\{location:\i\}=.{0,150}?\.getResultQuery\(\))/,
                replace: "$self.useGifPickerTyping();"
            },
            predicate: () => settings.store.gifPickerTyping
        },
        {
            find: '.sortBy("order").reverse().value()',
            replacement: {
                match: /\i\.useMemo\(\(\)=>\i\(\)\(\i\)\.map\(.{0,100}?\.sortBy\("order"\)\.reverse\(\).{0,100}?\.value\(\),\[\i,\i\]\)/,
                replace: "$self.useUnfavoritedGifs($&)"
            },
            predicate: () => settings.store.undoGifUnfavorite
        },
        {
            find: ".GIF_UNFAVORITED,",
            replacement: [
                {
                    match: /(?<=\.max\()Object\.values\(\i\.gifs\)/,
                    replace: "[...$&,...$self.unfavoritedGifs.values()]"
                },
                {
                    match: /\.gifs\[(\i)\]=\{.{0,100}?\.categoryIds\?\?\[\]/,
                    replace: "$&,...$self.unfavoritedGifs.get($1)"
                }
            ],
            predicate: () => settings.store.undoGifUnfavorite
        },
        {
            find: "renderEmptyFavorites()",
            replacement: {
                match: /"data-selected":\i,/,
                replace: '$&"data-vc-unfavorited":this.props.item.vcUnfavorited,'
            },
            predicate: () => settings.store.undoGifUnfavorite
        },
        {
            find: "renderHeaderContent()",
            replacement: {
                match: /\i\[(\i)\.url\](?=\?\.categoryIds\.includes\()/,
                replace: "($&??$1)"
            },
            predicate: () => settings.store.undoGifUnfavorite
        },
        {
            find: ".categories.length>=100",
            replacement: {
                match: /\i\[(\i)\.url\](?=\?\.categoryIds\))/,
                replace: "($&??$1)"
            },
            predicate: () => settings.store.undoGifUnfavorite
        }
    ],
    commands: [
        {
            name: "refresh-commands",
            description: "スラッシュコマンドを更新",
            inputType: ApplicationCommandInputType.BUILT_IN,
            predicate: () => settings.store.refreshSlashCommands,
            execute: async (opts, ctx) => {
                try {
                    ApplicationCommandIndexStore.indices = {};
                    sendBotMessage(ctx.channel.id, { content: "スラッシュコマンドを更新しました。" });
                }
                catch (e) {
                    console.error("[refreshSlashCommands] Failed to refresh commands:", e);
                    sendBotMessage(ctx.channel.id, { content: "コマンドの更新に失敗しました。詳細はコンソールを確認してください。" });
                }
            }
        }
    ],
    start() {
        if (settings.store.noBulletPoints) {
            addMessagePreSendListener(listener);
        }
    },
    stop() {
        if (settings.store.noBulletPoints) {
            removeMessagePreSendListener(listener);
        }
    },
    isChannelMuted(guildId: string, channelId: string) {
        const currentUserVoiceState = VoiceStateStore.getVoiceStateForUser(UserStore.getCurrentUser()?.id);
        if (currentUserVoiceState?.channelId === channelId) return false;
        return UserGuildSettingsStore.isChannelMuted(guildId, channelId);
    },
    hasUnmutedVoiceChannel(guildId: string) {
        const voiceStates = VoiceStateStore.getVoiceStates(guildId);
        const currentUserVoiceState = VoiceStateStore.getVoiceStateForUser(UserStore.getCurrentUser()?.id);

        return Object.values(voiceStates ?? {}).some(voiceState =>
            voiceState?.channelId === currentUserVoiceState?.channelId ||
            !UserGuildSettingsStore.isChannelMuted(guildId, voiceState?.channelId!)
        );
    },
    useAutoCorrect() {
        const { autoCorrect } = settings.use(["autoCorrect"]);
        return autoCorrect ? "on" : "off";
    },
    useGifPickerTyping() {
        const channelId = ExpressionPickerStore.useExpressionPickerStore(state => state.activeChannelId);

        React.useEffect(() => {
            if (!channelId) return;

            const type = () => RestAPI.post({ url: Constants.Endpoints.TYPING(channelId) });
            type();

            const interval = setInterval(type, 8000);
            return () => clearInterval(interval);
        }, [channelId]);
    },
    unfavoritedGifs: new Map<string, FavoriteGif>(),
    useUnfavoritedGifs(favorites: FavoriteGif[]) {
        const previous = React.useRef(favorites);

        React.useEffect(() => () => this.unfavoritedGifs.clear(), []);

        return React.useMemo(() => {
            previous.current.forEach(gif => this.unfavoritedGifs.set(gif.url, gif));
            favorites.forEach(gif => this.unfavoritedGifs.delete(gif.url));
            previous.current = favorites;

            const unfavorited = Array.from(this.unfavoritedGifs.values(), gif => ({ ...gif, vcUnfavorited: true }));
            return [...favorites, ...unfavorited].sort((a, b) => b.order - a.order);
        }, [favorites]);
    },
    getPlatformUrl(platform, args) {
        switch (platform) {
            case "Xbox":
                return `https://www.xbox.com/play/user/${encodeURIComponent(args.name)}`;
            case "Epic Games":
                return `https://store.epicgames.com/u/${encodeURIComponent(args.id)}`;
            default:
                return null;
        }
    }
});

function textProcessing(text: string): string {
    return text.replace(/(^|\n)(\s*)([*+-])\s+/g, "$1$2\\$3 ");
}
