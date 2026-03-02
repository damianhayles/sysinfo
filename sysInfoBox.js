import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

export class SysInfoBox {
    constructor() {
        this.box = new St.BoxLayout({
            vertical: true,
            style_class: 'system-info-box',
            x_expand: false,
            y_expand: false,
            x_align: Clutter.ActorAlign.START,
        });

        this.modelInfoLabel = this._createWrappedLabel(this._getComputerModel());
        this.cpuInfoLabel = this._createWrappedLabel(this._getCPUModel());
        this.gpuInfoLabel = this._createWrappedLabel(this._getGPUInfo());
        this.osInfoLabel = this._createWrappedLabel(this._getOSInfo());
        this.kernelInfoLabel = this._createWrappedLabel(this._getKernelInfo());
        this.firmwareInfoLabel = this._createWrappedLabel(this._getFirmwareInfo());

        this.box.add_child(this.modelInfoLabel);
        this.box.add_child(this.cpuInfoLabel);
        this.box.add_child(this.gpuInfoLabel);
        this.box.add_child(this.osInfoLabel);
        this.box.add_child(this.kernelInfoLabel);
        this.box.add_child(this.firmwareInfoLabel);
    }

    getActor() {
        return this.box;
    }


    _createWrappedLabel(text, width = 180) {
        const label = new St.Label({
            text: text,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.START,
            style_class: 'system-info-label',
        });

        const ct = label.clutter_text;
        ct.line_wrap = true;
        ct.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        ct.ellipsize = Pango.EllipsizeMode.NONE;
        label.set_width(width);

        return label;
    }

    _getCPUModel() {
        try {
            const [ok, contents] = GLib.file_get_contents('/proc/cpuinfo');
            if (!ok) return 'CPU: Unknown';

            for (const line of contents.toString().split('\n')) {
                if (line.startsWith('model name')) {
                    return `CPU: ${line.split(':')[1].trim()}`;
                }
            }
        } catch (e) {
            return 'CPU: Unknown';
        }
    }

    _getOSInfo() {
        try {
            const [ok, contents] = GLib.file_get_contents('/etc/os-release');
            if (!ok) return 'OS: Unknown';

            const lines = contents.toString().split('\n');
            const pretty = lines.find(line => line.startsWith('PRETTY_NAME='));
            if (pretty) {
                return `OS: ${pretty.split('=')[1].replace(/"/g, '').trim()}`;
            }
        } catch (e) {
            return 'OS: Unknown';
        }
    }

    _getKernelInfo() {
        try {
            // const [ok, contents] = GLib.file_get_contents('/proc/version');
            const [ok, contents] = GLib.file_get_contents('/proc/sys/kernel/osrelease');
            if (!ok) return 'Kernel: Unknown';

            return `Kernel: ${contents.toString().trim()}`;
        } catch (e) {
            return 'Kernel: Unknown';
        }
    }

    _getComputerModel() {
        try {
            const read = f => {
            const [ok, contents] = GLib.file_get_contents(f);
            return ok ? contents.toString().trim() : null;
        };

        const vendor = read('/sys/devices/virtual/dmi/id/sys_vendor');
        const product = read('/sys/devices/virtual/dmi/id/product_name');

        // const vendor = read('/sys/class/dmi/id/sys_vendor');
        // const product = read('/sys/class/dmi/id/product_name');

        if (vendor && product)
            return `Hardware Model: ${vendor} ${product}`;
        
        } catch (e) {
            return 'Hardware Model: Unknown';
        }
    }

    _getGPUInfo() {
        try {
            const proc = Gio.Subprocess.new(
                ['lspci', '-mm'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
            proc.wait_check(null);

            const out = proc.get_stdout_pipe()
                .read_bytes(4096, null)
                .get_data()
                .toString();

            const gpus = [];

            for (const line of out.split('\n')) {
                if (
                    line.includes('VGA compatible controller') ||
                    line.includes('3D controller') ||
                    line.includes('Display controller')
                ) {
                    const fields = line.match(/"([^"]+)"/g)
                        ?.map(s =>s.replace(/"/g, ''));

                    if (!fields || fields.length < 3)
                        continue;

                    const vendor = fields[1];
                    const model = fields.slice(2).join(' ');

                    gpus.push(`${vendor} ${model}`);
                }
            }

            if (gpus.length === 0)
                return 'GPU: Unknown';

            const uniqueGpus = [...new Set(gpus)];

            if (uniqueGpus.length === 1)
                return `GPU: ${uniqueGpus[0]}`;

            return `GPUs: ${uniqueGpus.join(', ')}`;
        } catch (e) {
            return 'GPU: Unknown';
        }
    }

    _getFirmwareInfo() {
        try {
            const [ok, contents] = GLib.file_get_contents('/sys/class/dmi/id/bios_version');
            if (!ok) return 'Firmware: Unknown';

            const full = contents.toString().trim();
            const version = full.split('_')[0];

            return `Firmware: ${version}`;
        } catch (e) {
            return 'Firmware: Unknown';
        }
    }
}