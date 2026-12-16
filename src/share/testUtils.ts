// Test-only helpers for src/share (imported by *.test.ts only; never by the app, the Function or the renderer).
import { expect } from "vitest";
import { EMBED_MAX_BYTES, EMBED_MAX_COMPONENTS, serializeComponentEmbed, utf8Bytes, validateComponentEmbed } from "./componentEmbed";
import type { Container } from "./componentEmbed";

/** Every component of a container, depth first, the container included. */
const walk = (component: Container): Record<string, unknown>[] => {
  const out: Record<string, unknown>[] = [component as unknown as Record<string, unknown>];
  const visit = (node: Record<string, unknown>) => {
    out.push(node);
    for (const child of (node.components as Record<string, unknown>[] | undefined) ?? []) visit(child);
    if (node.accessory) visit(node.accessory as Record<string, unknown>);
  };
  for (const child of component.components) visit(child as unknown as Record<string, unknown>);
  return out;
};

/** The rules from the Discord docs, checked independently of validateComponentEmbed (Greenhouse componentEmbed.test.ts). */
export const expectDiscordValid = (component: Container, label: string): void => {
  const json = serializeComponentEmbed(component);
  expect(utf8Bytes(json), `${label}: bytes`).toBeLessThanOrEqual(EMBED_MAX_BYTES);
  expect(json, `${label}: raw <>& in the script`).not.toMatch(/[<>&]/);
  expect(JSON.parse(json)).toEqual({ component: JSON.parse(JSON.stringify(component)) });
  const nodes = walk(component);
  expect(nodes.length, `${label}: components`).toBeLessThanOrEqual(EMBED_MAX_COMPONENTS);
  expect(
    nodes.filter((n) => n.type === 17),
    `${label}: one container`,
  ).toHaveLength(1);
  for (const node of nodes) {
    expect([1, 2, 9, 10, 11, 12, 14, 17], `${label}: type`).toContain(node.type);
    if (node.type === 2) {
      expect(node.style, `${label}: link button`).toBe(5);
      for (const key of Object.keys(node)) expect(["id", "type", "url", "style", "label", "emoji", "disabled"]).toContain(key);
      expect(String(node.url)).toMatch(/^https:\/\//);
    }
  }
  expect(validateComponentEmbed({ component }), label).toEqual([]);
};
