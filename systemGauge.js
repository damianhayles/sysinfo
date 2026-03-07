import Clutter from 'gi://Clutter';
import St from 'gi://St';
import GLib from 'gi://GLib';

// Gauge drawing constants
const START = Math.PI * (1 - (1/8));
const END = START + (Math.PI * (1.25));

export class SystemGauge {
    constructor({
        label = '',
        unit = '',
        min = 0,
        max = 100,
        width = 90,
        height = 90,
        formatter = null,
        baseColor = [0.3, 0.7, 0.3],
    }) {
        this.value = min;
        this._displayValue = min;
        this._animId = null;
        this.min = min;
        this.max = max;
        this.unit = unit;
        this.formatter = formatter;
        this.baseColor = baseColor;
        this.label = label;

        this.usage = 0;

        
        this.actor = new St.DrawingArea({ reactive: false});
        this.actor.set_width(width);
        this.actor.set_height(height);
        

        this.titleLabel = new St.Label({
            text: label,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this.valueLabel = new St.Label({
            text: `0${unit}`,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this.container = new St.BoxLayout({
            vertical: true,
            x_align: Clutter.ActorAlign.CENTER,
            reactive: true,
            style_class: 'sysinfo-gauge',
            track_hover: true,
            can_focus: true,
        });

        this.titleLabel.add_style_class_name('sysinfo-gauge-label');
        this.valueLabel.add_style_class_name('sysinfo-gauge-value');
        this.container.add_style_class_name('sysinfo-gauge-container');

        this.container.add_child(this.titleLabel);
        this.container.add_child(this.valueLabel);
        this.container.add_child(this.actor);

        this.actor.connect('repaint', (area) => {
            const cr = area.get_context();
            const [width, height] = area.get_surface_size();
            this._drawGauge(cr, width, height);
        });
    }

    setValue(value) {
        value = Math.max(this.min, Math.min(this.max, value));
        this.value = value;
        this._updateLabel();

        if (this._animId) {
            GLib.source_remove(this._animId);
            this._animId = null;
        }

        const start = this._displayValue;
        const end = value;
        const duration = 300; // milliseconds
        const startTime = GLib.get_monotonic_time();

        this._animId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            const now = GLib.get_monotonic_time();
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / (duration * 1000));

            const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic

            this._displayValue = start + (end - start) * eased;
            this.actor.queue_repaint();

            if (t >= 1) {
                this._displayValue = end;
                this._animId = null;
                return GLib.SOURCE_REMOVE;
            }
            
            return GLib.SOURCE_CONTINUE;
        });
    }

    setLabel(text) {
        this.titleLabel.text = text;
    }

    _updateLabel() {
        const valueText = this.formatter
            ? this.formatter(this.value)
            : `${this.value.toFixed(2)}${this.unit}`;
        this.valueLabel.text = valueText;
    }

    _normalize() {
        if (this.max === this.min) return 0;
        return Math.max(
            0,
            Math.min(1, (this._displayValue - this.min) / (this.max - this.min))
        );
    }

    _lerp(a, b, t) {
        return a + (b - a) * t;
    }

    _getUsageColor(fraction) {
        const[r0, g0, b0] = this.baseColor;

        const r1 = 1.0, g1 = 0.0, b1 = 0.0;

        const r = this._lerp(r0, r1, fraction);
        const g = this._lerp(g0, g1, fraction);
        const b = this._lerp(b0, b1, fraction);

        return [r, g, b];
    }

    _drawGauge(cr, width, height) {
        const centerX = width / 2;
        const centerY = height / 2;
        const radius = Math.min(width, height) * 1.5 / 4 - 2;

        const fraction = this._normalize();
        const angle = START + ((END - START) * fraction);

        // Background circle
        cr.setSourceRGBA(0.2, 0.2, 0.2, 0.3);
        cr.setLineWidth(15);
        cr.arc(centerX, centerY, radius, START, END);
        cr.stroke();

        // Usage arc
        const dangerT = Math.pow(fraction, 1.5);
        const [r, g, b] = this._getUsageColor(dangerT);
        cr.setSourceRGBA(r, g, b, 0.9);
        cr.setLineWidth(15);
        cr.arc(centerX, centerY, radius, START, angle);
        cr.stroke();
    }

}