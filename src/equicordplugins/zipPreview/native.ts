/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NativeSettings } from "@main/settings";
import { dialog, IpcMainInvokeEvent } from "electron";

const DISCORD_ATTACHMENT_BASE_URL = "https://cdn.discordapp.com/attachments/";
const MAX_ZIP_BYTES = 50 * 1024 * 1024;

export async function fetchDiscordAttachment(
    _: IpcMainInvokeEvent,
    pathAndQuery: string
): Promise<{ success: boolean; data?: ArrayBuffer; error?: string; }> {
    try {
        const attachmentUrl = getDiscordAttachmentUrl(pathAndQuery);
        if (!attachmentUrl) return { success: false, error: "無効なDiscord添付ファイルパス" };

        if (!NativeSettings.store.plugins.ZipPreview?.skipConfirmation) {
            const previewDialog = await dialog.showMessageBox({
                title: "ZIP添付ファイルのプレビュー",
                message: "Discordがプレビュー用にこのZIP添付ファイルを取得しようとしています。",
                type: "question",
                detail: `Attachment: ${getAttachmentFileName(pathAndQuery)}\n\nIf you did not request this intentionally, choose Cancel.`,
                buttons: ["キャンセル", "ZIPをプレビュー"],
                checkboxLabel: "Don't ask again for any ZIP attachment"
            });
            if (previewDialog.response !== 1) return { success: false, error: "ZIPプレビューがキャンセルされました。" };

            if (previewDialog.checkboxChecked) {
                NativeSettings.store.plugins.ZipPreview = { skipConfirmation: true };
            }
        }

        const response = await fetch(attachmentUrl);
        if (!response.ok) return { success: false, error: `Fetch failed: ${response.status} ${response.statusText}` };

        return {
            success: true,
            data: await readLimitedResponse(response)
        };
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "不明なエラー" };
    }
}

export function resetConfirmation() {
    delete NativeSettings.store.plugins.ZipPreview;
}

async function readLimitedResponse(response: Response): Promise<ArrayBuffer> {
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_ZIP_BYTES) {
        throw new Error("ZIPが大きすぎてプレビューできません。");
    }

    if (!response.body) {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > MAX_ZIP_BYTES) throw new Error("ZIPが大きすぎてプレビューできません。");
        return buffer;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        totalBytes += value.byteLength;
        if (totalBytes > MAX_ZIP_BYTES) {
            await reader.cancel();
            throw new Error("ZIPが大きすぎてプレビューできません。");
        }

        chunks.push(value);
    }

    const result = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return result.buffer;
}

function getAttachmentFileName(pathAndQuery: string): string {
    const path = pathAndQuery.split("?", 1)[0];
    const fileName = path.split("/").at(-1);
    return fileName ? decodeURIComponent(fileName) : "不明な添付ファイル";
}

function getDiscordAttachmentUrl(pathAndQuery: string): URL | null {
    if (!isValidDiscordAttachmentPathAndQuery(pathAndQuery)) return null;

    const url = new URL(pathAndQuery, DISCORD_ATTACHMENT_BASE_URL);
    return url.origin === "https://cdn.discordapp.com" && url.pathname.startsWith("/attachments/")
        ? url
        : null;
}

function isValidDiscordAttachmentPathAndQuery(pathAndQuery: string): boolean {
    if (
        pathAndQuery.includes("\\")
        || pathAndQuery.includes("..")
        || pathAndQuery.includes("://")
        || pathAndQuery.startsWith("/")
        || pathAndQuery.startsWith("//")
    ) {
        return false;
    }

    const path = pathAndQuery.split("?", 1)[0];
    const parts = path.split("/");

    return parts.length >= 3
        && /^\d+$/.test(parts[0])
        && /^\d+$/.test(parts[1])
        && parts.slice(2).every(part => part.length > 0);
}
