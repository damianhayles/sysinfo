import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup';

export class SysInfoBox {
    constructor() {
        this.textBox = new St.BoxLayout({
            vertical: true,
            reactive: true,
            style_class: 'sysinfo-textbox',
            x_expand: false,
            y_expand: false,
            x_align: Clutter.ActorAlign.START,
            track_hover: true,
            can_focus: true,
        });

        this.textBox.set_width(220);
        this.textBox.set_height(130);

        this.modelInfoLabel = this._createWrappedLabel(this._getComputerModel());   // Hardware Model
        this.osInfoLabel = this._createWrappedLabel(this._getOSInfo());             // OS Information
        this.kernelInfoLabel = this._createWrappedLabel(this._getKernelInfo());     // Kernel Information
        this.firmwareInfoLabel = this._createWrappedLabel(this._getFirmwareInfo()); // Firmware Information

        this.cpuInfoLabel = this._createWrappedLabel(this._getCPUModel());          // CPU Model
        this.gpuInfoLabel = this._createWrappedLabel(this._getGPUInfo());           // GPU Model

        this.localIPLabel = this._createWrappedLabel(this._getLocalIP());           // Local IP Address
        this.publicIPLabel = this._createWrappedLabel('Public IP: Fetching...');    // Public IP Address

        // make separate pages of text
        this.page1 = new St.BoxLayout({
            vertical: true,
            reactive: true,
            x_expand: false,
            y_expand: false,
            x_align: Clutter.ActorAlign.START,
        });
        this.page1.add_child(this.modelInfoLabel);
        this.page1.add_child(this.osInfoLabel);
        this.page1.add_child(this.kernelInfoLabel);
        this.page1.add_child(this.firmwareInfoLabel);

        this.page2 = new St.BoxLayout({
            vertical: true,
            reactive: true,
            x_expand: false,
            y_expand: false,
            x_align: Clutter.ActorAlign.START,
        });
        this.page2.add_child(this.cpuInfoLabel);
        this.page2.add_child(this.gpuInfoLabel);
        this.page2.add_child(this.localIPLabel);
        this.page2.add_child(this.publicIPLabel);


        this.pageIndex = 0;
        this.pages = [
            this.page1,
            this.page2,
        ];

        this.textBox.connect(
            'button-press-event',
            () => this._togglePage()
        );

        this.pages.forEach((page, i) => {
            this.textBox.add_child(page);

            if (i !== 0)
                page.hide();
        });

        this._updatePublicIP();

    }

    getActor() {
        return this.textBox;
    }

    _togglePage() {
        if (!this.pages || this.pages.length === 0)
            return;

        this.pages[this.pageIndex].hide();

        this.pageIndex = (this.pageIndex + 1) % this.pages.length;

        this.pages[this.pageIndex].show();
    }


    _createWrappedLabel(text, width = 180) {
        const label = new St.Label({
            text: text,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.START,
            style_class: 'sysinfo-textbox-label',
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

    _getLocalIP() {
        try {
            const proc = Gio.Subprocess.new(
                ['hostname', '-I'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );

            proc.wait_check(null);

            const out = proc.get_stdout_pipe()
                .read_bytes(256, null)
                .get_data()
                .toString()
                .trim();

            if (!out)
                return 'Local IP: Unknown';

            // hostname -I may return multiple addresses
            const ip = out.split(' ')[0];

            return `Local IP: ${ip}`;
        } catch (e) {
            return 'Local IP: Unknown';
        }
    }

    _updatePublicIP() {
        try {
            const session = new Soup.Session();
            const message = Soup.Message.new('GET', 'https://api.ipify.org');

            session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null,
                (session, result) => {
                    try {
                        const bytes = session.send_and_read_finish(result);
                        const ip = new TextDecoder().decode(bytes.get_data()).trim();

                        if (this.publicIPLabel)
                            this.publicIPLabel.set_text(`Public IP: ${ip}`);
                    } catch (e) {
                        if (this.publicIPLabel)
                            this.publicIPLabel.set_text('Public IP: Unknown');
                    }
                }
            );
        } catch (e) {
            if (this.publicIPLabel)
                this.publicIPLabel.set_text('Public IP: Unknown');
        }
    }
}