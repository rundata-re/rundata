/**
 * /carte's rain rings (carte.ts) are a layer of their own over the map, so that their pulse moves only that layer's
 * opacity, without drawing the map again. A ring must never hide a station's figure, a place's name nor a point: the layer is cut where
 * each is drawn, and the ring seems to pass under them.
 *
 * `trous` gives the cuts, in the map's units: around each text's box (a figure or a name: left, top, width, height), a margin for its
 * white outline; around each point (x, y, its width on screen in pixels), a disc a pixel wider. `k` is the map's units
 * per pixel. Pure, for the page's script.
 */
export const trous = (figs: number[][], dots: number[][], k: number): [string, Record<string, number>][] => [
  ...figs.map(([x, y, w, h]): [string, Record<string, number>] => ["rect", { x: x - 2 * k, y: y - 2 * k, width: w + 4 * k, height: h + 4 * k }]),
  ...dots.map(([cx, cy, d]): [string, Record<string, number>] => ["circle", { cx, cy, r: (d / 2 + 1) * k }]),
];
