/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings, migratePluginSetting } from "@api/Settings";
import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { ClockIcon } from "@components/Icons";
import { Devs } from "@utils/constants";
import definePlugin, { OptionType } from "@utils/types";
import { Message, User } from "@vencord/discord-types";
import { findByPropsLazy, findCssClassesLazy } from "@webpack";
import { ChannelStore, Menu, openModal, showToast, Tooltip, useEffect, UserStore, useState } from "@webpack/common";

import { DatabaseUrlNotice, deleteTimezone, getTimezone, loadDatabaseTimezones, setUserDatabaseTimezone } from "./database";
import { SetTimezoneModal } from "./TimezoneModal";

export let timezones: Record<string, string | null> = {};
export const DATASTORE_KEY = "vencord-timezones";

export function resolveUserTimezone(userId: string): string | null {
    const localTimezone = timezones[userId];
    const shouldUseDatabase =
        settings.store.useDatabase &&
        (settings.store.preferDatabaseOverLocal || !localTimezone);

    if (shouldUseDatabase) {
        return getTimezone(userId) ?? localTimezone;
    }
    return localTimezone;
}

export function getSystemTimezone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const classes = findCssClassesLazy("timestamp", "コンパクト", "contentOnly");
const locale = findByPropsLazy("getLocale");

export const settings = definePluginSettings({
    showOwnTimezone: {
        type: OptionType.BOOLEAN,
        description: "プロフィールとメッセージヘッダーに自分のタイムゾーンを表示する",
        default: true
    },

    twentyFourHourFormat: {
        type: OptionType.BOOLEAN,
        displayName: "24時間表示",
        description: "時刻を24時間形式で表示する",
        default: false
    },

    showDayOfWeek: {
        type: OptionType.BOOLEAN,
        description: "時刻の横に曜日を表示します",
        default: false
    },

    showTimezoneInfo: {
        type: OptionType.BOOLEAN,
        description: "時刻の横にタイムゾーン情報を表示する",
        default: true
    },

    showMessageHeaderTime: {
        type: OptionType.BOOLEAN,
        description: "メッセージヘッダーに時刻を表示する",
        default: true
    },

    recipientTimezoneInDms: {
        type: OptionType.BOOLEAN,
        description: "DMで、自分のメッセージに相手のタイムゾーンを表示する",
        default: false
    },

    showProfileTime: {
        type: OptionType.BOOLEAN,
        description: "プロフィールに時刻を表示する",
        default: true
    },

    useDatabase: {
        type: OptionType.BOOLEAN,
        description: "ユーザーのタイムゾーン取得にデータベースを有効にする",
        default: true
    },

    preferDatabaseOverLocal: {
        type: OptionType.BOOLEAN,
        description: "タイムゾーンについてローカルストレージよりデータベースを優先する",
        default: true
    },

    showLocalTimezone: {
        type: OptionType.BOOLEAN,
        description: "単に「ローカル」と表示する代わりに、現地のタイムゾーンを表示する",
        default: false,
    },

    databaseUrl: {
        type: OptionType.STRING,
        description: "タイムゾーン保存用データベースのURL",
        default: "https://timezone.creations.works"
    },

    databaseUrlPermission: {
        type: OptionType.COMPONENT,
        component: () => <DatabaseUrlNotice />
    },

    setDatabaseTimezone: {
        description: "データベースに自分のタイムゾーンを設定する",
        type: OptionType.COMPONENT,
        component: () => (
            <Button onClick={() => {
                openModal(modalProps => <SetTimezoneModal userId={UserStore.getCurrentUser().id} modalProps={modalProps} database={true} />);
            }}>
                Set Timezone on Database
            </Button>
        )
    },

    resetDatabaseTimezone: {
        description: "データベース上の自分のタイムゾーンをリセットする",
        type: OptionType.COMPONENT,
        component: () => (
            <Button
                variant="dangerPrimary"
                onClick={async () => {
                    try {
                        await setUserDatabaseTimezone(UserStore.getCurrentUser().id, null);
                        await deleteTimezone();
                    } catch (error) {
                        console.error("Error resetting database timezone:", error);
                        showToast({ text: "データベースのタイムゾーンのリセットに失敗しました", variant: "critical" });
                    }
                }}
            >
                Reset Database Timezone
            </Button>
        )
    },

    askedTimezone: {
        type: OptionType.BOOLEAN,
        description: "ユーザーにタイムゾーン設定を促したかどうか",
        hidden: true,
        default: false
    }
});

