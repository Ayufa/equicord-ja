/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addIgnoredQuest, questIsIgnored, removeIgnoredQuest } from "@equicordplugins/questify/settings/ignoredQuests";
import { rerenderQuests } from "@equicordplugins/questify/settings/rerender";
import { canAutoCompleteQuest, enrollAndLaunchQuestActivity, enrollAndStartQuestAutoComplete, ensureQuestEnrolled, getQuestActivityApplicationId, getQuestAutoCompleteEntry, isQuestEnrollmentCompatible, stopQuestAutoComplete } from "@equicordplugins/questify/utils/completion";
import { getQuestStatus, QuestStatus, refreshQuest } from "@equicordplugins/questify/utils/questState";
import { q } from "@equicordplugins/questify/utils/ui";
import { copyToClipboard } from "@utils/clipboard";
import type { Quest } from "@vencord/discord-types";
import { Menu } from "@webpack/common";
import type { ReactNode } from "react";

export function QuestTileContextMenu(
    children: ReactNode[],
    props: { quest?: Quest; },
    isClaimedMenu: boolean = false,
): void {
    const quest = props.quest && refreshQuest(props.quest);

    if (!quest) {
        return;
    }

    const isIgnored = questIsIgnored(quest.id);
    const isEnrolled = Boolean(quest.userStatus?.enrolledAt);
    const isAutoCompleting = getQuestAutoCompleteEntry(quest) != null;
    const canStartAutoComplete = !isClaimedMenu && canAutoCompleteQuest(quest);
    const canEnroll = !isClaimedMenu && !isEnrolled && !quest.userStatus?.completedAt
        && getQuestStatus(quest, []) === QuestStatus.Unclaimed && isQuestEnrollmentCompatible(quest);
    const canLaunchActivity = getQuestActivityApplicationId(quest) !== null && (isEnrolled || canEnroll);

    children.unshift((
        <Menu.MenuGroup>
            {canLaunchActivity && (
                <Menu.MenuItem
                    id={q("launch-activity")}
                    label="アクティビティを起動"
                    action={async () => {
                        await enrollAndLaunchQuestActivity(quest);
                        rerenderQuests();
                    }}
                />
            )}
            {canEnroll && (
                <Menu.MenuItem
                    id={q("enroll-in-quest")}
                    label="クエストに参加"
                    action={async () => {
                        if ((await ensureQuestEnrolled(quest)).type === "success") {
                            rerenderQuests();
                        }
                    }}
                />
            )}
            {isAutoCompleting ? (
                <Menu.MenuItem
                    id={q("stop-auto-complete")}
                    label="自動完了を停止"
                    action={() => {
                        stopQuestAutoComplete(quest, {
                            manual: true,
                            preserveResume: false,
                            terminalHeartbeat: true,
                        });
                        rerenderQuests();
                    }}
                />
            ) : canStartAutoComplete ? (
                <Menu.MenuItem
                    id={q("start-auto-complete")}
                    label="自動完了を開始"
                    action={async () => {
                        if (await enrollAndStartQuestAutoComplete(quest)) {
                            rerenderQuests();
                        }
                    }}
                />
            ) : null}
            {!isClaimedMenu && (!isIgnored ? (
                <Menu.MenuItem
                    id={q("ignore-quest")}
                    label="無視済みにする"
                    action={() => addIgnoredQuest(quest.id)}
                />
            ) : (
                <Menu.MenuItem
                    id={q("unignore-quest")}
                    label="無視済みを解除"
                    action={() => removeIgnoredQuest(quest.id)}
                />
            ))}
            <Menu.MenuItem
                id={q("copy-quest-id")}
                label="クエストIDをコピー"
                action={() => copyToClipboard(quest.id)}
            />
        </Menu.MenuGroup>
    ));
}
