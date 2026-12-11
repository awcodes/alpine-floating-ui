import { computePosition, autoUpdate, autoPlacement } from "@floating-ui/dom";
import { buildConfigFromModifiers } from "./buildConfigFromModifiers";
import { buildDirectiveConfigFromModifiers } from "./buildDirectiveConfigFromModifiers";
import { randomString } from "./randomString";
import { once } from "alpinejs/src/utils/once";

export default function (Alpine) {
  const defaultOptions = {
    dismissable: true,
    trap: false,
  };

  function setupA11y(trigger, panel = null) {
    if (!trigger) return;

    if (!trigger.hasAttribute("aria-expanded")) {
      trigger.setAttribute("aria-expanded", false);
    }

    if (!panel.hasAttribute("id")) {
      const panelId = `panel-${randomString(8)}`;
      trigger.setAttribute("aria-controls", panelId);
      panel.setAttribute("id", panelId);
    } else {
      trigger.setAttribute("aria-controls", panel.getAttribute("id"));
    }

    panel.setAttribute("aria-modal", true);
    panel.setAttribute("role", "dialog");
  }

  Alpine.magic("float", (el, { cleanup: onDestroy }) => {
    if (!el._x_floatCleanupRegistered) {
      el._x_floatCleanupRegistered = true;

      onDestroy(() => {
        el._x_floatStop?.();
        el._x_floatStop = null;
        el._x_floatCleanupRegistered = false;
      });
    }

    return (modifiers = {}, settings = {}) => {
      const options = { ...defaultOptions, ...settings };
      const config = Object.keys(modifiers).length > 0 ? buildConfigFromModifiers(modifiers) : { middleware: [autoPlacement()] };

      const trigger = el;
      const component = el.parentElement.closest("[x-data]");
      const panel = component.querySelector('[x-ref="panel"]');

      setupA11y(trigger, panel);

      // Each call builds fresh closures, so stop whatever an earlier call left running.
      el._x_floatStop?.();
      el._x_floatStop = null;

      let stopAutoUpdate = null;

      const clickAway = (event) => {
        if (!component.contains(event.target) && isFloating()) {
          closePanel();
        }
      };

      const keyEscape = (event) => {
        if (event.key === "Escape" && isFloating()) {
          closePanel();
        }
      };

      function stopListening() {
        stopAutoUpdate?.();
        stopAutoUpdate = null;

        window.removeEventListener("click", clickAway);
        window.removeEventListener("keydown", keyEscape, true);

        if (el._x_floatStop === stopListening) el._x_floatStop = null;
      }

      function isFloating() {
        return panel.style.display == "block";
      }

      function closePanel() {
        panel.style.display = "none";
        trigger.setAttribute("aria-expanded", "false");
        if (options.trap) panel.setAttribute("x-trap", "false");
        stopListening();
      }

      function openPanel() {
        panel.style.display = "block";
        trigger.setAttribute("aria-expanded", "true");
        if (options.trap) panel.setAttribute("x-trap", "true");

        stopAutoUpdate = autoUpdate(el, panel, update);

        if (options.dismissable) {
          window.addEventListener("click", clickAway);
          window.addEventListener("keydown", keyEscape, true);
        }

        el._x_floatStop = stopListening;
      }

      function togglePanel() {
        isFloating() ? closePanel() : openPanel();
      }

      async function update() {
        return await computePosition(el, panel, config).then(({ middlewareData, placement, x, y }) => {
          if (middlewareData.arrow) {
            const ax = middlewareData.arrow?.x;
            const ay = middlewareData.arrow?.y;
            const aEl = config.middleware.filter((middleware) => middleware.name == "arrow")[0].options.element;

            const staticSide = {
              top: "bottom",
              right: "left",
              bottom: "top",
              left: "right",
            }[placement.split("-")[0]];

            Object.assign(aEl.style, {
              left: ax != null ? `${ax}px` : "",
              top: ay != null ? `${ay}px` : "",
              right: "",
              bottom: "",
              [staticSide]: "-4px",
            });
          }

          if (middlewareData.hide) {
            const { referenceHidden } = middlewareData.hide;

            Object.assign(panel.style, {
              visibility: referenceHidden ? "hidden" : "visible",
            });
          }

          Object.assign(panel.style, {
            left: `${x}px`,
            top: `${y}px`,
          });
        });
      }

      togglePanel();
    };
  });

  Alpine.directive("float", (panel, { modifiers, expression }, { evaluate, effect, cleanup: onDestroy }) => {
    const settings = expression ? evaluate(expression) : {};
    const config = modifiers.length > 0 ? buildDirectiveConfigFromModifiers(modifiers, settings) : {};
    let cleanup = null;

    if (config.float.strategy == "fixed") {
      panel.style.position = "fixed";
    }

    const clickAway = (event) => (panel.parentElement && !panel.parentElement.closest("[x-data]").contains(event.target) ? panel.close() : null);
    const keyEscape = (event) => (event.key === "Escape" ? panel.close() : null);

    const stopListening = () => {
      cleanup?.();
      cleanup = null;

      window.removeEventListener("click", clickAway);
      window.removeEventListener("keydown", keyEscape, true);
    };

    const refName = panel.getAttribute("x-ref");

    const component = panel.parentElement.closest("[x-data]");
    const atTrigger = component.querySelectorAll(`[\\@click^="$refs.${refName}"]`);
    const xTrigger = component.querySelectorAll(`[x-on\\:click^="$refs.${refName}"]`);

    panel.style.setProperty("display", "none");

    setupA11y([...atTrigger, ...xTrigger][0], panel);

    panel._x_isShown = false;
    panel.trigger = null;

    if (!panel._x_doHide)
      panel._x_doHide = () => {
          panel.style.setProperty("display", "none", modifiers.includes("important") ? "important" : undefined);
      };

    if (!panel._x_doShow)
      panel._x_doShow = () => {
        panel.style.setProperty("display", "block", modifiers.includes("important") ? "important" : undefined);
      };

    let hide = () => {
      panel._x_doHide();
      panel._x_isShown = false;
    };

    let show = () => {
      panel._x_doShow();
      panel._x_isShown = true;
    };

    let clickAwayCompatibleShow = () => setTimeout(show);

    let toggle = once(
      (value) => (value ? show() : hide()),
      (value) => {
        if (typeof panel._x_toggleAndCascadeWithTransitions === "function") {
          panel._x_toggleAndCascadeWithTransitions(panel, value, show, hide);
        } else {
          value ? clickAwayCompatibleShow() : hide();
        }
      }
    );

    let oldValue;
    let firstTime = true;

    effect(() =>
      evaluate((value) => {
        if (!firstTime && value === oldValue) return;

        if (modifiers.includes("immediate")) value ? clickAwayCompatibleShow() : hide();

        toggle(value);

        oldValue = value;
        firstTime = false;
      })
    );

    panel.open = async function (event) {
      panel.trigger = event.currentTarget ? event.currentTarget : event;

      toggle(true);

      panel.trigger.setAttribute("aria-expanded", "true");

      if (config.component.trap) panel.setAttribute("x-trap", "true");

      stopListening();

      const trigger = panel.trigger;

      cleanup = autoUpdate(trigger, panel, () => {
        computePosition(trigger, panel, config.float).then(({ middlewareData, placement, x, y }) => {
          if (middlewareData.arrow) {
            const ax = middlewareData.arrow?.x;
            const ay = middlewareData.arrow?.y;
            const aEl = config.float.middleware.filter((middleware) => middleware.name == "arrow")[0].options.element;

            const staticSide = {
              top: "bottom",
              right: "left",
              bottom: "top",
              left: "right",
            }[placement.split("-")[0]];

            Object.assign(aEl.style, {
              left: ax != null ? `${ax}px` : "",
              top: ay != null ? `${ay}px` : "",
              right: "",
              bottom: "",
              [staticSide]: "-4px",
            });
          }

          if (middlewareData.hide) {
            const { referenceHidden } = middlewareData.hide;

            Object.assign(panel.style, {
              visibility: referenceHidden ? "hidden" : "visible",
            });
          }

          Object.assign(panel.style, {
            left: `${x}px`,
            top: `${y}px`,
          });
        });
      });

      window.addEventListener("click", clickAway);
      window.addEventListener("keydown", keyEscape, true);
    };

    panel.close = function () {
      if (! panel._x_isShown) {
        return false;
      }
      
      toggle(false);

      panel.trigger.setAttribute("aria-expanded", "false");

      if (config.component.trap) panel.setAttribute("x-trap", "false");

      stopListening();
    };

    panel.toggle = function (event) {
      panel._x_isShown ? panel.close() : panel.open(event);
    };

    onDestroy(stopListening);
  });
}