function getTime(timezone: string, timestamp: string | number, props: Intl.DateTimeFormatOptions = {}) {
    const date = new Date(timestamp);
    const formatter = new Intl.DateTimeFormat(locale.getLocale() ?? "en-US", {
        hour12: !settings.store.twentyFourHourFormat,
        timeZone: timezone,
        ...props
    });
    return formatter.format(date);
}

function getTimezoneAbbreviation(timezone: string, timestamp: string | number) {
    const date = new Date(timestamp);
    const formatter = new Intl.DateTimeFormat(locale.getLocale() ?? "en-US", {
        timeZone: timezone,
        timeZoneName: "short"
    });
    const parts = formatter.formatToParts(date);
    const timeZonePart = parts.find(part => part.type === "timeZoneName");
    return timeZonePart ? timeZonePart.value : "";
}

interface Props {
    userId: string;
    timestamp?: string;
    type: "message" | "profile";
}

const TimestampComponent = ErrorBoundary.wrap(({ userId, timestamp, type }: Props) => {
    const [currentTime, setCurrentTime] = useState(timestamp || Date.now());
    const [timezone, setTimezone] = useState<string | null>(null);

    useEffect(() => {
        setTimezone(resolveUserTimezone(userId));
    }, [userId, settings.store.useDatabase, settings.store.preferDatabaseOverLocal]);

    useEffect(() => {
        if (type !== "profile") return;

        setCurrentTime(Date.now());

        const now = new Date();
        const delay = (60 - now.getSeconds()) * 1000 + 1000 - now.getMilliseconds();
        const timer = setTimeout(() => {
            setCurrentTime(Date.now());
        }, delay);

        const interval = setInterval(() => {
            setCurrentTime(Date.now());
        }, 60000);

        return () => {
            clearTimeout(timer);
            clearInterval(interval);
        };
    }, [type]);

    if (!timezone) return null;

    const shortTime = getTime(timezone, currentTime, {
        weekday: settings.store.showDayOfWeek ? "short" : undefined,
        hour: "numeric",
        minute: "numeric"
    });
    let displayTime = shortTime;
    let isLocal = false;

    if (settings.store.showTimezoneInfo) {
        const userTimezone = getSystemTimezone();
        isLocal = timezone === userTimezone && !settings.store.showLocalTimezone;
        if (isLocal) {
            displayTime = "local";
        } else {
            const timezoneInfo = getTimezoneAbbreviation(timezone, currentTime);
            const tz = timezoneInfo || timezone;
            const hideLocalTime = isLocal && type === "message";
            displayTime = hideLocalTime ? tz : `${shortTime} ${tz}`;
        }
    }

    const longTime = getTime(timezone, currentTime, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "numeric"
    });

    const tooltipText = isLocal ? `${longTime} (Your local timezone)` : longTime;

    return (
        <Tooltip
            position="top"
            delay={750}
            allowOverflow={false}
            spacing={8}
            hideOnClick={true}
            tooltipClassName="timezone-tooltip"
            text={tooltipText}
        >
            {toolTipProps => (
                <span
                    {...toolTipProps}
                    className={`${type === "message" ? `timezone-message-item ${classes.timestamp}` : "timezone-profile-item"}${isLocal ? " timezone-local-text" : ""}`}
                >
                    {type === "message" ? `(${displayTime})` : displayTime}
                </span>
            )}
        </Tooltip>
    );
}, { noop: true });

const userContextMenuPatch: NavContextMenuPatchCallback = (children, { user }: { user: User; }) => {
    if (user?.id == null) return;

    const setTimezoneItem = (
        <Menu.MenuItem
            label="ローカルのタイムゾーンを設定"
            icon={ClockIcon}
            leadingAccessory={{ type: "icon", icon: ClockIcon }}
            id="set-timezone"
            action={() => openModal(modalProps => <SetTimezoneModal userId={user.id} modalProps={modalProps} />)}
        />
    );

    children.push(<Menu.MenuSeparator />, setTimezoneItem);
};

