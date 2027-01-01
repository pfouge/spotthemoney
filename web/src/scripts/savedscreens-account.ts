// Saved screens kept in the account (components/SavedScreensBox.astro). The account is asked only
// when the readable signed-in cookie says there is one (loadMe, scripts/account.ts). Names are
// written as text nodes only (scripts/dom.ts).
import { h } from "./dom";
import { api, loadMe, signInDialog, toast } from "./account";
import { isViewHash, parseHash, toHash, SCREENER_PATH } from "../lib/stockscreen";

interface Saved { id: string; name: string; screen: string; alert: boolean }
interface State { available: boolean; screens: Saved[] }

/** The view on screen, as the screener itself keeps it in the address; without the page number. */
const current = (): string => (isViewHash(location.hash) ? toHash({ ...parseHash(location.hash), page: 1 }) : "");

async function init(box: HTMLElement): Promise<void> {
  const me = await loadMe();
  if (!me.available) return;
  const part = <T extends Element>(name: string) => box.querySelector<T>(`[data-ms-${name}]`)!;
  box.hidden = false;
  if (!me.signedIn) {
    part<HTMLElement>("out").hidden = false;
    const b = part<HTMLButtonElement>("signin");
    b.addEventListener("click", () => signInDialog("Save screens", "A saved screen keeps a name and your filters in your account, so it is there the next time you visit. It needs a free account: enter your email and the code we send you. No password and no card.", b));
    return;
  }
  const list = part<HTMLUListElement>("list"), note = part<HTMLElement>("note"), form = part<HTMLFormElement>("form"), name = form.querySelector("input")!;
  let state: State;
  try { state = await api<State>("screens"); } catch { return; }   // the screener itself works without this
  part<HTMLElement>("in").hidden = false;

  const send = async (action: string, body: unknown, done: string): Promise<boolean> => {
    try { state = await api<State>(action, body); toast(done); return true; }
    catch (e) { toast((e as Error).message); return false; }
    finally { render(); }
  };
  const render = (): void => {
    const emails = box.dataset.alerts === "on" && state.available;
    list.replaceChildren(...state.screens.map((s) => {
      const remove = h("button", { type: "button", class: "linklike", "aria-label": `Remove the saved screen ${s.name}` }, "Remove");
      remove.addEventListener("click", () => void send("screen-delete", { id: s.id }, "Removed."));
      let sw: HTMLElement | null = null;
      if (emails) {
        const check = h("input", { type: "checkbox" }) as HTMLInputElement;
        check.checked = s.alert;
        check.addEventListener("change", () => void send("screen-alert", { id: s.id, on: check.checked }, check.checked ? "Email for new matches is on." : "Email for new matches is off."));
        sw = h("label", {}, check, "Email me new matches");
      }
      // the stored text starts with "#" or is empty, so the link can only be the screener itself
      return h("li", {}, h("a", { href: SCREENER_PATH + (s.screen.startsWith("#") ? s.screen : "") }, s.name), sw, remove);
    }));
    note.textContent = !state.screens.length ? "A saved screen is kept in your account. Saving under the same name replaces it."
      : emails ? "New matches go into one morning email on US trading days. The unsubscribe link in any email turns all of them off." : "";
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim();
    if (!n) return;
    void send("screen-save", { name: n, screen: current() }, `Saved “${n}”.`).then((ok) => { if (ok) name.value = ""; });
  });
  render();
  if (location.hash === "#saved-screens") box.scrollIntoView();
}

const box = document.querySelector<HTMLElement>("[data-myscreens]");
if (box) void init(box);
