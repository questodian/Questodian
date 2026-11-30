import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// useDraft without rendering: just enough of React to run the hook once and its effects by hand.
const effects: (() => void | (() => void))[] = [];
vi.mock("react", () => ({
  useState: <T,>(v: T) => [v, () => {}],
  useRef: <T,>(v: T) => ({ current: v }),
  useCallback: <T,>(f: T) => f,
  useEffect: (f: () => void | (() => void)) => void effects.push(f),
}));

const { useDraft, worthRetrying } = await import("./hooks");
const { ApiError } = await import("../api");

type Doc = { id: string; hp: number };

function open(save: (d: Partial<Doc>) => Promise<unknown>) {
  effects.length = 0;
  const errors: Error[] = [];
  const draft = useDraft<Doc>({ id: "c1", hp: 10 }, save, { onError: (e) => void errors.push(e) });
  const cleanups = effects.map((f) => f()).filter((f): f is () => void => typeof f === "function");
  return { draft, errors, close: () => cleanups.forEach((f) => f()) };
}

describe("saving a draft when the save fails", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("tries again only if it could work later", () => {
    expect(worthRetrying(new TypeError("Failed to fetch"))).toBe(true);
    expect(worthRetrying(new ApiError("busy", 503))).toBe(true);
    expect(worthRetrying(new ApiError("Not found", 404))).toBe(false);
    expect(worthRetrying(new ApiError("hp: not a number", 422))).toBe(false);
  });

  it("doesn't keep sending a record the server refused, and says it isn't saved", async () => {
    const save = vi.fn(() => Promise.reject(new ApiError("Not found", 404)));
    const { draft, errors } = open(save);
    draft.edit((d) => void (d.hp = 3));
    expect(await draft.flush()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
  });

  it("tries again while the page is open when it didn't get through, and stops once it's closed", async () => {
    const save = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    const { draft, close } = open(save);
    draft.edit((d) => void (d.hp = 3));
    expect(await draft.flush()).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(save).toHaveBeenCalledTimes(2);
    close();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(save).toHaveBeenCalledTimes(3); // the one try on closing
  });

  it("drops a failed save of a record being deleted", async () => {
    let fail = (_: Error) => {};
    const save = vi.fn(() => new Promise((_, reject) => (fail = reject)));
    const { draft } = open(save);
    draft.edit((d) => void (d.hp = 3));
    const flushing = draft.flush();
    draft.discard();
    fail(new TypeError("Failed to fetch"));
    expect(await flushing).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("says everything is saved once it is", async () => {
    const save = vi.fn((d: Partial<Doc>) => Promise.resolve(d));
    const { draft } = open(save);
    draft.edit((d) => void (d.hp = 3));
    expect(await draft.flush()).toBe(true);
    expect(save).toHaveBeenCalledWith({ id: "c1", hp: 3 });
  });
});
