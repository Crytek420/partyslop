/**
 * The one place that imports PixiJS 3D (served by the server under /vendor/pixi3d/; the pages map
 * the bare "pixi.js" it imports with an import map). Games import from '/js/common/3d/index.js'.
 */
export * from '/vendor/pixi3d/pixijs-3d.min.mjs';
