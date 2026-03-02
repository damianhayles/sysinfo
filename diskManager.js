import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export class DiskManager {
    constructor(callbacks = {}) {
        this._onAdd = callbacks.onAdd;
        this._onRemove = callbacks.onRemove;
        this._onUpdate = callbacks.onUpdate;

        this._volumeMonitor = Gio.VolumeMonitor.get();
        this._mounts = new Map();
        this._updateTimeout = null;

        this._mountAddedID = this._volumeMonitor.connect(
            'mount-added', (_, mount) => this._handleMountedAdded(mount)
        );
        this._mountRemovedID = this._volumeMonitor.connect(
            'mount-removed', (_, mount) => this._handleMountedRemoved(mount)
        );

        this.refresh();
    }

    destroy() {
        if (this._mountAddedID) {
            this._volumeMonitor.disconnect(this._mountAddedID);
            this._mountAddedID = null;
        }
        if (this._mountRemovedID) {
            this._volumeMonitor.disconnect(this._mountRemovedID);
            this._mountRemovedID = null;
        }
        if (this._updateTimeout) {
            GLib.source_remove(this._updateTimeout);
            this._updateTimeout = null;
        }
        this._mounts.clear();

        this._menu?.destroy();
    }

    refresh() {
        for (const mount of this._volumeMonitor.get_mounts()) {
            this._handleMountedAdded(mount);
        }
    }

    _handleMountedAdded(mount) {
        const root = mount.get_root();
        if (!root) return;

        const path = root.get_path();
        if (!path || this._mounts.has(path)) return;

        const info = this._getUsage(path);
        if (!info) return;

        this._mounts.set(path, info);
        if (this._onAdd) {
            this._onAdd(path, info);
        }

        this._scheduleUpdate();
    }

    _handleMountedRemoved(mount) {
        const path = mount.get_root()?.get_path();
        if (!path) return;

        this._mounts.delete(path);
        if (this._onRemove) {
            this._onRemove(path);
        }
    }

    _scheduleUpdate() {
        if (this._updateTimeout) return;

        this._updateTimeout = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, 1000,
            () => {
                this._updateTimeout = null;
                this._updateAll();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _updateAll() {
        for (const [path] of this._mounts) {
            const info = this._getUsage(path);
            if (info) {
                this._mounts.set(path, info);
                if (this._onUpdate) {
                    this._onUpdate(path, info);
                }
            }
        }
    }

    _getUsage(path) {
        try {
            const file = Gio.File.new_for_path(path);
            const info = file.query_filesystem_info(
                'filesystem::size,filesystem::free',
                // Gio.FileQueryInfoFlags.NONE,
                null
            );

            const total = info.get_attribute_uint64('filesystem::size');
            const free = info.get_attribute_uint64('filesystem::free');
            const used = total - free;
            const percent = total > 0 ? (used / total) * 100 : 0;

            return {
                total,
                used,
                free,
                percent
            };
        } catch (e) {
            log(`DiskManager: Failed to get usage for path ${path}: ${e}`);
            return null;
        }
    }
}