import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi, afterEach } from "vitest";
import { OAuthConsent } from "./OAuthConsent";
const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { getSession } }),
}));
vi.mock("@/lib/supabase/hooks/useSupabaseUser", () => ({
  useSupabaseUser: () => ({
    user: { id: "alice", email: "alice@example.invalid" },
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});
async function mount(id: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  getSession.mockResolvedValue({
    data: { session: { access_token: "example", user: { id } } },
  });
  const fetcher = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetcher);
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={["/oauth/authorize?decision=allow&account=bob"]}
      >
        <OAuthConsent />
      </MemoryRouter>,
    ),
  );
  return { el, fetcher, unmount: () => act(() => root.unmount()) };
}
it("previews only and binds consent to the displayed account", async () => {
  const { el, fetcher, unmount } = await mount("alice");
  expect(el.textContent).toContain("alice@example.invalid");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const body = fetcher.mock.calls[0][1].body;
  expect(body.getAll("decision")).toEqual(["preview"]);
  expect(body.getAll("account")).toEqual(["alice"]);
  await act(async () => el.querySelectorAll("button")[1].click());
  expect(fetcher.mock.calls[1][1].body.get("decision")).toBe("allow");
  expect(el.querySelector("[role=alert]")).toBeTruthy();
  await unmount();
});
it("stops if the underlying session switched accounts", async () => {
  const { el, fetcher, unmount } = await mount("bob");
  expect(fetcher).not.toHaveBeenCalled();
  expect(el.querySelector("button")).toBeNull();
  await unmount();
});
