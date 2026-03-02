import Clutter from 'gi://Clutter';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import GLib from 'gi://GLib';
import St from 'gi://St';

import { DiskManager } from './diskManager.js';
import { HistoryGraph } from './historyGraph.js';
import { SystemGauge } from './systemGauge.js';
import { SysInfoBox } from './sysInfoBox.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

export default class SysInfoExtension extends Extension {
    constructor(metadata) {
        super(metadata);
        this.label = null;
        this.timeoutId = null;
        this.lastCPU = null;
    }

    enable() {
        if (this.button) {
            return;
        }

        this.button = new PanelMenu.Button(0.0, 'SysInfo');
        
        this.label = new St.Label({
            text: "Loading...",
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this.label.set_width(150);
        this.label.clutter_text.set_x_align(Clutter.ActorAlign.CENTER);

        this.actor = new St.DrawingArea({
            reactive: true
        });
        this.actor.set_width(2000);
        this.actor.set_height(1000);

        this.totalRamGiB = this.getTotalMemoryGiB();
        if (!this.totalRamGiB || this.totalRamGiB <= 0)
            this.totalRamGiB = 8; // Fallback to 8 GiB


        /* Create Gauges */        
        this.ramGauge = new SystemGauge({
            label: 'Mem',
            unit: 'GiB',
            min: 0,
            max: this.totalRamGiB,
            baseColor: [0.4, 0.8, 0.4], // green
            formatter: v => `${v.toFixed(2)}/${this.totalRamGiB.toFixed(2)} GiB`  
        });

        this.cpuGauge = new SystemGauge({
            label: 'CPU',
            unit: '%',
            min: 0,
            max: 100,
            baseColor: [0.4, 0.4, 0.8], // blue
            formatter: v => `${v.toFixed(2)} %`
        });

        /* Create Disk Gauge(s) */
        this.diskBox = new St.BoxLayout({
            vertical: false,
        });
        
        this.diskGauges = new Map();

        this.diskManager = new DiskManager({
            onAdd: (path, info) => {
                const gauge = new SystemGauge({
                    label: this.formatMountLabel(path),
                    unit: 'GB',
                    min: 0,
                    max: info.total / 1e9,
                    baseColor: [0.4, 0.8, 0.4], // green
                    formatter: v => `${v.toFixed(1)}/${(info.total / 1e9).toFixed(1)} GB`  
                });
                gauge.titleLabel.add_style_class_name('sysinfo-gauge-label');
                gauge.container.add_style_class_name('sysinfo-gauge-container');
                
                this.diskGauges.set(path, gauge);
                this.diskBox.add_child(gauge.container);
            },
            onRemove: path => {
                const gauge = this.diskGauges.get(path);
                if (gauge) {
                    this.diskBox.remove_child(gauge.container);
                    this.diskGauges.delete(path);
                }
            },
            onUpdate: (path, info) => {
                const gauge = this.diskGauges.get(path);
                if (gauge) {
                    gauge.setValue(info.used / 1e9);
                }
            }
        });


        /* Create Graphs */
        this.cpuGraph = new HistoryGraph({
            title: 'CPU Usage',
            width: 500,
            height: 250,
            min: 0,
            max: 100,
            color: [0.4, 0.4, 0.9],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.ramGraph = new HistoryGraph({
            title: 'Mem Usage',
            width: 500,
            height: 250,
            min: 0,
            max: 100,
            color: [0.4, 0.8, 0.4],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.graphStack = new St.BoxLayout({
            vertical: false,
            reactive: true,
            track_hover: true,
            can_focus: true,
            style_class: 'sysinfo-graph',
        });

        this.graphIndex = 0;
        this.graphs = [
            this.cpuGraph,
            this.ramGraph,
        ];

        this.graphs.forEach((graph, i) => {
            this.graphStack.add_child(graph.container);

            graph.actor.connect(
                'button-press-event',
                () => this._toggleGraph()
            );
   
            if (i !== 0)
                graph.container.hide();
        });

        this.graphStack.set_reactive(true);
        /*
        this.graphStack.connect(
            'button-press-event',
            () => this._toggleGraph()
        );
        */

        this. gaugeBox = new St.BoxLayout({
            vertical: false,
        });

        this.gaugeBox.add_child(this.cpuGauge.container);
        this.gaugeBox.add_child(this.ramGauge.container);

        this.leftColumn = new St.BoxLayout({
            vertical: true,
            x_align: Clutter.ActorAlign.START,
        });

        this.sysInfoBox = new SysInfoBox();

        this.leftColumn.add_child(this.gaugeBox);
        this.leftColumn.add_child(this.sysInfoBox.getActor());

        /* Main Container */
        const mainContainer = new St.BoxLayout({
            vertical: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        mainContainer.add_style_class_name('sysinfo-main-container');
        // this.graphStack.add_style_class_name('sysinfo-graph');

        // mainContainer.add_child(this.diskBox);
        mainContainer.add_child(this.leftColumn);
        mainContainer.add_child(this.graphStack);

        this.button.menu.box.add_child(mainContainer);

        this.actor.connect('repaint', (area) => {
            const cr = area.get_context();
            const [width, height] = area.get_surface_size();
            this._drawGauge(cr, width, height);
        });

        this.button.add_child(this.label);
        Main.panel.addToStatusArea('sysinfo', this.button);
        
        this.updateStats();

        
        /* Timer for updating stats */
        this.timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            1,
            () => {
                this.updateStats();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    disable() {
        if (this.timeoutId) {
            GLib.source_remove(this.timeoutId);
            this.timeoutId = null;
        }

        if (this.button) {
            this.button.destroy();
            this.button = null;
        }

        if (this.label) {
            this.label.destroy();
            this.label = null;
        }

        this.diskManager?.destroy();
        this.diskBox?.destroy();
        this.diskGauges?.clear();

        this.cpuGraph = null;
        this.ramGraph = null;
    }

    _toggleGraph() {
        if (!this.graphs || this.graphs.length === 0)
            return;

        this.graphs[this.graphIndex].container.hide();

        this.graphIndex = (this.graphIndex + 1) % this.graphs.length;

        this.graphs[this.graphIndex].container.show();
    }

    formatMountLabel(mount) {
        if (mount === '/') return 'Root';
        if (mount === '/home') return 'Home';
        return mount.split('/').filter(Boolean).pop() || mount;
    }

    readCPU() {
        let [ok, contents] = GLib.file_get_contents('/proc/stat');
        if (!ok) return null;

        let cpuLine = contents
            .toString()
            .split('\n')
            .find(line => line.startsWith('cpu '));
        if (!cpuLine) return null;

        let parts = cpuLine.split(/\s+/).slice(1).map(Number);
        let idle = parts[3];
        let total = parts.reduce((a, b) => a + b, 0);

        return { idle, total };
    }

    getMemoryUsagePercent() {
        let [ok, contents] = GLib.file_get_contents('/proc/meminfo');
        if (!ok) return null;

        let total = 0;
        let available = 0;

        for (let line of contents.toString().split('\n')) {
            if (line.startsWith('MemTotal:')) {
                total = parseInt(line.split(/\s+/)[1]);
            } else if (line.startsWith('MemAvailable:')) {
                available = parseInt(line.split(/\s+/)[1]);
            }
        }

            if (!total) return null;
            return ((total - available) / total) * 100;

    }

    getTotalMemoryGiB() {
        let [ok, contents] = GLib.file_get_contents('/proc/meminfo');
        if (!ok) return null;

        let total = 0;

        for (let line of contents.toString().split('\n')) {
            if (line.startsWith('MemTotal:')) {
                total = parseInt(line.split(/\s+/)[1]);
                return total / 1024 / 1024; // in GiB
            }
        }
        return null;
    }

    getMemoryUsageGiB() {
        let [ok, contents] = GLib.file_get_contents('/proc/meminfo');
        if (!ok) return null;

        let total = 0;
        let available = 0;

        for (let line of contents.toString().split('\n')) {
            if (line.startsWith('MemTotal:')) {
                total = parseInt(line.split(/\s+/)[1]);
            } else if (line.startsWith('MemAvailable:')) {
                available = parseInt(line.split(/\s+/)[1]);
            }
        }

        if (!total) return null;
        return (total - available) / 1024 / 1024; // in GiB
    }

    updateStats() {
        /* Update CPU Data */
        let currentCPU = this.readCPU();
        if (!currentCPU) return;

        let usage = 0;

        if (this.lastCPU) {
            let idleDiff = currentCPU.idle - this.lastCPU.idle;
            let totalDiff = currentCPU.total - this.lastCPU.total;
            usage = (1 - idleDiff / totalDiff) * 100;
        }

        this.lastCPU = currentCPU;
        this.cpuGauge.setValue(usage);
        this.cpuGraph.push(usage);

        /* Update RAM Data */
        let memPercent = this.getMemoryUsagePercent();
        let memText = '';

        const memGiB = this.getMemoryUsageGiB();

        /*
        if (memGiB !== null && this.ramGauge.unit == 'GiB') {
            this.ramGauge.setValue(memGiB);
            memText = memPercent !== null ? ` | Mem: ${memGiB.toFixed(1)}/${this.totalRamGiB.toFixed(1)}GiB` : '';
        }
        if (memPercent !== null && this.ramGauge.unit == '%') {
            this.ramGauge.setValue(memPercent);
            memText = memPercent !== null ? ` | Mem: ${memPercent.toFixed(1)}%` : '';
        }
        */

        this.ramGauge.setValue(memGiB);
        memText = memPercent !== null ? `  Mem: ${memPercent.toFixed(0)}%` : '';

        this.ramGraph.push(memPercent);

        /* Update Label */
        this.label.text = `CPU: ${usage.toFixed(0)}%${memText}`;
    }
}