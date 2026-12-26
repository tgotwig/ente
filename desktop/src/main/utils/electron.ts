import shellescape from "any-shell-escape";
import { app } from "electron/main";
import { exec } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import log from "../log";

export const isDev = !app.isPackaged;

export const isFlatpak =
    process.platform == "linux" &&
    existsSync("/.flatpak-info") &&
    process.execPath.startsWith("/app/");

// Builds of this fork have none, since an update would bring back the stock app.
export const hasUpdateFeed =
    !isFlatpak &&
    existsSync(path.join(process.resourcesPath, "app-update.yml"));

// Persisted and IPC paths use POSIX separators on every platform.
export const posixPath = (platformPath: string) =>
    path.sep == path.posix.sep
        ? platformPath
        : platformPath.split(path.sep).join(path.posix.sep);

export const execAsync = async (command: string | string[]) => {
    const escapedCommand = Array.isArray(command)
        ? shellescape(command)
        : command;
    const startTime = Date.now();
    const result = await execAsync_(
        process.platform == "win32"
            ? escapedCommand
            : `umask 077 && ${escapedCommand}`,
    );
    log.debug(() => `${escapedCommand} (${Date.now() - startTime} ms)`);
    return result;
};

const execAsync_ = promisify(exec);
