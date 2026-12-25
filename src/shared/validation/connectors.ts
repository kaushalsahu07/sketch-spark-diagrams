type XY = { x: number; y: number };
export const routes = ["straight", "elbow", "curve"] as const;
export type Route = typeof routes[number];
export type Endpoint = XY & { id?: string; anchor?: XY };
export const MAX_BENDS = 64;
export type Link = { start: Endpoint; end: Endpoint; route: Route; arrow: boolean; bends?: XY[] };
