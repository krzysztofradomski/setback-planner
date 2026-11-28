// Usage tracking for the owner's statistics page. Nothing is stored on the device: the campaign label comes from the
// link, and `visit` is a random id kept in memory for one page load only, so events of one visit can be read together.
import { z } from 'zod';
import { campaignLabel } from './attribution.ts';

export const funnelSteps = ['visit', 'parcel', 'house', 'view3d', 'report', 'share', 'video'] as const;
export type FunnelStep = typeof funnelSteps[number];
export const funnelSource = (value: unknown) => campaignLabel(value) ?? 'direct';
/** The campaign label marketers set on the link: campaign first, then showroom/event, then source. */
export function sourceOf(a: Partial<Record<string, string>> | null): string {
  return funnelSource(a?.utm_campaign ?? a?.campaign ?? a?.showroom ?? a?.event ?? a?.utm_source);
}

const text = (max: number) => z.string().trim().max(max);
const model = z.string().regex(/^[\w-]{1,40}$/);
/** Every event the public app may record; the worker stores only what passes this schema. */
export const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('visit'), device: z.enum(['mobile', 'tablet', 'desktop']), lang: z.enum(['pl', 'en']), referrer: text(100) }).strict(),
  z.object({ type: z.literal('search'), method: z.enum(['address', 'id']), query: text(120), results: z.number().int().min(0).max(100) }).strict(),
  z.object({ type: z.literal('check'), method: z.enum(['address', 'id', 'map', 'gps']), address: text(150), parcel: text(60), area: z.number().int().min(0).max(10_000_000) }).strict(),
  z.object({ type: z.literal('fit'), parcel: text(60), results: z.record(model, z.enum(['yes', 'alone', 'no'])) }).strict(),
  z.object({ type: z.literal('design'), model, auto: z.boolean() }).strict(),
  z.object({ type: z.literal('option'), model, name: z.enum(['fireplace', 'recuperation', 'solarPanels', 'heatPump', 'parking']), value: z.enum(['on', 'off', 'carport', 'garage', 'none']) }).strict(),
  z.object({ type: z.literal('finish'), model, part: text(30), value: text(40) }).strict(),
  z.object({ type: z.literal('view'), name: z.enum(['3d', 'map', 'top', 'axonometric', 'focus', 'interior', 'walk', 'colours']) }).strict(),
]);
export type UsageEvent = z.infer<typeof eventSchema>;
export const eventRequestSchema = z.object({ source: z.string().max(80).default('direct'), visit: z.string().regex(/^[a-f0-9]{16}$/), event: eventSchema }).strict();

let source = 'direct';
// Made on first use: the worker imports this module too, and Workers forbid random values at module load.
let visit = '';
const visitId = () => (visit ||= Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''));
/** Called once the campaign of this page load is known. */
export function setSource(attribution: Partial<Record<string, string>> | null) { source = sourceOf(attribution); }
const post = (path: string, body: unknown) => void fetch(path, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { /* best effort */ });

const sentSteps = new Set<FunnelStep>(); // ponytail: per page load; a reload counts again, acceptable for campaign comparison
export function track(step: FunnelStep) {
  if (sentSteps.has(step)) return;
  sentSteps.add(step);
  post('/api/funnel', { step, source });
}
const sentEvents = new Set<string>();
/** Records an event once per page load (repeating the same choice is not counted twice). Invalid events are dropped. */
export function record(event: UsageEvent) {
  const parsed = eventSchema.safeParse(event);
  if (!parsed.success) return;
  const key = JSON.stringify(parsed.data);
  if (sentEvents.has(key)) return;
  sentEvents.add(key);
  post('/api/event', { source, visit: visitId(), event: parsed.data });
}
