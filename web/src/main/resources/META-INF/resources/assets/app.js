/*
 * GiftLoop page behavior. Keep this small: HTMX handles requests and swaps.
 * Listeners sit on document so they keep working after HTMX swaps content.
 */

/**
 * Closes every open dropdown menu (a details element marked data-menu)
 * except the one given.
 *
 * @param {Element|null} keep menu to leave open, or null to close all
 * @returns {void}
 */
function closeMenus(keep) {
  document.querySelectorAll("details[data-menu][open]").forEach((menu) => {
    if (menu !== keep) menu.open = false;
  });
}

// Clicking anywhere outside a menu closes it.
document.addEventListener("click", (event) => {
  closeMenus(event.target.closest("details[data-menu]"));
});

// Escape closes the open menu and returns focus to its toggle.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = document.querySelector("details[data-menu][open]");
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary").focus();
});

// Enter in a gift form's "Paste a link" field runs auto-fill instead of
// submitting the whole form.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !event.target.matches("[data-autofill-field]")) return;
  event.preventDefault();
  event.target.closest(".autofill").querySelector("[data-autofill-button]").click();
});

/*
 * Loading feedback. While an HTMX request or a full page load runs, <html>
 * gets data-busy (a progress bar shows, see app.css) and the button that
 * started it gets aria-busy plus disabled (a spinner shows, and a second tap
 * can't send the request twice). HTMX 4 events carry the request as ctx.
 */

/** HTMX requests in flight, so overlapping requests don't hide the bar early. */
const activeRequests = new Set();

/** True once the browser is leaving the page; cleared if it comes back from cache. */
let navigating = false;

/**
 * Shows or hides the page progress bar to match the current request state.
 *
 * @returns {void}
 */
function syncBusy() {
  document.documentElement.toggleAttribute("data-busy", navigating || activeRequests.size > 0);
}

/**
 * Marks a button as working: spinner, announced as busy, and disabled.
 *
 * @param {Element|null|undefined} button button to mark; ignored unless a button
 * @returns {Element|null} the marked button, or null if none was marked
 */
function markBusy(button) {
  if (!(button instanceof HTMLButtonElement) || button.disabled) return null;
  button.setAttribute("aria-busy", "true");
  button.disabled = true;
  return button;
}

/**
 * Undoes markBusy.
 *
 * @param {Element|null|undefined} button button marked by markBusy
 * @returns {void}
 */
function clearBusy(button) {
  if (!button) return;
  button.removeAttribute("aria-busy");
  button.disabled = false;
}

/**
 * Picks the button that started an HTMX request: the form's submitter, the
 * element itself when it is a button, or a form's first submit button.
 *
 * @param {object} ctx HTMX 4 request context
 * @returns {Element|null} the button, or null (e.g. a link or a field)
 */
function requestButton(ctx) {
  const elt = ctx.sourceElement;
  if (ctx.request?.submitter) return ctx.request.submitter;
  if (elt instanceof HTMLButtonElement) return elt;
  if (elt instanceof HTMLFormElement) return elt.querySelector("button:not([type]), button[type=submit]");
  return null;
}

document.addEventListener("htmx:before:request", (event) => {
  const ctx = event.detail.ctx;
  // Fields that send requests as you type or paste (username check, link
  // auto-fill) are background lookups with their own status text.
  if (ctx.sourceElement?.matches("input, select, textarea")) return;
  activeRequests.add(ctx);
  ctx.busyButton = markBusy(requestButton(ctx));
  syncBusy();
});

document.addEventListener("htmx:finally:request", (event) => {
  const ctx = event.detail.ctx;
  if (!activeRequests.delete(ctx)) return;
  // HX-Redirect / HX-Refresh load a new page: stay busy until it arrives.
  if (ctx.hx?.redirect || ctx.hx?.refresh === "true") {
    navigating = true;
  } else {
    clearBusy(ctx.busyButton);
  }
  syncBusy();
});

/**
 * Tells whether a click on a link will load a new page in this tab.
 *
 * @param {MouseEvent} event the click
 * @param {HTMLAnchorElement} link the clicked link
 * @returns {boolean} true for a plain, same-site, same-tab page load
 */
function loadsNewPage(event, link) {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (link.hasAttribute("download") || (link.target && link.target !== "_self")) return false;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin) return false;
  // Same page with only a #fragment: the browser scrolls, nothing loads.
  return !(url.hash && url.pathname === location.pathname && url.search === location.search);
}

// Plain links: HTMX links have already called preventDefault by the time the
// click bubbles here, so only real page loads count.
document.addEventListener("click", (event) => {
  const link = event.target.closest("a[href]");
  if (!link || !loadsNewPage(event, link)) return;
  navigating = true;
  syncBusy();
});

// Plain (non-HTMX) form posts, e.g. sign out. HTMX forms are already prevented.
document.addEventListener("submit", (event) => {
  if (event.defaultPrevented || (event.target.target && event.target.target !== "_self")) return;
  navigating = true;
  syncBusy();
  // Disable after the browser has read the form, so the submitter's value is sent.
  const submitter = event.submitter;
  setTimeout(() => markBusy(submitter));
});

// Back/forward can restore this page from cache mid-"loading": reset it.
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  navigating = false;
  activeRequests.clear();
  document.querySelectorAll("button[aria-busy]").forEach(clearBusy);
  syncBusy();
});
