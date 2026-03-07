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
    static SCALES = [1, 5, 10, 20, 50, 100, 200, 500, 1000];

    constructor(metadata) {
        super(metadata);
        this.label = null;
        this.timeoutId = null;
        this.lastCPU = null;
        this.lastNetwork = null;
        this.currentUnitDown = 'B/s';
        this.currentUnitUp = 'B/s';
        this.scaleDown = 1;
        this.scaleUp = 1;
        this.scaleIndexDown = 0; // Index into SCALES array
        this.scaleIndexUp = 0;   // Index into SCALES array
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
            label: 'Memory',
            unit: 'GiB',
            min: 0,
            max: this.totalRamGiB,
            baseColor: [0.4, 0.8, 0.4], // green
            formatter: v => `${v.toFixed(2)}/${this.totalRamGiB.toFixed(2)}GiB`  
        });

        this.cpuGauge = new SystemGauge({
            label: 'CPU',
            unit: '%',
            min: 0,
            max: 100,
            baseColor: [0.4, 0.4, 0.8], // blue
            formatter: v => `${v.toFixed(2)}%`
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
            unit: '%',
            min: 0,
            max: 100,
            color: [0.4, 0.4, 0.9],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.ramGraph = new HistoryGraph({
            title: 'Memory Usage',
            width: 500,
            height: 250,
            unit: '%',
            min: 0,
            max: 100,
            color: [0.4, 0.8, 0.4],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.swapGraph = new HistoryGraph({
            title: 'Swap Usage',
            width: 500,
            height: 250,
            unit: '%',
            min: 0,
            max: 100,
            color: [0.8, 0.4, 0.8],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.networkDownGraph = new HistoryGraph({
            title: 'Network Down',
            width: 500,
            height: 250,
            unit: 'B/s',
            min: 0,
            max: SysInfoExtension.SCALES[0],
            color: [0.9, 0.6, 0.3],
            maxPoints: 60,
            gridY: 4,
            gridX: 6,
        });

        this.networkUpGraph = new HistoryGraph({
            title: 'Network Up',
            width: 500,
            height: 250,
            unit: 'B/s',
            min: 0,
            max: SysInfoExtension.SCALES[0],
            color: [0.3, 0.6, 0.9],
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
            this.swapGraph,
            this.networkDownGraph,
            this.networkUpGraph,
        ];

        this.graphStack.connect(
            'button-press-event',
            () => this._toggleGraph()
        );

        this.graphs.forEach((graph, i) => {
            this.graphStack.add_child(graph.container);
   
            if (i !== 0)
                graph.container.hide();
        });

        /*
        this.graphStack.connect(
            'button-press-event',
            () => this._toggleGraph()
        );
        */

        this.gaugeBox = new St.BoxLayout({
            vertical: false,
            reactive: true,
            track_hover: true,
            can_focus: true,
            style_class: 'sysinfo-gauge-box',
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
        this.swapGraph = null;
        this.networkDownGraph = null;
        this.networkUpGraph = null;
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

    getSwapUsagePercent() {
        let [ok, contents] = GLib.file_get_contents('/proc/meminfo');
        if (!ok) return null;

        let total = 0;
        let free = 0;

        for (let line of contents.toString().split('\n')) {
            if (line.startsWith('SwapTotal:')) {
                total = parseInt(line.split(/\s+/)[1]);
            } else if (line.startsWith('SwapFree:')) {
                free = parseInt(line.split(/\s+/)[1]);
            }
        }

        if (!total) return null;
        return ((total - free) / total) * 100;
    }

    getTotalSwapGiB() {
        let [ok, contents] = GLib.file_get_contents('/proc/meminfo');
        if (!ok) return null;

        for (let line of contents.toString().split('\n')) {
            if (line.startsWith('SwapTotal:')) {
                let total = parseInt(line.split(/\s+/)[1]);
                return total / 1024 / 1024; // in GiB
            }
        }
        return null;
    }

    readNetwork() {
        let [ok, contents] = GLib.file_get_contents('/proc/net/dev');
        if (!ok) return null;

        let lines = contents.toString().split('\n');
        let totalRx = 0;
        let totalTx = 0;

        for (let line of lines.slice(2)) { // Skip header lines
            let parts = line.trim().split(/\s+/);
            if (parts.length < 17) continue;
            let iface = parts[0].replace(':', '');
            if (iface === 'lo') continue; // Skip loopback
            totalRx += parseInt(parts[1]); // bytes received
            totalTx += parseInt(parts[9]); // bytes transmitted
        }

        return { rx: totalRx, tx: totalTx };
    }

    getScaledValue(value) {
        if (value < 1000) return { scaled: value, unit: 'B/s' };
        value /= 1000;
        if (value < 1000) return { scaled: value, unit: 'KB/s' };
        value /= 1000;
        if (value < 1000) return { scaled: value, unit: 'MB/s' };
        value /= 1000;
        return { scaled: value, unit: 'GB/s' };
    }

    getScaleFactor(unit) {
        switch(unit) {
            case 'B/s': return 1;
            case 'KB/s': return 1000;
            case 'MB/s': return 1000000;
            case 'GB/s': return 1000000000;
        }
    }

    rescaleGraph(graph, factor, maxScale) {
        graph.values = graph.values.map(v => v !== null ? v * factor : null);
        graph.max = maxScale;
    }

    advanceNetworkScale(graph, isDown) {
        const scaleIndex = isDown ? this.scaleIndexDown : this.scaleIndexUp;
        const unitProp = isDown ? 'currentUnitDown' : 'currentUnitUp';
        const scaleProp = isDown ? 'scaleDown' : 'scaleUp';
        const indexProp = isDown ? 'scaleIndexDown' : 'scaleIndexUp';

        // Check if we can advance within current unit
        if (scaleIndex < SysInfoExtension.SCALES.length - 1) {
            this[indexProp]++;
            graph.max = SysInfoExtension.SCALES[this[indexProp]];
        } else {
            // Need to advance to next unit
            const currentUnit = this[unitProp];
            let nextUnit = currentUnit;
            let nextScale = 1;

            if (currentUnit === 'B/s') {
                nextUnit = 'KB/s';
                nextScale = 1000;
            } else if (currentUnit === 'KB/s') {
                nextUnit = 'MB/s';
                nextScale = 1000000;
            } else if (currentUnit === 'MB/s') {
                nextUnit = 'GB/s';
                nextScale = 1000000000;
            }

            // Update unit and scale
            this[unitProp] = nextUnit;
            this[scaleProp] = nextScale;
            this[indexProp] = 0;
            graph.max = SysInfoExtension.SCALES[0];
            graph.setTitle(nextUnit);
            
            // Rescale all existing values to the new unit
            this.rescaleGraph(graph, 1 / 1000, SysInfoExtension.SCALES[0]);
        }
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

        this.ramGauge.setValue(memGiB);
        memText = memPercent !== null ? `  Mem: ${memPercent.toFixed(0)}%` : '';

        this.ramGraph.push(memPercent);

        /* Update Swap Data */
        let swapPercent = this.getSwapUsagePercent();
        this.swapGraph.push(swapPercent);

        /* Update Network Data */
        let currentNetwork = this.readNetwork();
        if (currentNetwork && this.lastNetwork) {
            let rawRxRate = (currentNetwork.rx - this.lastNetwork.rx); // B/s
            let rawTxRate = (currentNetwork.tx - this.lastNetwork.tx); // B/s

            // Handle Down
            let { scaled: scaledRx, unit: unitRx } = this.getScaledValue(rawRxRate);
            if (unitRx !== this.currentUnitDown) {
                let newScale = this.getScaleFactor(unitRx);
                let oldScale = this.scaleDown;
                let shouldChange = true;
                if (newScale < oldScale) { // scaling down
                    let factor = oldScale / newScale;
                    let maxRescaled = Math.max(...this.networkDownGraph.values.filter(v => v !== null).map(v => v * factor));
                    if (maxRescaled >= SysInfoExtension.SCALES[this.scaleIndexDown]) {
                        shouldChange = false;
                        // scale scaledRx to current unit
                        scaledRx = scaledRx * (newScale / oldScale);
                    }
                }
                if (shouldChange) {
                    this.currentUnitDown = unitRx;
                    this.scaleDown = newScale;
                    this.scaleIndexDown = 0;
                    this.networkDownGraph.setTitle(unitRx);
                    // Rescale existing values to new unit
                    this.rescaleGraph(this.networkDownGraph, oldScale / newScale, SysInfoExtension.SCALES[0]);
                }
            }
            
            // Check if scaled value exceeds current max and advance scale if needed
            while (scaledRx > SysInfoExtension.SCALES[this.scaleIndexDown]) {
                this.advanceNetworkScale(this.networkDownGraph, true);
            }
            this.networkDownGraph.push(scaledRx);

            // Handle Up
            let { scaled: scaledTx, unit: unitTx } = this.getScaledValue(rawTxRate);
            if (unitTx !== this.currentUnitUp) {
                let newScale = this.getScaleFactor(unitTx);
                let oldScale = this.scaleUp;
                let shouldChange = true;
                if (newScale < oldScale) { // scaling down
                    let factor = oldScale / newScale;
                    let maxRescaled = Math.max(...this.networkUpGraph.values.filter(v => v !== null).map(v => v * factor));
                    if (maxRescaled >= SysInfoExtension.SCALES[this.scaleIndexUp]) {
                        shouldChange = false;
                        // scale scaledTx to current unit
                        scaledTx = scaledTx * (newScale / oldScale);
                    }
                }
                if (shouldChange) {
                    this.currentUnitUp = unitTx;
                    this.scaleUp = newScale;
                    this.scaleIndexUp = 0;
                    this.networkUpGraph.setTitle(unitTx);
                    // Rescale existing values to new unit
                    this.rescaleGraph(this.networkUpGraph, oldScale / newScale, SysInfoExtension.SCALES[0]);
                }
            }
            
            // Check if scaled value exceeds current max and advance scale if needed
            while (scaledTx > SysInfoExtension.SCALES[this.scaleIndexUp]) {
                this.advanceNetworkScale(this.networkUpGraph, false);
            }
            this.networkUpGraph.push(scaledTx);
        }
        this.lastNetwork = currentNetwork;

        /* Update Label */
        this.label.text = `CPU: ${usage.toFixed(0)}%${memText}`;
    }
}