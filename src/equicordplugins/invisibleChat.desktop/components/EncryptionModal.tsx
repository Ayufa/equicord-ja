/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2023 Vendicated and contributors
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

import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { encrypt } from "@equicordplugins/invisibleChat.desktop/index";
import { insertTextIntoChatInputBox } from "@utils/discord";
import { RenderModalProps } from "@vencord/discord-types";
import { Modal, openModal, React, TextInput } from "@webpack/common";

function EncModal(props: RenderModalProps) {
    const [secret, setSecret] = React.useState("");
    const [cover, setCover] = React.useState("");
    const [password, setPassword] = React.useState("password");
    const [noCover, setNoCover] = React.useState(false);

    const isValid = secret && (noCover || (cover && cover.trim().split(" ").length > 1));

    const onSend = () => {
        if (!isValid) return;
        const encrypted = encrypt(secret, password, noCover ? "d d" : cover);
        const toSend = noCover ? encrypted.replaceAll("d", "") : encrypted;
        if (!toSend) return;

        insertTextIntoChatInputBox(toSend);

        props.onClose();
    };

    return (
        <Modal
            {...props}
            size="sm"
            title="メッセージを暗号化"
            actions={[
                {
                    text: "送信",
                    variant: "primary",
                    disabled: !isValid,
                    onClick: onSend
                },
                {
                    text: "キャンセル",
                    variant: "secondary",
                    onClick: props.onClose
                }
            ]}
        >
            <Heading style={{ marginTop: "10px" }}>シークレット</Heading>
            <TextInput
                onChange={(e: string) => {
                    setSecret(e);
                }}
            />
            <Heading style={{ marginTop: "10px" }}>カバー（2単語以上！！）</Heading>
            <TextInput
                disabled={noCover}
                onChange={(e: string) => {
                    setCover(e);
                }}
            />
            <Heading style={{ marginTop: "10px" }}>パスワード</Heading>
            <TextInput
                style={{ marginBottom: "20px" }}
                defaultValue={"password"}
                onChange={(e: string) => {
                    setPassword(e);
                }}
            />
            <FormSwitch
                title="カバーを使わない"
                value={noCover}
                onChange={(e: boolean) => {
                    setNoCover(e);
                }}
            />
        </Modal>
    );
}

export function buildEncModal(): any {
    openModal(props => <EncModal {...props} />);
}
