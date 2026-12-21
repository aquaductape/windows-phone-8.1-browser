// Development-only reference poses (?inspect=…&frame=…). Vite folds `inspection`
// to null in production, so every caller and this module disappear from the build.
export const inspection=import.meta.env.DEV?new URLSearchParams(location.search):null;
export const inspectedFrame=match=>match(inspection.get('inspect')??'')&&inspection.has('frame')?Number(inspection.get('frame')):undefined;
