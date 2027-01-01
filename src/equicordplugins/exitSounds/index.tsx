/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { playAudio } from "@api/AudioPlayer";
import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Devs } from "@utils/constants";
import { classNameFactory } from "@utils/css";
import definePlugin, { OptionType } from "@utils/types";
import { findComponentByCodeLazy } from "@webpack";
import { Constants, GuildStore, IconUtils, MediaEngineStore, Menu, RestAPI, SearchableSelect, SelectedChannelStore, showToast,TextInput } from "@webpack/common";

const cl = classNameFactory("vc-exitsounds-");

const PlayIcon = findComponentByCodeLazy("4.96v14.08c0");

function GuildSelector() {
    const { soundGuildId } = settings.use(["soundGuildId"]);
    const options = Object.values(GuildStore.getGuilds()).map(g => ({
        value: g.id,
        label: g.name
    }));

    return (
        <SearchableSelect
            options={options}
            value={options.find(o => o.value === soundGuildId)?.value}
            placeholder="サーバーを選択..."
            maxVisibleItems={6}
            closeOnSelect={true}
            onChange={v => settings.store.soundGuildId = v}
            renderOptionPrefix={o => {
                const guild = GuildStore.getGuild(o?.value);
                if (!guild?.icon) return null;
                return (
                    <img
                        className={cl("guild-icon")}
                        src={IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 32 })!}
                    />
                );
            }}
        />
    );
}

function SoundIdInput() {
    const { soundId } = settings.use(["soundId"]);

    return (
        <div className={cl("input-row")}>
            <div className={cl("input-wrapper")}>
                <TextInput
                    value={soundId}
                    onChange={v => settings.store.soundId = v}
                    placeholder="サウンドIDを入力..."
                />
            </div>
            <Button
                onClick={() => playAudio(`https://${window.GLOBAL_ENV.CDN_HOST}/soundboard-sounds/${soundId}`, { volume: 50 })}
                disabled={!soundId}
            >
                <PlayIcon color="currentColor" />
            </Button>
        </div>
    );
}

const settings = definePluginSettings({
    soundGuildId: {
        type: OptionType.COMPONENT,
        description: "サウンドのあるサーバーを選択してください。",
        component: GuildSelector
    },
    soundId: {
        type: OptionType.COMPONENT,
        description: "再生したいサウンドのIDを入力してください。",
        component: SoundIdInput
    }
});

const SoundButtonContext: NavContextMenuPatchCallback = (children, { sound }: { sound: { soundId: string; guildId: string; }; }) => {
    children.splice(1, 0,
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="set-global-exit-sound"
                label="グローバルな退出音に設定"
                icon={PlayIcon}
                leadingAccessory={{ type: "icon", icon: PlayIcon }}
                action={() => {
                    settings.store.soundGuildId = sound.guildId;
                    settings.store.soundId = sound.soundId;
                }}
            />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "ExitSounds",
    description: "ボイスチャンネルから切断したときにサウンドボードのサウンドを再生します。",
    tags: ["Fun", "Voice"],
    authors: [Devs.prism],
    dependencies: ["AudioPlayerAPI"],
    settings,
    contextMenus: {
        "sound-button-context": SoundButtonContext
    },
    patches: [
        {
            find: 'type:"VOICE_CHANNEL_SHOW_FEEDBACK"',
            replacement: {
                match: /disconnect\(\)\{/,
                replace: "async $& await $self.onDisconnect();"
            }
        }
    ],
    async onDisconnect() {
        const { soundGuildId, soundId } = settings.store;
        if (!soundGuildId || !soundId || MediaEngineStore.isDeaf()) return;

        const voiceId = SelectedChannelStore.getVoiceChannelId();
        if (!voiceId) return;

        try {
            await RestAPI.post({
                url: Constants.Endpoints.SEND_SOUNDBOARD_SOUND(voiceId),
                body: {
                    sound_id: soundId,
                    source_guild_id: soundGuildId
                }
            });
        } catch {
            showToast({ text: "おっと！何か問題が発生しました。", variant: "critical" });
        }
    }
});
