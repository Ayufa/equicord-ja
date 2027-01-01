/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

export const settings = definePluginSettings({
    target: {
        type: OptionType.STRING,
        description: "翻訳先の言語",
        default: "en",
        restartNeeded: true
    },
    autoChannels: {
        type: OptionType.STRING,
        description: "Channel, forum or category IDs to automatically translate, separated by commas. You can also right click a channel to toggle it.",
        default: ""
    },
    toki: {
        type: OptionType.BOOLEAN,
        description: "Toki Ponaを有効にする",
        default: true,
        restartNeeded: true
    },
    sitelen: {
        type: OptionType.BOOLEAN,
        description: "Sitelen Ponaを有効にする",
        default: true,
        restartNeeded: true
    },
    shavian: {
        type: OptionType.BOOLEAN,
        description: "Shavianを有効にする",
        default: true,
        restartNeeded: true
    }
});
