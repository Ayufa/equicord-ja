/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getQuestifySettings, useQuestifySettings } from "@equicordplugins/questify/settings/access";
import { allQuestTaskTypes, type QuestCombinationKey } from "@equicordplugins/questify/settings/def";
import { validateIgnoredQuests } from "@equicordplugins/questify/settings/ignoredQuests";
import { useCallback, useEffect, useRef, useState } from "@webpack/common";
import type { JSX } from "react";

import { useQuestCombinationSelectProps } from "./questCombinationSelect";
import { SettingsCard, SettingsComboSelect, SettingsDescription, SettingsHeader, SettingsSubheader, SettingsTextInput } from "./shared";

const TERMS_DEBOUNCE_MS = 400;
const TERMS_TOOLTIP_TEXT = "語句はカンマで区切ってください。大文字と小文字は区別されません。"
    + "\n\nOptional strict prefixes narrow a term to one field:"
    + "\nname: or quest: matches Quest name."
    + "\ngame: or title: matches game title."
    + "\npub: or publisher: matches game publisher."
    + "\n\nTerms without a matching prefix check all three fields.";

export function QuestRelevancySetting(): JSX.Element {
    const questRelevancy = useQuestifySettings([
        "disableQuestsEverything",
        "preventNotificationCombinations",
        "preventNotificationTerms",
        "hiddenQuestCombinations",
        "hiddenQuestTerms",
    ]);

    const disabled = questRelevancy.disableQuestsEverything;
    const [preventTermsInput, setPreventTermsInput] = useState(questRelevancy.preventNotificationTerms);
    const [hiddenTermsInput, setHiddenTermsInput] = useState(questRelevancy.hiddenQuestTerms);
    const latestPreventTerms = useRef(preventTermsInput);
    const latestHiddenTerms = useRef(hiddenTermsInput);
    const lastCommittedPreventTerms = useRef(questRelevancy.preventNotificationTerms);
    const lastCommittedHiddenTerms = useRef(questRelevancy.hiddenQuestTerms);

    latestPreventTerms.current = preventTermsInput;
    latestHiddenTerms.current = hiddenTermsInput;

    useEffect(() => {
        if (questRelevancy.preventNotificationTerms !== lastCommittedPreventTerms.current) {
            lastCommittedPreventTerms.current = questRelevancy.preventNotificationTerms;
            setPreventTermsInput(questRelevancy.preventNotificationTerms);
        }
    }, [questRelevancy.preventNotificationTerms]);

    useEffect(() => {
        if (questRelevancy.hiddenQuestTerms !== lastCommittedHiddenTerms.current) {
            lastCommittedHiddenTerms.current = questRelevancy.hiddenQuestTerms;
            setHiddenTermsInput(questRelevancy.hiddenQuestTerms);
        }
    }, [questRelevancy.hiddenQuestTerms]);

    const commitPreventNotificationTerms = useCallback((value: string) => {
        lastCommittedPreventTerms.current = value;

        if (getQuestifySettings().preventNotificationTerms === value) {
            return;
        }

        getQuestifySettings().preventNotificationTerms = value;
        validateIgnoredQuests();
    }, []);

    const commitHiddenQuestTerms = useCallback((value: string) => {
        lastCommittedHiddenTerms.current = value;

        if (getQuestifySettings().hiddenQuestTerms === value) {
            return;
        }

        getQuestifySettings().hiddenQuestTerms = value;
        validateIgnoredQuests();
    }, []);

    useEffect(() => {
        if (preventTermsInput === questRelevancy.preventNotificationTerms) {
            return;
        }

        const timeout = setTimeout(() => commitPreventNotificationTerms(preventTermsInput), TERMS_DEBOUNCE_MS);

        return () => clearTimeout(timeout);
    }, [preventTermsInput, questRelevancy.preventNotificationTerms, commitPreventNotificationTerms]);

    useEffect(() => () => {
        commitPreventNotificationTerms(latestPreventTerms.current);
        commitHiddenQuestTerms(latestHiddenTerms.current);
    }, [commitPreventNotificationTerms, commitHiddenQuestTerms]);

    const updatePreventNotificationCombinations = useCallback((combinations: QuestCombinationKey[]) => {
        getQuestifySettings().preventNotificationCombinations = combinations;
        validateIgnoredQuests();
    }, []);

    const updateHiddenQuestCombinations = useCallback((combinations: QuestCombinationKey[]) => {
        getQuestifySettings().hiddenQuestCombinations = combinations;
        validateIgnoredQuests();
    }, []);

    const preventNotificationComboProps = useQuestCombinationSelectProps({ value: questRelevancy.preventNotificationCombinations, onChange: updatePreventNotificationCombinations, taskTypes: allQuestTaskTypes });
    const hiddenQuestComboProps = useQuestCombinationSelectProps({ value: questRelevancy.hiddenQuestCombinations, onChange: updateHiddenQuestCombinations, taskTypes: allQuestTaskTypes });

    return (
        <SettingsCard>
            <SettingsHeader> クエストの関連性 </SettingsHeader>
            <SettingsDescription> Questify の各種設定の対象となる Quest を絞り込みます。キュー待ち、自動完了中、完了済み、またはユーザーの進捗があるクエストは、これらのフィルターの対象外です。 </SettingsDescription>
            <SettingsSubheader> 通知を防ぐ </SettingsSubheader>
            <SettingsComboSelect
                label="選択した報酬とタスクの組み合わせに一致するクエストは、Quest ボタンの表示、バッジ数、新しい Quest のアラートで無視されます。"
                disabled={disabled}
                maxOptionsVisible={7}
                placeholder="報酬とタスクの組み合わせを検索..."
                {...preventNotificationComboProps}
            />
            <SettingsTextInput
                className="margin-top-9"
                label="クエスト名、ゲームタイトル、パブリッシャーにこれらの語句のいずれかが含まれるクエストは、Quest ボタンの表示、バッジ数、新しい Quest のアラートで無視されます。"
                value={preventTermsInput}
                disabled={disabled}
                placeholder="語句をカンマで区切って入力。大文字と小文字は区別されません。"
                onChange={setPreventTermsInput}
                onBlur={() => commitPreventNotificationTerms(preventTermsInput)}
                onKeyDown={event => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        commitPreventNotificationTerms(preventTermsInput);
                    }
                }}
                tooltip={{
                    position: "top",
                    wider: true,
                    text: TERMS_TOOLTIP_TEXT
                }}
            />
            <SettingsSubheader> クエストを隠す </SettingsSubheader>
            <SettingsComboSelect
                label="選択した報酬とタスクの組み合わせに一致するクエストは、Quests ページから隠され、アラートや自動完了を含む Questify のすべての設定で無視されます。"
                disabled={disabled}
                maxOptionsVisible={7}
                placeholder="報酬とタスクの組み合わせを検索..."
                {...hiddenQuestComboProps}
            />
            <SettingsTextInput
                className="margin-top-9"
                label="クエスト名、ゲームタイトル、パブリッシャーにこれらの語句のいずれかが含まれるクエストは、Quests ページから隠され、アラートや自動完了を含む Questify のすべての設定で無視されます。"
                value={hiddenTermsInput}
                disabled={disabled}
                placeholder="語句をカンマで区切って入力。大文字と小文字は区別されません。"
                onChange={setHiddenTermsInput}
                onBlur={() => commitHiddenQuestTerms(hiddenTermsInput)}
                onKeyDown={event => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        commitHiddenQuestTerms(hiddenTermsInput);
                    }
                }}
                tooltip={{
                    position: "top",
                    wider: true,
                    text: TERMS_TOOLTIP_TEXT
                }}
            />
        </SettingsCard>
    );
}
