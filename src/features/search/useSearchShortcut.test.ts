import { describe, expect, it } from "vitest";
import { isSearchShortcut, isTypingTarget, searchShortcutKeys, searchShortcutKind, type ShortcutKeyEvent } from "./useSearchShortcut";

// Stand-ins for event targets (the filter duck-types them; there is no DOM in these tests).
const BODY = { tagName: "BODY" };
const BUTTON = { tagName: "BUTTON" };
const TEXT = { tagName: "INPUT", type: "text" };
const SEARCH = { tagName: "input", type: "search" };
const UNTYPED_INPUT = { tagName: "INPUT" };
const CHECKBOX = { tagName: "INPUT", type: "checkbox" };
const RANGE = { tagName: "INPUT", type: "range" };
const TEXTAREA = { tagName: "TEXTAREA" };
const SELECT = { tagName: "SELECT" };
const EDITABLE = { tagName: "DIV", isContentEditable: true };
const TEXTBOX_ROLE = { tagName: "DIV", getAttribute: (name: string) => (name === "role" ? "textbox" : null) };

const key = (k: string, extra: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({ key: k, ...extra });

describe("isSearchShortcut", () => {
  it.each([
    ["Ctrl+K on the page", key("k", { ctrlKey: true }), BODY],
    ["Cmd+K on the page", key("k", { metaKey: true }), BODY],
    ["Ctrl+K with Caps Lock", key("K", { ctrlKey: true }), BODY],
    ["Ctrl+K while typing in a field", key("k", { ctrlKey: true }), TEXT],
    ["Cmd+K in a textarea", key("k", { metaKey: true }), TEXTAREA],
    ["Ctrl+K on a Cyrillic layout (physical K)", key("л", { ctrlKey: true, code: "KeyK" }), BODY],
    ['"/" on the page', key("/"), BODY],
    ['"/" with no target', key("/"), null],
    ['"/" on a button', key("/"), BUTTON],
    ['"/" on a checkbox', key("/"), CHECKBOX],
    ['"/" on a slider', key("/"), RANGE],
    ['"/" needing Shift (German layout)', key("/", { shiftKey: true, code: "Digit7" }), BODY],
    ['"/" through AltGr (Ctrl+Alt)', key("/", { ctrlKey: true, altKey: true }), BODY],
  ])("opens on %s", (_, event, target) => expect(isSearchShortcut(event, target)).toBe(true));

  it.each([
    ['"/" in a text field', key("/"), TEXT],
    ['"/" in a search field', key("/"), SEARCH],
    ['"/" in an input without a type', key("/"), UNTYPED_INPUT],
    ['"/" in a textarea', key("/"), TEXTAREA],
    ['"/" in a select', key("/"), SELECT],
    ['"/" in editable content', key("/"), EDITABLE],
    ['"/" in a role="textbox" element', key("/"), TEXTBOX_ROLE],
    ['Ctrl+"/"', key("/", { ctrlKey: true }), BODY],
    ['Cmd+"/"', key("/", { metaKey: true }), BODY],
    ['Alt+"/"', key("/", { altKey: true }), BODY],
    ["a held key's repeat", key("k", { ctrlKey: true, repeat: true }), BODY],
    ['a held "/"', key("/", { repeat: true }), BODY],
    ["a key another handler took", key("k", { ctrlKey: true, defaultPrevented: true }), BODY],
    ["IME composition", key("/", { isComposing: true }), BODY],
    ["K alone", key("k"), BODY],
    ["Ctrl+Shift+K (Firefox console)", key("K", { ctrlKey: true, shiftKey: true }), BODY],
    ["AltGr+K", key("k", { ctrlKey: true, altKey: true }), BODY],
    ["Ctrl+T on Dvorak (physical K)", key("t", { ctrlKey: true, code: "KeyK" }), BODY],
    ["Ctrl+J", key("j", { ctrlKey: true }), BODY],
    ["Escape", key("Escape"), BODY],
  ])("ignores %s", (_, event, target) => expect(isSearchShortcut(event, target)).toBe(false));

  it("names the shortcut, repeats included (the hook still blocks the browser's Ctrl+K on them)", () => {
    expect(searchShortcutKind(key("k", { ctrlKey: true, repeat: true }), BODY)).toBe("mod-k");
    expect(searchShortcutKind(key("/"), BODY)).toBe("slash");
    expect(searchShortcutKind(key("/"), TEXT)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it.each([
    [TEXT, true],
    [SEARCH, true],
    [UNTYPED_INPUT, true],
    [{ tagName: "INPUT", type: "number" }, true],
    [TEXTAREA, true],
    [SELECT, true],
    [EDITABLE, true],
    [TEXTBOX_ROLE, true],
    [CHECKBOX, false],
    [BUTTON, false],
    [BODY, false],
    [{ tagName: "DIV", getAttribute: () => "button" }, false],
    [null, false],
    ["INPUT", false],
  ])("%j → %s", (target, typing) => expect(isTypingTarget(target)).toBe(typing));
});

describe("searchShortcutKeys", () => {
  it.each([
    ["MacIntel", ["⌘", "K"]],
    ["macOS", ["⌘", "K"]],
    ["iPhone", ["⌘", "K"]],
    ["Win32", ["Ctrl", "K"]],
    ["Linux x86_64", ["Ctrl", "K"]],
    ["", ["Ctrl", "K"]],
  ])("%s → %j", (platform, keys) => expect(searchShortcutKeys(platform)).toEqual(keys));
});
