import Clutter from 'gi://Clutter';
import St from 'gi://St';

export class HistoryGraph {
    constructor({
        title = '',
        width = 100,
        height = 50,
        unit = '%',
        maxPoints = 60,
        min = 0,
        max = 100,
        color = [0.3, 0.7, 0.9],
        fill = true,
        gridY = 4,
        gridX = 6,
        secondsPerTick = 10,
    }) {
        this.unit = unit;
        this.min = min;
        this.max = max;
        this.maxPoints = maxPoints;
        this.color = color;
        this.fill = fill;
        this.gridY = gridY;
        this.gridX = gridX;
        this.secondsPerTick = secondsPerTick;

        // Parse title for base and unit
        const match = title.match(/^(.+?)\s*\(([^)]+)\)$/);
        this.baseTitle = match ? match[1] : title;
        this.currentUnit = match ? match[2] : unit;

        this.values = new Array(maxPoints).fill(null);

        this.container = new St.BoxLayout({
            vertical: true,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this.marginLeft = 10;
        this.marginRight = 60;
        this.marginTop = 20;
        this.marginBottom = 20;

        if (title) {
            this.titleLabel = new St.Label({
                text: title,
                style_class: 'sysinfo-graph-title',
                x_align: Clutter.ActorAlign.CENTER
            });
            this.titleLabel.clutter_text.set_x_align(Clutter.ActorAlign.CENTER);
            this.container.add_child(this.titleLabel);
        }

        this.actor = new St.DrawingArea({
            reactive: true,
            track_hover: true,
            can_focus: true,
        });
        this.actor.set_width(width);
        this.actor.set_height(height);

        this.container.add_child(this.actor);

        this.actor.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            this._draw(cr, w, h);
        });
    }

    setTitle(unit) {
        this.currentUnit = unit;
        if (this.titleLabel) {
            this.titleLabel.text = `${this.baseTitle} (${unit})`;
        }
    }

    push(value) {
        value = Math.max(this.min, Math.min(this.max, value));
        this.values.shift();
        this.values.push(value);
        this.actor.queue_repaint();
    }

    _normalize(v) {
        if (v === null) return null;
        return (v - this.min) / (this.max - this.min);
    }

    _drawGrid(cr, w, h) {
        const x0 = this.marginLeft;
        const y0 = this.marginTop;
        const x1 = w - this.marginRight;
        const y1 = h - this.marginBottom;

        const graphHeight = y1 - y0;
        const graphWidth = x1 - x0;

        cr.setLineWidth(1);
        cr.setSourceRGBA(1, 1, 1, 0.08);

        // Draw horizontal lines
        for (let i = 0; i <= this.gridY; i++) {
            const t = i / this.gridY;
            const y = y0 + t * graphHeight;
            cr.moveTo(x0, y);
            cr.lineTo(x1, y);
        }

        // Draw vertical lines
        for (let i = 1; i <= this.gridX; i++) {
            const t = i / this.gridX;
            const x = x0 + t * graphWidth;
            cr.moveTo(x, y0);
            cr.lineTo(x, y1);
        }

        cr.stroke();
    }

    _drawGridLabels(cr, w, h) {
        const x0 = this.marginLeft;
        const y0 = this.marginTop;
        const x1 = w - this.marginRight;
        const y1 = h - this.marginBottom;

        const graphHeight = y1 - y0;
        const graphWidth = x1 - x0;

        cr.setSourceRGBA(1, 1, 1, 0.5);
        cr.selectFontFace("Sans", 0, 0);
        cr.setFontSize(10);

        // Y-axis labels
        for (let i = 0; i <= this.gridY; i++) {
            const t = i / this.gridY;
            const value = this.max - t * (this.max - this.min);
            const y = y0 + t * graphHeight;

            const label = value.toFixed(0);
            const extents = cr.textExtents(label);

            cr.moveTo(x1 + 4, y + extents.height / 2);
            // cr.moveTo(x0 - extents.width - 4, y + extents.height / 2);
            cr.showText(`${label} ${this.currentUnit}`);
        }

        // X-axis labels
        for (let i = 1; i <= this.gridX; i++) {
            const t = i / this.gridX;
            const x = x0 + t * graphWidth;

            const seconds =  (this.gridX - i) * this.secondsPerTick;
            const label = `${seconds}s`;
            const extents = cr.textExtents(label);

            cr.moveTo(x - extents.width / 2, y1 + extents.height + 2);
            cr.showText(label);
        }
    }

    _drawGraph(cr, w, h) {
        const x0 = this.marginLeft;
        const y0 = this.marginTop;
        const x1 = w - this.marginRight;
        const y1 = h - this.marginBottom;

        const graphHeight = y1 - y0;
        const graphWidth = x1 - x0;

        const step = graphWidth / (this.maxPoints - 1);

        cr.setLineWidth(1.5);
        cr.setSourceRGBA(...this.color, 0.9);

        let started = false;

        this.values.forEach((v, i) => {
            const n = this._normalize(v);
            if (n === null) return;

            const x = x0 + i * step;
            const y = y1 - n * graphHeight;

            if (!started) {
                cr.moveTo(x, y);
                started = true;
            } else {
                cr.lineTo(x, y);
            }
        });

        cr.stroke();

        if (this.fill && started) {
            cr.lineTo(x1, y1);
            cr.lineTo(x0, y1);
            cr.closePath();
            cr.setSourceRGBA(...this.color, 0.25);
            cr.fill();
        }
    }

    _draw(cr, w, h) {
        cr.setSourceRGBA(0, 0, 0, 0);
        cr.paint();

        this._drawGrid(cr, w, h);
        this._drawGridLabels(cr, w, h);
        this._drawGraph(cr, w, h);
    }
}