migratePluginSetting("タイムゾーン", "showOwnTimezone", "Show Own Timezone");
migratePluginSetting("タイムゾーン", "twentyFourHourFormat", "24時間表示");
export default definePlugin({
    name: "タイムゾーン",
    authors: [Devs.Aria, Devs.creations],
    description: "プロフィールとメッセージヘッダーにユーザーの現地時刻を表示します",
    tags: ["Appearance", "Chat", "Utility"],
    contextMenus: {
        "user-context": userContextMenuPatch
    },

    patches: [
        // stolen from ViewIcons
        {
            find: 'backgroundColor:"COMPLETE"===',
            replacement: {
                match: /bannerSrc:\i,(?=backgroundColor:"COMPLETE")/,
                replace: "$&user:arguments[0].user,"
            }
        },
        {
            find: '"--custom-cutout-radius":',
            replacement: {
                match: /(?<=children:\[)\i.{0,100}className:\i\.\i\}\)/,
                replace: "$self.renderProfileTimezone(arguments[0]),$&"
            }
        },
        {
            find: "#{intl::GUILD_COMMUNICATION_DISABLED_ICON_TOOLTIP_BODY}",
            replacement: {
                // thanks https://github.com/Syncxv/vc-timezones/pull/4
                match: /(?<=isVisibleOnlyOnHover.+?)id:.{0,15},timestamp.{1,50}}\),/,
                replace: "$&$self.renderMessageTimezone(arguments[0]),"
            }
        }
    ],

    toolboxActions: {
        "データベースのタイムゾーンを設定": () => {
            openModal(modalProps => <SetTimezoneModal userId={UserStore.getCurrentUser().id} modalProps={modalProps} database={true} />);
        },
        "データベースのタイムゾーンを更新": async () => {
            try {
                const good = await loadDatabaseTimezones();

                if (good) {
                    showToast({ text: "タイムゾーンを更新しました！", variant: "success" });
                } else {
                    showToast({ text: "タイムゾーンの更新に失敗しました！", variant: "critical" });
                }
            }
            catch (error) {
                console.error("Failed to refresh timezone:", error);
                showToast({ text: "タイムゾーンの更新に失敗しました。", variant: "critical" });
            }
        }
    },

    async start() {
        timezones = await DataStore.get<Record<string, string>>(DATASTORE_KEY) || {};

        if (settings.store.useDatabase) {
            await loadDatabaseTimezones();

            if (!settings.store.askedTimezone) {
                showNotification({
                    title: "タイムゾーン",
                    body: "タイムゾーンをデータベースに保存しますか？クリックして設定してください。",
                    onClick: () => openModal(modalProps => <SetTimezoneModal userId={UserStore.getCurrentUser().id} modalProps={modalProps} database={true} />)
                });
                settings.store.askedTimezone = true;
            }
        }
    },

    settings,
    getTime,

    renderProfileTimezone: props => {
        if (!settings.store.showProfileTime || !props?.user?.id) return null;

        const userId = props.user.id;
        if (userId === UserStore.getCurrentUser().id && !settings.store.showOwnTimezone) return null;

        return <TimestampComponent userId={userId} type="profile" />;
    },

    renderMessageTimezone: (props?: { message?: Message; }) => {
        const { showMessageHeaderTime, recipientTimezoneInDms, showOwnTimezone } = settings.store;
        if (!showMessageHeaderTime || !props?.message) return null;

        let userId = props.message.author.id;

        if (userId === UserStore.getCurrentUser().id) {
            const channel = ChannelStore.getChannel(props.message.channel_id);
            const recipientId = channel?.isDM() ? channel.getRecipientId() : null;

            if (recipientTimezoneInDms && recipientId) {
                userId = recipientId;
            } else if (!showOwnTimezone) {
                return null;
            }
        }

        return <TimestampComponent userId={userId} timestamp={props.message.timestamp.toISOString()} type="message" />;
    }
});
