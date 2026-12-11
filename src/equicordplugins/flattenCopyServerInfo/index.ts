/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";

export default definePlugin({
    name: "FlattenCopyServerInfo",
    description: "「サーバー情報をコピー」のサブメニュー項目を、サーバーの右クリックメニューに直接戻します。",
    tags: ["Utility"],
    authors: [Devs.thororen],
    patches: [
        {
            find: 'id:"copy-server-info"',
            replacement: {
                match: /(?<=\(0,(\i)\.jsxs\)\()\i\.\i(?=,\{id:"copy-server-info")/,
                replace: "$1.Fragment",
            },
        },
    ],
});
