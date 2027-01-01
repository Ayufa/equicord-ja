/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { BookmarkBarKeybind, SettingsGroup, StartupTabs } from "@equicordplugins/channelTabs/components/ChannelTabsContainer";
import { IS_MAC } from "@utils/constants";
import { classNameFactory } from "@utils/css";
import { Logger } from "@utils/Logger";
import { makeRange, OptionType } from "@utils/types";

import { Bookmarks, SavedTab } from "./types";

export const cl = classNameFactory("vc-channeltabs-");
export const logger = new Logger("ChannelTabs");

export const bookmarkFolderColors = {
    Red: "#f23f42",
    Blue: "#0052b6",
    Yellow: "#f0b132",
    Green: "#24934f",
    Black: "#000",
    White: "#fff",
    Orange: "#e67e22",
    Pink: "#ff73fa"
} as const;

export const settings = definePluginSettings({
    startupGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="startup" name="Startup" />
    },
    onStartup: {
        type: OptionType.SELECT,
        description: "起動時",
        options: [{
            label: "1つのタブで開始",
            value: "nothing"
        }, {
            label: "前回セッションのタブを復元",
            value: "remember",
            default: true
        }, {
            label: "特定のタブセットを開く",
            value: "preset"
        }],
    },
    tabSet: {
        component: StartupTabs,
        type: OptionType.COMPONENT,
        default: {} as Record<string, SavedTab[]>
    },
    bookmarksGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="bookmarks" name="ブックマーク" />
    },
    bookmarks: {
        type: OptionType.CUSTOM,
        description: "アカウントごとに保存されたブックマーク",
        default: {} as Record<string, Bookmarks>,
        hidden: true
    },
    showBookmarkBar: {
        description: "ブックマークバーを表示",
        type: OptionType.BOOLEAN,
        default: true
    },
    bookmarkBarKeybind: {
        type: OptionType.COMPONENT,
        component: BookmarkBarKeybind,
        default: IS_MAC ? ["meta", "ctrl", "b"] : ["ctrl", "alt", "b"]
    },
    bookmarkBarPosition: {
        type: OptionType.SELECT,
        description: "ブックマークバーを表示する場所",
        options: [
            { label: "Top", value: "top", default: true },
            { label: "Bottom", value: "bottom" }
        ]
    },
    bookmarkFolderDropdown: {
        description: "ブックマークバーのフォルダを、ブックマークを選ぶと閉じるドロップダウンとして開く",
        type: OptionType.BOOLEAN,
        default: false
    },
    showBookmarks: {
        description: "ヘッダーバーにブックマークボタンを表示します。ブックマークバーがオンのときは現在のページをブックマークし、オフのときはブックマークを開きます",
        type: OptionType.BOOLEAN,
        default: true
    },
    bookmarkClickAction: {
        type: OptionType.SELECT,
        description: "ブックマークをクリックしたときの動作",
        options: [
            { label: "現在のタブを置き換える", value: "replace", default: true },
            { label: "新しいタブを開く", value: "newTab" },
            { label: "ブックマークを強調表示し、タブには触れない", value: "highlight" }
        ]
    },
    bookmarkNotificationDot: {
        description: "ブックマークに未読バッジを表示",
        type: OptionType.BOOLEAN,
        default: true
    },
    appearanceGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="appearance" name="Tab appearance" />
    },
    tabWidthScale: {
        type: OptionType.SLIDER,
        description: "タブ幅（パーセント）",
        markers: [50, 75, 100, 125, 150, 175, 200],
        default: 100,
        stickToMarkers: false
    },
    showTabNumbers: {
        type: OptionType.BOOLEAN,
        description: "各タブに、タブへジャンプするショートカットで使う数字を表示",
        default: false
    },
    tabNumberPosition: {
        type: OptionType.SELECT,
        description: "タブの番号バッジを表示する場所",
        options: [
            { label: "左側（アイコンの前）", value: "left", default: true },
            { label: "右側（コンテンツの後）", value: "right" }
        ]
    },
    showStatusIndicators: {
        description: "DMのステータスインジケーターを表示",
        type: OptionType.BOOLEAN,
        default: true
    },
    persistUnreadCountFallback: {
        description: "タブとブックマークの未読バッジフォールバックを再読み込み後も保持",
        type: OptionType.BOOLEAN,
        default: true
    },
    openNewTabsInCompactMode: {
        type: OptionType.BOOLEAN,
        description: "新しく作成するタブをデフォルトでコンパクトモードで開く",
        default: false
    },
    compactAutoExpandSelected: {
        type: OptionType.BOOLEAN,
        description: "選択時にコンパクトタブを自動で展開し、チャンネル名をすべて表示",
        default: true
    },
    compactAutoExpandOnHover: {
        type: OptionType.BOOLEAN,
        description: "ホバー時にコンパクトタブを自動で展開し、チャンネル名をすべて表示",
        default: true
    },
    navigationGroup: {
        type: OptionType.COMPONENT,
        component: () => <SettingsGroup id="navigation" name="Opening tabs" />
    },
    openInNewTabAutoSwitch: {
        type: OptionType.BOOLEAN,
        description: "「新しいタブで開く」コンテキストメニューから開いたタブへ自動で切り替え",
        default: true
    },
    switchToExistingTab: {
        type: OptionType.BOOLEAN,
        description: "移動先チャンネルのタブが既にある場合はそのタブに切り替え",
        default: false
    },
    createNewTabIfNotExists: {
        type: OptionType.BOOLEAN,
        description: "移動先チャンネルのタブがない場合は新しいタブを作成",
        default: false
    },
    enableRapidNavigation: {
        type: OptionType.BOOLEAN,
        description: "チャンネル間をすばやく移動すると、新しいタブを作らず現在のタブを置き換える",
        default: false
    },
    rapidNavigationThreshold: {
        type: OptionType.SLIDER,
        description: "高速ナビゲーションの時間枠（秒）",
        markers: [1, 2, 3, 5, 10, 20, 30, 40, 50, 60],
        default: 3,
        stickToMarkers: false
    },
    oneTabPerServer: {
        type: OptionType.BOOLEAN,
        description: "サーバーごとにタブを1つまでに制限し、そのサーバーのチャンネルを開くときは既存のタブを使う",
        default: false
    },
    maxOpenTabs: {
        type: OptionType.SLIDER,
        description: "開けるタブの最大数（0 = 無制限）",
        markers: makeRange(0, 20, 1),
        default: 0,
        stickToMarkers: true
    }
});
